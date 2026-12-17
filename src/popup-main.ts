import { callbackTabsApi, runPopup } from "./popup";

// Each extension call is written out by name: scripts/verify-package.mjs holds
// the built popup to that list.
void runPopup(document, callbackTabsApi({
  runtime: {
    get lastError() {
      return chrome.runtime.lastError;
    }
  },
  tabs: {
    query: (queryInfo, callback) => chrome.tabs.query(queryInfo, callback),
    sendMessage: (tabId, message, callback) => chrome.tabs.sendMessage(tabId, message, callback)
  }
}), navigator.platform);
