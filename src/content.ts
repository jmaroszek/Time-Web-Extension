import { startContentScript } from "./navigation";

if (window.top === window) {
  startContentScript();
}

