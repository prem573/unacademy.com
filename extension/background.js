// background.js for Unacademy PDF Detector

// Helper to sanitize filename for download
function sanitizeFilename(name) {
  if (!name) return 'Unacademy_Note.pdf';
  
  // Replace forbidden characters in Windows/Mac/Linux filenames
  let clean = name.replace(/[\\/:*?"<>|\r\n\t]/g, '-');
  
  // Remove multiple spaces, leading/trailing whitespace
  clean = clean.replace(/\s+/g, ' ').trim();
  
  // Ensure it ends with .pdf extension
  if (!clean.toLowerCase().endsWith('.pdf')) {
    clean += '.pdf';
  }
  
  return clean;
}

// Clean up storage when a tab is closed to prevent memory leaks
chrome.tabs.onRemoved.addListener((tabId) => {
  const key = `pdfs_${tabId}`;
  chrome.storage.local.remove(key, () => {
    console.log(`Cleaned up storage for tab: ${tabId}`);
  });
});

// Listen for messages from content scripts or the popup UI
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const tabId = sender.tab ? sender.tab.id : null;

  if (request.action === 'register_pdf') {
    if (!tabId) {
      sendResponse({ success: false, error: 'No tab context' });
      return;
    }
    
    const { url, name, sourceUrl } = request;
    const key = `pdfs_${tabId}`;
    
    chrome.storage.local.get([key], (result) => {
      let list = result[key] || [];
      
      // Prevent duplicates by checking if the URL is already in the list
      const exists = list.some(item => item.url === url);
      if (!exists) {
        list.push({
          url: url,
          name: name,
          sourceUrl: sourceUrl,
          detectedAt: Date.now()
        });
        
        chrome.storage.local.set({ [key]: list }, () => {
          console.log(`Registered PDF for tab ${tabId}: ${name}`);
          sendResponse({ success: true });
        });
      } else {
        sendResponse({ success: true, info: 'Already registered' });
      }
    });
    
    return true; // Keep message channel open for async response
  }
  
  if (request.action === 'clear_pdfs') {
    if (tabId) {
      const key = `pdfs_${tabId}`;
      chrome.storage.local.remove(key, () => {
        console.log(`Cleared PDF cache for tab ${tabId}`);
        sendResponse({ success: true });
      });
    } else {
      sendResponse({ success: false, error: 'No tab context to clear' });
    }
    return true;
  }

  if (request.action === 'download_pdf') {
    const { url, name } = request;
    const filename = sanitizeFilename(name);
    
    console.log(`Starting download for: ${filename}`);
    
    chrome.downloads.download({
      url: url,
      filename: filename,
      conflictAction: 'uniquify',
      saveAs: false
    }, (downloadId) => {
      if (chrome.runtime.lastError) {
        console.error('Download failed:', chrome.runtime.lastError.message);
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        console.log(`Download started with ID: ${downloadId}`);
        sendResponse({ success: true, downloadId: downloadId });
      }
    });
    
    return true; // Keep message channel open for async response
  }
});
