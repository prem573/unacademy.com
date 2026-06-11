// content.js - Runs in the page context of unacademy.com

// 1. Inject the hook script as early as possible
function injectHook() {
  try {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('inject.js');
    script.onload = function() {
      this.remove();
    };
    (document.head || document.documentElement).appendChild(script);
  } catch (err) {
    console.error('[Unacademy PDF Detector] Injection failed:', err);
  }
}

injectHook();

// Notify background to clear storage for this tab on load
chrome.runtime.sendMessage({ action: 'clear_pdfs' });

// UI and State Variables
let shadowRoot = null;
let container = null;
let isBatchDownloading = false;
let batchQueue = [];
let batchCancelRequested = false;

// Last detected PDF details (cached if DOM is not ready yet)
let lastPdfUrl = null;
let lastPdfName = null;

// Periodically count sub-items on page
let subItemScanInterval = null;
let cachedSubItemsCount = 0;

// Search for note rows/sub-items in DOM using multiple robust strategies
function findSubItems() {
  let items = [];

  // Strategy 1: Sibling Anchor Strategy (using the last detected PDF name as anchor)
  if (lastPdfName) {
    const anchorText = lastPdfName.trim();
    // Find elements containing this text
    const elements = Array.from(document.querySelectorAll('*')).filter(el => {
      return el.children.length === 0 && el.textContent.trim() === anchorText;
    });

    if (elements.length > 0) {
      const anchor = elements[0];
      const parentContainer = anchor.parentElement;
      if (parentContainer) {
        const children = Array.from(parentContainer.children).filter(el => {
          return el.textContent.trim().length > 0;
        });
        if (children.length > 1) {
          console.log('[Unacademy PDF Detector] Found items via Sibling Anchor Strategy:', children.length);
          return children;
        }
      }
    }
  }

  // Strategy 2: Class Name Pattern (SubItems)
  items = Array.from(document.querySelectorAll('[class*="SubItems"]')).filter(el => {
    const className = el.className || '';
    const isString = typeof className === 'string';
    return isString && 
           !className.includes('SubItemsContainer') && 
           !className.includes('InnerWrapper') &&
           el.textContent.trim().length > 0;
  });
  if (items.length > 0) {
    console.log('[Unacademy PDF Detector] Found items via SubItems class name:', items.length);
    return items;
  }

  // Strategy 3: Secondary Class Pattern (esdu84910)
  items = Array.from(document.querySelectorAll('.esdu84910'));
  if (items.length > 0) {
    console.log('[Unacademy PDF Detector] Found items via .esdu84910 class:', items.length);
    return items;
  }

  // Strategy 4: Fallback search for sibling containers having common workbook terms
  const sampleKeywords = ['Workbook', 'Hydrology', 'Practice', 'Structure', 'Concrete', 'SOM', 'Fluid'];
  for (let kw of sampleKeywords) {
    const el = Array.from(document.querySelectorAll('*')).find(e => 
      e.children.length === 0 && 
      e.textContent.trim().includes(kw)
    );
    if (el && el.parentElement) {
      const children = Array.from(el.parentElement.children).filter(child => child.textContent.trim().length > 0);
      if (children.length > 1) {
        console.log('[Unacademy PDF Detector] Found items via Keyword Container Strategy:', children.length);
        return children;
      }
    }
  }

  return [];
}

// Helper: Delay execution
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Helper: Promise-based event waiter for next PDF detection
function waitForPdfDetection(timeoutMs = 7500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', handleMessage);
      reject(new Error('Timeout waiting for note download link'));
    }, timeoutMs);

    function handleMessage(event) {
      if (event.source !== window) return;
      if (event.data && event.data.type === 'UNACADEMY_PDF_DETECTED') {
        clearTimeout(timer);
        window.removeEventListener('message', handleMessage);
        resolve(event.data);
      }
    }

    window.addEventListener('message', handleMessage);
  });
}

// Initialize the Shadow DOM container for the UI
function ensureUiContainer() {
  if (shadowRoot) return shadowRoot;
  if (!document.body) return null; // DOM body not ready yet

  try {
    container = document.createElement('div');
    container.id = 'unacademy-pdf-detector-root';
    container.style.position = 'fixed';
    container.style.bottom = '0';
    container.style.right = '0';
    container.style.zIndex = '2147483647';
    container.style.pointerEvents = 'none';
    
    document.body.appendChild(container);
    
    shadowRoot = container.attachShadow({ mode: 'closed' });
    
    // Inject fonts and styles
    const styles = document.createElement('style');
    styles.textContent = `
      @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap');

      :host {
        all: initial;
        font-family: 'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        pointer-events: auto;
      }

      .hidden {
        display: none !important;
      }

      /* Collapsed Pill Mode */
      .pdf-pill {
        position: fixed;
        bottom: 24px;
        right: 24px;
        height: 46px;
        padding: 0 18px;
        background: rgba(15, 23, 42, 0.85);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 23px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3), 0 0 15px rgba(16, 185, 129, 0.1);
        color: #f8fafc;
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
        z-index: 2147483647;
        transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        pointer-events: auto;
      }

      .pdf-pill:hover {
        background: rgba(15, 23, 42, 0.95);
        border-color: rgba(16, 185, 129, 0.4);
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.4), 0 0 25px rgba(16, 185, 129, 0.3);
        transform: translateY(-2px);
      }

      .pill-icon {
        width: 18px;
        height: 18px;
        color: #10b981;
      }

      .pill-icon.pulse {
        animation: iconPulse 2.5s infinite;
      }

      @keyframes iconPulse {
        0% { transform: scale(1); filter: drop-shadow(0 0 0px rgba(16, 185, 129, 0)); }
        50% { transform: scale(1.15); filter: drop-shadow(0 0 6px rgba(16, 185, 129, 0.8)); }
        100% { transform: scale(1); filter: drop-shadow(0 0 0px rgba(16, 185, 129, 0)); }
      }

      .pill-text {
        font-size: 13px;
        font-weight: 600;
        letter-spacing: 0.3px;
      }

      .pill-badge {
        background: rgba(16, 185, 129, 0.25);
        color: #34d399;
        border: 1px solid rgba(16, 185, 129, 0.35);
        padding: 1px 7px;
        border-radius: 9999px;
        font-size: 11px;
        font-weight: 700;
      }

      /* Expanded Panel Dashboard */
      .pdf-panel {
        position: fixed;
        bottom: 24px;
        right: 24px;
        width: 340px;
        background: rgba(15, 23, 42, 0.9);
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 18px;
        box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6), 0 0 40px rgba(16, 185, 129, 0.15);
        color: #f8fafc;
        padding: 18px;
        z-index: 2147483647;
        display: flex;
        flex-direction: column;
        gap: 16px;
        pointer-events: auto;
        
        /* Scale In Animation Details */
        transform: scale(0.8) translate(40px, 40px);
        opacity: 0;
        transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
      }

      .pdf-panel.visible {
        transform: scale(1) translate(0, 0);
        opacity: 1;
      }

      .pdf-panel:hover {
        box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6), 0 0 50px rgba(16, 185, 129, 0.25);
      }

      .pdf-panel-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        padding-bottom: 10px;
      }

      .pdf-logo {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 700;
        font-size: 15px;
        letter-spacing: 0.5px;
        color: #f8fafc;
      }

      .pdf-logo svg {
        width: 18px;
        height: 18px;
        color: #10b981;
      }

      .close-btn {
        background: none;
        border: none;
        color: #94a3b8;
        cursor: pointer;
        padding: 4px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s ease;
      }

      .close-btn:hover {
        background: rgba(255, 255, 255, 0.08);
        color: #f1f5f9;
      }

      .close-btn svg {
        width: 18px;
        height: 18px;
      }

      .pdf-panel-body {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .panel-section {
        display: flex;
        flex-direction: column;
        gap: 8px;
        transition: opacity 0.3s ease;
      }

      .section-title {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: #64748b;
      }

      .pdf-info-card {
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 10px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .pdf-title {
        font-size: 14px;
        font-weight: 600;
        line-height: 1.4;
        color: #f1f5f9;
        word-break: break-word;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .pdf-meta {
        font-size: 11px;
        color: #94a3b8;
        display: flex;
        align-items: center;
        gap: 5px;
      }

      .pdf-actions {
        display: flex;
        gap: 8px;
      }

      .action-btn {
        border: none;
        border-radius: 8px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
      }

      .download-btn {
        flex: 1;
        background: linear-gradient(135deg, #10b981 0%, #059669 100%);
        color: white;
        padding: 8px 12px;
        box-shadow: 0 4px 10px rgba(16, 185, 129, 0.2);
      }

      .download-btn:hover:not(:disabled) {
        transform: translateY(-1px);
        box-shadow: 0 6px 14px rgba(16, 185, 129, 0.3);
        background: linear-gradient(135deg, #34d399 0%, #059669 100%);
      }

      .download-btn:active:not(:disabled) {
        transform: translateY(1px);
      }

      .download-btn svg {
        width: 14px;
        height: 14px;
      }

      .copy-btn {
        width: 34px;
        height: 34px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: #cbd5e1;
      }

      .copy-btn:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.1);
        color: #f8fafc;
        border-color: rgba(255, 255, 255, 0.18);
      }

      .copy-btn.copied {
        background: rgba(16, 185, 129, 0.15);
        border-color: rgba(16, 185, 129, 0.4);
        color: #34d399;
      }

      .copy-btn svg {
        width: 14px;
        height: 14px;
      }

      .batch-card {
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 10px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .batch-info {
        font-size: 12.5px;
        color: #cbd5e1;
        line-height: 1.4;
      }

      .batch-btn {
        width: 100%;
        background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
        color: white;
        padding: 10px 14px;
        box-shadow: 0 4px 10px rgba(59, 130, 246, 0.2);
      }

      .batch-btn:hover:not(:disabled) {
        transform: translateY(-1px);
        box-shadow: 0 6px 14px rgba(59, 130, 246, 0.35);
        background: linear-gradient(135deg, #60a5fa 0%, #1d4ed8 100%);
      }

      .batch-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      .batch-btn svg {
        width: 13px;
        height: 13px;
      }

      /* Progress Container */
      .progress-container {
        display: flex;
        flex-direction: column;
        gap: 8px;
        background: rgba(0, 0, 0, 0.2);
        border: 1px solid rgba(255, 255, 255, 0.05);
        border-radius: 8px;
        padding: 10px;
        margin-top: 4px;
      }

      .progress-header {
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        font-weight: 700;
        color: #93c5fd;
      }

      .progress-bar-track {
        width: 100%;
        height: 6px;
        background: rgba(255, 255, 255, 0.08);
        border-radius: 3px;
        overflow: hidden;
      }

      .progress-bar-fill {
        width: 0%;
        height: 100%;
        background: linear-gradient(90deg, #3b82f6 0%, #60a5fa 100%);
        border-radius: 3px;
        transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      }

      .progress-status {
        font-size: 12px;
        font-weight: 500;
        color: #e2e8f0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .stop-btn {
        background: linear-gradient(135deg, #ef4444 0%, #b91c1c 100%);
        color: white;
        padding: 8px 12px;
        box-shadow: 0 4px 10px rgba(239, 68, 68, 0.2);
      }

      .stop-btn:hover {
        transform: translateY(-1px);
        box-shadow: 0 6px 14px rgba(239, 68, 68, 0.35);
        background: linear-gradient(135deg, #f87171 0%, #b91c1c 100%);
      }

      .stop-btn svg {
        width: 12px;
        height: 12px;
      }
    `;
    shadowRoot.appendChild(styles);

    // 1. Collapsed Pill
    const pill = document.createElement('div');
    pill.className = 'pdf-pill';
    pill.id = 'pdf-pill';
    pill.innerHTML = `
      <svg class="pill-icon pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
        <line x1="16" y1="13" x2="8" y2="13"></line>
        <line x1="16" y1="17" x2="8" y2="17"></line>
      </svg>
      <span class="pill-text" id="pill-text-count">PDF Helper</span>
      <span class="pill-badge hidden" id="pill-badge-count">0</span>
    `;
    shadowRoot.appendChild(pill);

    // 2. Expanded Dashboard Panel
    const panel = document.createElement('div');
    panel.className = 'pdf-panel';
    panel.id = 'pdf-panel';
    panel.innerHTML = `
      <div class="pdf-panel-header">
        <div class="pdf-logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
          </svg>
          <span>PDF Helper Dashboard</span>
        </div>
        <button class="close-btn" id="close-btn" title="Collapse Dashboard">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
      
      <div class="pdf-panel-body">
        <!-- Section 1: Last Intercepted PDF -->
        <div class="panel-section" id="active-section">
          <div class="section-title">Last Intercepted Note</div>
          <div class="pdf-info-card">
            <div class="pdf-title" id="pdf-title">No PDF detected yet</div>
            <div class="pdf-meta" id="pdf-meta">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="8" y1="12" x2="16" y2="12"></line>
              </svg>
              Browse note workbooks to capture URLs
            </div>
            
            <div class="pdf-actions hidden" id="pdf-actions">
              <button class="action-btn download-btn" id="download-btn">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                  <polyline points="7 10 12 15 17 10"></polyline>
                  <line x1="12" y1="15" x2="12" y2="3"></line>
                </svg>
                Download PDF
              </button>
              <button class="action-btn copy-btn" id="copy-btn" title="Copy Link">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                </svg>
              </button>
            </div>
          </div>
        </div>
        
        <!-- Section 2: Batch Downloader -->
        <div class="panel-section" id="batch-section">
          <div class="section-title">Batch Automation</div>
          <div class="batch-card">
            <div class="batch-info" id="batch-info-text">Scanning page for workbooks...</div>
            
            <button class="action-btn batch-btn hidden" id="batch-download-btn">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
              </svg>
              Batch Download All
            </button>
            
            <!-- Progress Container -->
            <div class="progress-container hidden" id="batch-progress-container">
              <div class="progress-header">
                <span id="progress-percent">0%</span>
                <span id="progress-fraction">0 / 0</span>
              </div>
              <div class="progress-bar-track">
                <div class="progress-bar-fill" id="progress-bar-fill"></div>
              </div>
              <div class="progress-status" id="progress-status-text">Ready</div>
              
              <button class="action-btn stop-btn" id="batch-stop-btn">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <rect x="4" y="4" width="16" height="16" rx="2" ry="2"></rect>
                </svg>
                Stop Download
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
    shadowRoot.appendChild(panel);

    // Event Listeners
    pill.addEventListener('click', expandPanel);
    shadowRoot.getElementById('close-btn').addEventListener('click', collapsePanel);
    shadowRoot.getElementById('batch-download-btn').addEventListener('click', runBatchDownload);
    shadowRoot.getElementById('batch-stop-btn').addEventListener('click', stopBatchDownload);

    // If a PDF was intercepted before DOM was ready, load it into UI immediately
    if (lastPdfUrl && lastPdfName) {
      updateActivePdfUi(lastPdfUrl, lastPdfName);
    }
  } catch (err) {
    console.error('[Unacademy PDF Detector] UI Initialization failed:', err);
  }

  return shadowRoot;
}

// Expand dashboard panel
function expandPanel() {
  const root = ensureUiContainer();
  if (!root) return;
  const pill = root.getElementById('pdf-pill');
  const panel = root.getElementById('pdf-panel');

  if (pill) pill.classList.add('hidden');
  if (panel) panel.classList.add('visible');
}

// Collapse dashboard panel
function collapsePanel() {
  const root = ensureUiContainer();
  if (!root) return;
  const pill = root.getElementById('pdf-pill');
  const panel = root.getElementById('pdf-panel');

  if (panel) panel.classList.remove('visible');
  setTimeout(() => {
    if (panel && !panel.classList.contains('visible') && pill) {
      pill.classList.remove('hidden');
    }
  }, 200);
}

// Update UI when a PDF is intercepted
function updateActivePdfUi(url, name) {
  lastPdfUrl = url;
  lastPdfName = name;

  const root = ensureUiContainer();
  if (!root) return; // UI not ready yet, details are cached in lastPdf variables

  const titleEl = root.getElementById('pdf-title');
  const metaEl = root.getElementById('pdf-meta');
  const actionsRow = root.getElementById('pdf-actions');
  const downloadBtn = root.getElementById('download-btn');
  const copyBtn = root.getElementById('copy-btn');

  if (titleEl) {
    titleEl.textContent = name;
    titleEl.title = name;
  }
  if (metaEl) {
    metaEl.innerHTML = `
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="3">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      Pre-signed S3 PDF URL Captured
    `;
  }
  if (actionsRow) actionsRow.classList.remove('hidden');

  // Clone button to remove old listeners
  if (downloadBtn) {
    const newDownloadBtn = downloadBtn.cloneNode(true);
    downloadBtn.replaceWith(newDownloadBtn);
    newDownloadBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({
        action: 'download_pdf',
        url: url,
        name: name
      });
    });
  }

  // Clone copy button to remove old listeners
  if (copyBtn) {
    const newCopyBtn = copyBtn.cloneNode(true);
    copyBtn.replaceWith(newCopyBtn);
    newCopyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(url).then(() => {
        newCopyBtn.classList.add('copied');
        newCopyBtn.innerHTML = `
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        `;
        setTimeout(() => {
          newCopyBtn.classList.remove('copied');
          newCopyBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
            </svg>
          `;
        }, 2000);
      });
    });
  }

  // Auto-expand card on first PDF detection if not running batch downloads
  if (!isBatchDownloading) {
    const panel = root.getElementById('pdf-panel');
    if (panel && !panel.classList.contains('visible')) {
      expandPanel();
    }
  }
}

// Periodically check DOM to count available notes to download
function scanPageForSubItems() {
  try {
    const root = ensureUiContainer();
    if (!root) return; // UI not ready yet

    const items = findSubItems();
    const count = items.length;
    cachedSubItemsCount = count;

    const pillBadge = root.getElementById('pill-badge-count');
    const batchInfoText = root.getElementById('batch-info-text');
    const batchDownloadBtn = root.getElementById('batch-download-btn');

    if (count > 0) {
      if (pillBadge) {
        pillBadge.textContent = count;
        pillBadge.classList.remove('hidden');
      }
      
      if (!isBatchDownloading && batchInfoText && batchDownloadBtn) {
        batchInfoText.textContent = `Found ${count} workbooks/notes in this section.`;
        batchDownloadBtn.classList.remove('hidden');
        batchDownloadBtn.disabled = false;
        batchDownloadBtn.textContent = `Batch Download All (${count})`;
      }
    } else {
      if (pillBadge) pillBadge.classList.add('hidden');
      if (!isBatchDownloading && batchInfoText && batchDownloadBtn) {
        batchInfoText.textContent = `No note workbooks found on the current page. Open a course notes section to automate downloads.`;
        batchDownloadBtn.classList.add('hidden');
      }
    }
  } catch (err) {
    console.error('[Unacademy PDF Detector] Page scan failed:', err);
  }
}

// Start scanning interval
function startScanning() {
  if (subItemScanInterval) clearInterval(subItemScanInterval);
  // Scan every 1.5 seconds to handle dynamic loading in Next.js SPA
  subItemScanInterval = setInterval(scanPageForSubItems, 1500);
  // Scan once immediately
  setTimeout(scanPageForSubItems, 1000);
}

// Stop Batch Download
function stopBatchDownload() {
  if (isBatchDownloading) {
    batchCancelRequested = true;
    const root = ensureUiContainer();
    if (root) {
      const progressStatus = root.getElementById('progress-status-text');
      if (progressStatus) progressStatus.textContent = 'Stopping automation...';
    }
  }
}

// Run Sequential Batch Download
async function runBatchDownload() {
  const items = findSubItems();
  if (items.length === 0) return;

  isBatchDownloading = true;
  batchCancelRequested = false;
  batchQueue = items;

  const root = ensureUiContainer();
  if (!root) return;

  const batchDownloadBtn = root.getElementById('batch-download-btn');
  const progressContainer = root.getElementById('batch-progress-container');
  const progressPercent = root.getElementById('progress-percent');
  const progressFraction = root.getElementById('progress-fraction');
  const progressBarFill = root.getElementById('progress-bar-fill');
  const progressStatus = root.getElementById('progress-status-text');
  const batchInfoText = root.getElementById('batch-info-text');

  if (batchDownloadBtn) batchDownloadBtn.classList.add('hidden');
  if (progressContainer) progressContainer.classList.remove('hidden');
  if (batchInfoText) batchInfoText.textContent = 'Executing sequential downloads. Please keep this tab open.';

  // Dim active single details card to prevent collision clicks
  const activeSection = root.getElementById('active-section');
  if (activeSection) activeSection.style.opacity = '0.5';

  const total = batchQueue.length;

  for (let i = 0; i < total; i++) {
    if (batchCancelRequested) {
      console.log('[Unacademy PDF Batch] Download process stopped by user.');
      break;
    }

    const item = batchQueue[i];
    const itemName = item.textContent.trim();

    // 1. Update UI Progress
    const percent = Math.round((i / total) * 100);
    if (progressPercent) progressPercent.textContent = `${percent}%`;
    if (progressFraction) progressFraction.textContent = `${i} / ${total}`;
    if (progressBarFill) progressBarFill.style.width = `${percent}%`;
    if (progressStatus) progressStatus.textContent = `Clicking: ${itemName}`;

    // 2. Scroll into view and click
    item.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await delay(300);
    item.click();

    // 3. Wait for PDF Detector (inject.js) to intercept S3 URL
    if (progressStatus) progressStatus.textContent = `Waiting for link: ${itemName}`;
    try {
      const data = await waitForPdfDetection(7500); // 7.5 seconds timeout
      
      if (progressStatus) progressStatus.textContent = `Downloading: ${itemName}`;
      
      // Send download message to background
      await new Promise((resolve) => {
        chrome.runtime.sendMessage({
          action: 'download_pdf',
          url: data.pdfUrl,
          name: data.pdfName
        }, (res) => {
          resolve(res);
        });
      });
      
      // Update details panel with last captured details
      updateActivePdfUi(data.pdfUrl, data.pdfName);
    } catch (err) {
      console.warn(`[Unacademy PDF Batch] Failed to capture link for "${itemName}":`, err.message);
      if (progressStatus) progressStatus.textContent = `Skipped (Timeout): ${itemName}`;
      await delay(1000);
    }

    // 4. Brief cooldown delay between clicks to prevent S3 API request throttling
    if (!batchCancelRequested) {
      await delay(1200);
    }
  }

  isBatchDownloading = false;
  
  if (!batchCancelRequested) {
    if (progressPercent) progressPercent.textContent = '100%';
    if (progressFraction) progressFraction.textContent = `${total} / ${total}`;
    if (progressBarFill) progressBarFill.style.width = '100%';
    if (progressStatus) progressStatus.textContent = 'All downloads finished!';
  } else {
    if (progressStatus) progressStatus.textContent = 'Batch download stopped.';
  }

  if (activeSection) activeSection.style.opacity = '1';
  batchCancelRequested = false;

  // Wait 3 seconds, then restore original batch download button state
  await delay(3000);
  if (!isBatchDownloading) {
    if (progressContainer) progressContainer.classList.add('hidden');
    if (batchDownloadBtn) batchDownloadBtn.classList.remove('hidden');
    scanPageForSubItems();
  }
}

// 4. Handle PDF Detection from inject.js
function handlePdfDetected(pdfUrl, pdfName, sourceUrl) {
  // Register with background script
  chrome.runtime.sendMessage({
    action: 'register_pdf',
    url: pdfUrl,
    name: pdfName,
    sourceUrl: sourceUrl
  });

  // Display details on floating card
  updateActivePdfUi(pdfUrl, pdfName);
}

// Listen to intercepted events posted by inject.js
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (event.data && event.data.type === 'UNACADEMY_PDF_DETECTED') {
    handlePdfDetected(event.data.pdfUrl, event.data.pdfName, event.data.sourceUrl);
  }
});

// Setup on-page rendering and scan loops when DOM elements are ready
function init() {
  if (document.body) {
    ensureUiContainer();
    startScanning();
  } else {
    // Listen for DOMContentLoaded to initialize
    document.addEventListener('DOMContentLoaded', () => {
      ensureUiContainer();
      startScanning();
    });
  }
}

init();
