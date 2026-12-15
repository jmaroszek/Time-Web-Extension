import { runPopup, type TabsApi } from "./popup";

// Callback forms, because Firefox's `chrome` namespace does not promise them.
// Neither call needs a permission: without "tabs", the active tab comes back
// with its ID only, never its address or title.
const tabs: TabsApi = {
  activeTabId: () => new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (found) => {
      resolve(chrome.runtime.lastError === undefined ? found[0]?.id ?? null : null);
    });
  }),
  requestStatus: (tabId, message) => new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (reply) => {
      // No content script in the tab sets lastError; reading it is what keeps
      // the browser from logging an unchecked error.
      resolve(chrome.runtime.lastError === undefined ? reply : null);
    });
  })
};

void runPopup(document, tabs, navigator.platform);
