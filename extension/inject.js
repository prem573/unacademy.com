(function() {
  const DEBUG = true;
  const log = (...args) => DEBUG && console.log('[Unacademy PDF Hook]:', ...args);

  // Helper to check and process response data
  function checkResponseData(data, requestUrl) {
    if (!data) return;

    // Direct match for notes API
    if (data.notes_url) {
      log('Detected PDF via direct notes_url field:', data.notes_url);
      window.postMessage({
        type: 'UNACADEMY_PDF_DETECTED',
        pdfUrl: data.notes_url,
        pdfName: data.name || 'Unacademy Note',
        sourceUrl: requestUrl
      }, '*');
      return;
    }

    // Deep search helper for any .pdf url in JSON response
    const foundPdfs = [];
    function deepSearch(obj, nameHint = 'Unacademy Note') {
      if (!obj) return;
      if (typeof obj === 'string') {
        if (obj.startsWith('http') && (obj.includes('.pdf') || obj.includes('/notes/'))) {
          foundPdfs.push({ url: obj, name: nameHint });
        }
        return;
      }
      if (Array.isArray(obj)) {
        obj.forEach(item => deepSearch(item, nameHint));
        return;
      }
      if (typeof obj === 'object') {
        const nameVal = obj.name || obj.title || obj.display_name || nameHint;
        for (let key in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, key)) {
            deepSearch(obj[key], nameVal);
          }
        }
      }
    }

    deepSearch(data);

    if (foundPdfs.length > 0) {
      foundPdfs.forEach(pdf => {
        log('Detected PDF via deep search:', pdf.url);
        window.postMessage({
          type: 'UNACADEMY_PDF_DETECTED',
          pdfUrl: pdf.url,
          pdfName: pdf.name || 'Unacademy Note',
          sourceUrl: requestUrl
        }, '*');
      });
    }
  }

  // Intercept window.fetch
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const response = await originalFetch.apply(this, args);
    const url = args[0];
    const urlString = typeof url === 'string' ? url : (url && url.url) || '';

    // Only intercept requests on unacademy.com APIs
    if (urlString.includes('/api/')) {
      try {
        const clone = response.clone();
        const contentType = clone.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const data = await clone.json();
          checkResponseData(data, urlString);
        }
      } catch (err) {
        // Silent catch for parsing errors or connection loss during clone
      }
    }
    return response;
  };

  // Intercept XMLHttpRequest
  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    this._url = typeof url === 'string' ? url : url.toString();
    return originalOpen.apply(this, arguments);
  };

  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function() {
    this.addEventListener('load', function() {
      if (this._url && this._url.includes('/api/')) {
        try {
          const contentType = this.getResponseHeader('content-type');
          if (contentType && contentType.includes('application/json')) {
            const data = JSON.parse(this.responseText);
            checkResponseData(data, this._url);
          }
        } catch (err) {
          // Silent catch
        }
      }
    });
    return originalSend.apply(this, arguments);
  };

  log('Hook initialized successfully.');
})();
