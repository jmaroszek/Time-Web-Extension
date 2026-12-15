import { startContentScript } from "./navigation";
import { listenForStatusRequests, readTabStatus } from "./status";

if (window.top === window) {
  startContentScript();
  // The toolbar popup asks this tab whether it is marked. Firefox also
  // provides the `chrome` namespace, so both packages keep one functional file.
  listenForStatusRequests(
    chrome.runtime.onMessage,
    chrome.runtime.id,
    () => readTabStatus(document, location)
  );
}
