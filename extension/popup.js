// popup.js - Controls the extension popup UI

document.addEventListener('DOMContentLoaded', () => {
  const emptyState = document.getElementById('empty-state');
  const pdfListContainer = document.getElementById('pdf-list');
  const pdfCountBadge = document.getElementById('pdf-count-badge');
  const searchInput = document.getElementById('search-input');
  
  // Help Modal Selectors
  const helpBtn = document.getElementById('how-to-use-btn');
  const helpModal = document.getElementById('help-modal');
  const modalCloseBtn = document.getElementById('modal-close-btn');

  let activeTabId = null;
  let detectedPdfs = [];

  // 1. Get current active tab to read its detected PDFs
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs && tabs[0]) {
      activeTabId = tabs[0].id;
      loadPdfsForTab(activeTabId);
    }
  });

  // 2. Load PDFs from chrome.storage.local
  function loadPdfsForTab(tabId) {
    const key = `pdfs_${tabId}`;
    chrome.storage.local.get([key], (result) => {
      detectedPdfs = result[key] || [];
      updateUi(detectedPdfs);
    });
  }

  // 3. Update the popup UI
  function updateUi(pdfs) {
    pdfCountBadge.textContent = pdfs.length;

    if (pdfs.length === 0) {
      emptyState.classList.remove('hidden');
      pdfListContainer.classList.add('hidden');
      searchInput.disabled = true;
      searchInput.value = '';
    } else {
      emptyState.classList.add('hidden');
      pdfListContainer.classList.remove('hidden');
      searchInput.disabled = false;
      renderList(pdfs);
    }
  }

  // 4. Render the PDF list
  function renderList(pdfsToRender) {
    pdfListContainer.innerHTML = '';
    
    pdfsToRender.forEach((pdf, index) => {
      const card = document.createElement('div');
      card.className = 'pdf-card';
      
      const timeString = new Date(pdf.detectedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      
      card.innerHTML = `
        <div class="pdf-card-title" title="${pdf.name}">${pdf.name}</div>
        <div class="pdf-card-meta">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
          </svg>
          Detected at ${timeString}
        </div>
        <div class="pdf-card-actions">
          <button class="btn btn-primary download-card-btn" data-index="${index}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            Download
          </button>
          
          <button class="btn btn-icon copy-card-btn" data-index="${index}" title="Copy PDF Link">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
            </svg>
          </button>

          <button class="btn btn-icon preview-card-btn" data-index="${index}" title="Open PDF Preview">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
              <polyline points="15 3 21 3 21 9"></polyline>
              <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
          </button>
        </div>
      `;
      
      pdfListContainer.appendChild(card);
    });

    // Wire up download buttons
    pdfListContainer.querySelectorAll('.download-card-btn').forEach(button => {
      button.addEventListener('click', (e) => {
        const index = e.currentTarget.getAttribute('data-index');
        const pdf = pdfsToRender[index];
        chrome.runtime.sendMessage({
          action: 'download_pdf',
          url: pdf.url,
          name: pdf.name
        });
      });
    });

    // Wire up copy buttons
    pdfListContainer.querySelectorAll('.copy-card-btn').forEach(button => {
      button.addEventListener('click', (e) => {
        const btn = e.currentTarget;
        const index = btn.getAttribute('data-index');
        const pdf = pdfsToRender[index];
        
        navigator.clipboard.writeText(pdf.url).then(() => {
          btn.classList.add('copied');
          btn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          `;
          setTimeout(() => {
            btn.classList.remove('copied');
            btn.innerHTML = `
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
              </svg>
            `;
          }, 2000);
        });
      });
    });

    // Wire up preview buttons
    pdfListContainer.querySelectorAll('.preview-card-btn').forEach(button => {
      button.addEventListener('click', (e) => {
        const index = e.currentTarget.getAttribute('data-index');
        const pdf = pdfsToRender[index];
        chrome.tabs.create({ url: pdf.url });
      });
    });
  }

  // 5. Search Filtering
  searchInput.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase().trim();
    if (!query) {
      renderList(detectedPdfs);
      return;
    }
    
    const filtered = detectedPdfs.filter(pdf => 
      pdf.name.toLowerCase().includes(query)
    );
    renderList(filtered);
  });

  // 6. Help Modal toggles
  helpBtn.addEventListener('click', () => {
    helpModal.classList.remove('hidden');
  });

  modalCloseBtn.addEventListener('click', () => {
    helpModal.classList.add('hidden');
  });

  // Close modal when clicking outside of contents
  helpModal.addEventListener('click', (e) => {
    if (e.target === helpModal) {
      helpModal.classList.add('hidden');
    }
  });
});
