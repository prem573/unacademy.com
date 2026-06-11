# Unacademy PDF Detector 🎓📄

[![Version](https://img.shields.io/badge/version-1.0.0-emerald.svg)](https://github.com/unacademy-pdf-detector)
[![Manifest Version](https://img.shields.io/badge/manifest-v3-blue.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![License](https://img.shields.io/badge/license-MIT-lightgrey.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Chrome%20%7C%20Edge%20%7C%20Brave-orange.svg)]()

Unacademy PDF Detector is a powerful, modern, and automated browser extension designed to instantly capture, preview, and download pre-signed S3 PDF workbook/note links from Unacademy. Built with a gorgeous glassmorphic UI and an automated batch downloading agent, it makes offline studying seamless.

---

## ✨ Key Features

- **🚀 Live Hook Interception:** Injects a lightweight request hook at `document_start` to intercept `fetch` and `XMLHttpRequest` API responses, extracting hidden or pre-signed PDF URLs before they are rendered.
- **⚡ Batch Download Automation:** Scans note page structures, sequentially scrolls and clicks each item, intercepts the generated download URL, and initiates the download—all automatically with built-in request throttling to prevent S3 API limits.
- **🎨 Shadow DOM Dashboard:** Injects a premium, isolated user interface on the page utilizing HSL color palettes, subtle micro-animations, and clean fonts (Google Fonts Outfit) that stays unaffected by Unacademy's stylesheets.
- **📂 Tab-Specific Popup Manager:** Shows a clean dashboard listing all captured PDFs for the current tab, complete with:
  - **🔍 Live Search Filtering:** Find specific note titles instantly.
  - **🔗 One-Click Clipboard Copying:** Quick copy of pre-signed URLs.
  - **👁️ Instant Preview:** View the PDF directly in a new tab.
  - **⬇️ Sanitized Background Downloads:** Auto-cleans file names to remove illegal OS characters.

---

## 🛠️ How It Works (Architecture)

The extension relies on a clean, message-passing microservice architecture inside Chrome:

```mermaid
sequenceDiagram
    participant WebPage as Unacademy Web Page
    participant Inject as inject.js (Page Context)
    participant Content as content.js (Shadow DOM UI)
    participant Background as background.js (Service Worker)
    participant Popup as popup.html/js (Extension UI)

    Note over WebPage,Inject: API Hooking
    WebPage->>Inject: fetch() or XHR request
    Inject->>Inject: Extract S3 PDF URL from JSON response
    Inject-->>Content: window.postMessage (UNACADEMY_PDF_DETECTED)
    
    Note over Content,Background: Registration & Storage
    Content->>Background: chrome.runtime.sendMessage (register_pdf)
    Background->>Background: Store in chrome.storage.local (tab-specific key)
    Content->>Content: Slide-in Floating Dashboard (Shadow DOM)

    Note over Popup,Background: Browser Action Popup UI
    Popup->>Background: Fetch stored URLs for active tab
    Background-->>Popup: Return PDF list
    Popup->>Popup: Render Searchable List / Trigger Preview / Copy Link
    
    Note over Content,Background: Automated Batch Downloading
    Content->>Content: Sequential click notes
    Content-->>Background: chrome.runtime.sendMessage (download_pdf)
    Background->>Background: chrome.downloads.download (Sanitize filename & Download)
```

---

## 🚀 Installation & Setup

Since this is currently in developer mode, follow these steps to load it into your browser:

1. **Clone/Download the repository:**
   ```bash
   git clone https://github.com/your-username/unacademy-pdf-detector.git
   ```
2. **Open Extensions Page:**
   Open Google Chrome (or any Chromium browser like Brave/Edge/Opera) and navigate to `chrome://extensions/`.
3. **Enable Developer Mode:**
   Toggle the **Developer mode** switch in the top right corner.
4. **Load Unpacked Extension:**
   Click **Load unpacked** in the top-left and select the `/extension` directory inside this project folder.
5. **Pin the Extension:**
   Click the puzzle icon in your browser toolbar and pin **Unacademy PDF Detector** for easy access!

---

## 📖 How to Use

### 1. Basic Single PDF Capture
1. Go to [unacademy.com](https://unacademy.com) and log into your account.
2. Navigate to any course page or class notes page under your goals.
3. When a PDF is loaded or accessed by the website, the extension will automatically intercept it.
4. A sleek **PDF Helper Dashboard** will slide in from the bottom-right showing the captured document name.
5. Click **Download PDF** to save it locally or click the **Link Icon** to copy the URL.

### 2. Automated Batch Downloader
1. Navigate to a notes section containing multiple PDF documents.
2. The Dashboard will auto-detect all workbooks on the page and display `Batch Download All (Count)`.
3. Click the **Batch Download All** button.
4. The extension will automatically scroll to each note, click it to trigger the API response, capture the PDF link, download the file, and proceed to the next item.
5. You can monitor progress with the live percentage bar, or click **Stop Download** to abort the run safely.

### 3. Using the Popup Window
- Click the extension icon in the toolbar at any time.
- View all PDFs detected during your current tab session.
- Type in the search bar to filter notes.
- Use the quick action buttons to **Download**, **Copy Link**, or **Preview (Open in new tab)**.

---

## 🎨 Design Aesthetics & UI Features

The interface has been meticulously designed to look modern and premium:
- **Glassmorphism:** Elegant overlays using `backdrop-filter: blur(20px)` and semi-transparent borders.
- **Dynamic Indicators:** Pulse animations to highlight new note detections.
- **Tailored HSL Colors:** Sleek dark UI with deep blue-slates (`#0f172a`) and vibrant emerald accents (`#10b981`).
- **Outfit Typography:** Clean, modern font imports for maximum readability.

---

## 🔒 Safety & Memory Management
- **Sandboxed shadow DOM:** UI elements cannot interfere with page styles, and page styles cannot break the extension UI.
- **Zero Memory Leaks:** The extension listens to `chrome.tabs.onRemoved` and automatically clears tab caches from local storage when tabs are closed.
- **Throttling:** Batch automation introduces smart cooldown delays (`1200ms` wait between actions) to mimic human behavior and protect your account from request rate limiting.

---

## 📄 File Structure

```text
├── README.md             # Project documentation (this file)
└── extension/            # Chrome Extension source files
    ├── manifest.json     # Extension configuration & permissions (v3)
    ├── background.js     # Background Service Worker (handles downloads & storage)
    ├── content.js        # Content script (injects DOM elements & controls batch agent)
    ├── inject.js         # API interception script (XHR & Fetch hooks)
    ├── popup.html        # HTML layout for Browser Action Popup
    ├── popup.css         # Styling for Browser Action Popup (glassmorphic theme)
    ├── popup.js          # Controller logic for Browser Action Popup
    └── icon.svg          # Extension logo/icon
```

---

## ⚖️ Disclaimer
*This tool is created for personal educational and backup purposes only. Please respect Unacademy's terms of service and copyright guidelines regarding course notes and study materials.*
