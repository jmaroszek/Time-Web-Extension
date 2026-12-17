import { STATUS_TIMEOUT_MS } from "./constants";
import { STATUS_REQUEST } from "./status";

export type PopupState = "checking" | "marking" | "not-marking" | "unreachable";

export type PopupView = {
  state: PopupState;
  heading: string;
  site: string | null;
  detail: string;
  macNote: string | null;
};

// Every user-facing string the popup can show. The popup never says whether
// the Time app is installed, running, or recording: the extension cannot know.
export const POPUP_TEXT = {
  checkingHeading: "Checking this tab…",
  seenHeading: "Time can see this tab",
  seenDetail: "The site is added to this tab’s title for the Time app to read. Nothing leaves your device.",
  macNote: "On a Mac, Time also needs Accessibility turned on to record websites.",
  unseenHeading: "Time can’t see this tab",
  notMarkingDetail: "This page isn’t keeping the site in its title right now. Reloading it may help.",
  unreachableDetail: "Browsers keep extensions out of some pages, like new tabs, settings, and extension stores. If this is a regular website, reload it."
} as const;

export const CHECKING_VIEW: PopupView = {
  state: "checking",
  heading: POPUP_TEXT.checkingHeading,
  site: null,
  detail: "",
  macNote: null
};

// Shows the site the way Time names it: host only, lowercase, no "www.", no
// port. Mirrors the desktop app's host normalization closely enough for a label.
export function displaySite(reducedUrl: string): string | null {
  let hostname: string;
  try {
    hostname = new URL(reducedUrl).hostname;
  } catch {
    return null;
  }
  hostname = hostname.toLowerCase().replace(/\.$/, "");
  if (hostname.startsWith("www.")) hostname = hostname.slice("www.".length);
  return hostname.length > 0 ? hostname : null;
}

export function isMacPlatform(platform: string): boolean {
  return /^mac/i.test(platform);
}

function isTabStatus(reply: unknown): reply is { reducedUrl: string | null; marking: boolean } {
  if (typeof reply !== "object" || reply === null) return false;
  const { reducedUrl, marking } = reply as { reducedUrl?: unknown; marking?: unknown };
  return typeof marking === "boolean" && (reducedUrl === null || typeof reducedUrl === "string");
}

// `reply` is whatever the tab's content script answered, or null when no
// content script answered at all: a browser page, a store page, a local file,
// or a site opened before the extension was installed.
export function describeTab(reply: unknown, onMac: boolean): PopupView {
  if (!isTabStatus(reply)) {
    return {
      state: "unreachable",
      heading: POPUP_TEXT.unseenHeading,
      site: null,
      detail: POPUP_TEXT.unreachableDetail,
      macNote: null
    };
  }

  const site = reply.reducedUrl === null ? null : displaySite(reply.reducedUrl);
  if (reply.marking && site !== null) {
    return {
      state: "marking",
      heading: POPUP_TEXT.seenHeading,
      site,
      detail: POPUP_TEXT.seenDetail,
      macNote: onMac ? POPUP_TEXT.macNote : null
    };
  }

  return {
    state: "not-marking",
    heading: POPUP_TEXT.unseenHeading,
    site: null,
    detail: POPUP_TEXT.notMarkingDetail,
    macNote: null
  };
}

export type TabsApi = {
  activeTabId(): Promise<number | null>;
  requestStatus(tabId: number, message: unknown): Promise<unknown>;
};

// The slice of the `chrome` namespace the popup calls. Neither call needs a
// permission: without "tabs", the active tab comes back with its ID only, never
// its address or title.
export type CallbackChrome = {
  runtime: { readonly lastError?: { message?: string } | null | undefined };
  tabs: {
    query(queryInfo: { active: true; currentWindow: true }, callback: (tabs: Array<{ id?: number }>) => void): void;
    sendMessage(tabId: number, message: unknown, callback: (reply: unknown) => void): void;
  };
};

// Callback forms, because Firefox's `chrome` namespace does not promise them.
// After a call that worked, Chrome leaves `lastError` undefined and Firefox
// sets it to null, so only a value means a failure. Testing for undefined alone
// made every Firefox answer look like an unreachable tab.
export function callbackTabsApi(api: CallbackChrome): TabsApi {
  const failed = (): boolean => api.runtime.lastError != null;
  return {
    activeTabId: () => new Promise((resolve) => {
      api.tabs.query({ active: true, currentWindow: true }, (found) => {
        resolve(failed() ? null : found[0]?.id ?? null);
      });
    }),
    requestStatus: (tabId, message) => new Promise((resolve) => {
      api.tabs.sendMessage(tabId, message, (reply) => {
        // No content script in the tab sets lastError; reading it is what keeps
        // the browser from logging an unchecked error.
        resolve(failed() ? null : reply);
      });
    })
  };
}

function withTimeout<T>(promise: Promise<T>, fallback: T, timeoutMs: number): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

export async function fetchActiveTabStatus(
  api: TabsApi,
  timeoutMs: number = STATUS_TIMEOUT_MS
): Promise<unknown> {
  const tabId = await withTimeout(api.activeTabId(), null, timeoutMs);
  if (tabId === null) return null;
  return withTimeout(api.requestStatus(tabId, STATUS_REQUEST), null, timeoutMs);
}

export function renderView(document: Document, view: PopupView): void {
  const root = document.getElementById("status");
  if (root === null) return;
  root.dataset["state"] = view.state;

  const heading = document.getElementById("heading");
  if (heading !== null) heading.textContent = view.heading;

  for (const [id, text] of [
    ["site", view.site],
    ["detail", view.detail || null],
    ["mac-note", view.macNote]
  ] as const) {
    const element = document.getElementById(id);
    if (element === null) continue;
    element.textContent = text ?? "";
    element.hidden = text === null;
  }
}

export async function runPopup(
  document: Document,
  api: TabsApi,
  platform: string,
  timeoutMs: number = STATUS_TIMEOUT_MS
): Promise<PopupView> {
  renderView(document, CHECKING_VIEW);
  const view = describeTab(await fetchActiveTabStatus(api, timeoutMs), isMacPlatform(platform));
  renderView(document, view);
  return view;
}
