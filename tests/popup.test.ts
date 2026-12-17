import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  callbackTabsApi,
  type CallbackChrome,
  CHECKING_VIEW,
  describeTab,
  displaySite,
  fetchActiveTabStatus,
  isMacPlatform,
  POPUP_TEXT,
  renderView,
  runPopup,
  type TabsApi
} from "../src/popup";
import { STATUS_REQUEST } from "../src/status";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadPopupDocument(): Promise<void> {
  const html = await readFile(path.join(root, "src", "popup.html"), "utf8");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.documentElement.innerHTML = parsed.documentElement.innerHTML;
  document.documentElement.lang = parsed.documentElement.lang;
}

function visibleText(): string[] {
  return [...document.querySelectorAll<HTMLElement>("main > *")]
    .filter((element) => !element.hidden)
    .map((element) => element.textContent ?? "");
}

describe("displaySite", () => {
  it.each([
    ["https://www.youtube.com/", "youtube.com"],
    ["https://YouTube.com/", "youtube.com"],
    ["https://docs.github.com/", "docs.github.com"],
    ["https://example.com:8443/", "example.com"],
    ["https://example.com./", "example.com"],
    ["http://localhost:5173/", "localhost"],
    ["http://127.0.0.1:8080/", "127.0.0.1"],
    ["https://www.example.co.uk/", "example.co.uk"],
    ["https://xn--bcher-kva.example/", "xn--bcher-kva.example"]
  ])("shows %s as %s", (reducedUrl, expected) => {
    expect(displaySite(reducedUrl)).toBe(expected);
  });

  it("refuses a value that is not a URL", () => {
    expect(displaySite("not a url")).toBeNull();
  });
});

describe("isMacPlatform", () => {
  it.each([
    ["MacIntel", true],
    ["macOS", true],
    ["Win32", false],
    ["Linux x86_64", false],
    ["", false]
  ])("treats %s as Mac: %s", (platform, expected) => {
    expect(isMacPlatform(platform)).toBe(expected);
  });
});

describe("describeTab", () => {
  const marked = { reducedUrl: "https://www.youtube.com/", marking: true };

  it("names the site of a marked tab", () => {
    expect(describeTab(marked, false)).toEqual({
      state: "marking",
      heading: "Time can see this tab",
      site: "youtube.com",
      detail: POPUP_TEXT.seenDetail,
      macNote: null
    });
  });

  it("adds the Accessibility note on a Mac only", () => {
    expect(describeTab(marked, true).macNote).toBe(POPUP_TEXT.macNote);
    expect(describeTab(marked, false).macNote).toBeNull();
  });

  it("says plainly when no content script answers", () => {
    expect(describeTab(null, true)).toEqual({
      state: "unreachable",
      heading: "Time can’t see this tab",
      site: null,
      detail: POPUP_TEXT.unreachableDetail,
      macNote: null
    });
  });

  it("treats a malformed answer as no answer", () => {
    for (const reply of [undefined, "yes", {}, { marking: "true" }, { marking: true, reducedUrl: 5 }]) {
      expect(describeTab(reply, false).state).toBe("unreachable");
    }
  });

  it("says when the script runs but the title has no marker", () => {
    const view = describeTab({ reducedUrl: "https://example.com/", marking: false }, true);
    expect(view.state).toBe("not-marking");
    expect(view.heading).toBe(POPUP_TEXT.unseenHeading);
    expect(view.detail).toBe(POPUP_TEXT.notMarkingDetail);
    expect(view.site).toBeNull();
    expect(view.macNote).toBeNull();
  });

  it("never claims a site it cannot name", () => {
    expect(describeTab({ reducedUrl: null, marking: true }, false).state).toBe("not-marking");
    expect(describeTab({ reducedUrl: "nonsense", marking: true }, false).state).toBe("not-marking");
  });

  it("never claims anything about the Time app's state", () => {
    const everything = Object.values(POPUP_TEXT).join(" ").toLowerCase();
    for (const claim of ["running", "recording", "installed", "is open", "connected", "tracking"]) {
      expect(everything).not.toContain(claim);
    }
  });
});

describe("fetchActiveTabStatus", () => {
  it("asks the active tab with the versioned request", async () => {
    const api: TabsApi = {
      activeTabId: vi.fn(async () => 7),
      requestStatus: vi.fn(async () => "reply")
    };
    await expect(fetchActiveTabStatus(api)).resolves.toBe("reply");
    expect(api.requestStatus).toHaveBeenCalledWith(7, STATUS_REQUEST);
  });

  it("gives up without a tab", async () => {
    const api: TabsApi = {
      activeTabId: async () => null,
      requestStatus: vi.fn(async () => "reply")
    };
    await expect(fetchActiveTabStatus(api)).resolves.toBeNull();
    expect(api.requestStatus).not.toHaveBeenCalled();
  });

  it("treats a rejected request as no answer", async () => {
    const api: TabsApi = {
      activeTabId: async () => 1,
      requestStatus: async () => { throw new Error("Receiving end does not exist."); }
    };
    await expect(fetchActiveTabStatus(api)).resolves.toBeNull();
  });

  it("stops waiting for a tab that never answers", async () => {
    vi.useFakeTimers();
    try {
      const api: TabsApi = {
        activeTabId: async () => 1,
        requestStatus: () => new Promise(() => undefined)
      };
      const pending = fetchActiveTabStatus(api, 1_000);
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(pending).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

// A stand-in for the `chrome` namespace. `noError` is what each browser leaves
// in lastError after a call that worked: undefined in Chrome, null in Firefox.
function fakeChrome(
  noError: null | undefined,
  options: { failQuery?: boolean; failMessage?: boolean } = {}
): CallbackChrome & { sent: Array<{ tabId: number; message: unknown }> } {
  const runtime: { lastError: { message?: string } | null | undefined } = { lastError: noError };
  const sent: Array<{ tabId: number; message: unknown }> = [];
  const call = <T>(fail: boolean | undefined, callback: (value: T) => void, value: T) => {
    runtime.lastError = fail ? { message: "Receiving end does not exist." } : noError;
    callback(value);
    runtime.lastError = noError;
  };
  return {
    runtime,
    sent,
    tabs: {
      query: (_queryInfo, callback) => call(options.failQuery, callback, options.failQuery ? [] : [{ id: 7 }]),
      sendMessage: (tabId, message, callback) => {
        sent.push({ tabId, message });
        call(options.failMessage, callback, options.failMessage ? undefined : { reducedUrl: "https://www.youtube.com/", marking: true });
      }
    }
  };
}

describe("callbackTabsApi", () => {
  it.each([
    ["Firefox", null],
    ["Chrome", undefined]
  ] as const)("reads a marked tab in %s", async (_browser, noError) => {
    const api = fakeChrome(noError);
    const view = describeTab(await fetchActiveTabStatus(callbackTabsApi(api)), false);
    expect(api.sent).toEqual([{ tabId: 7, message: STATUS_REQUEST }]);
    expect(view.state).toBe("marking");
    expect(view.site).toBe("youtube.com");
  });

  it.each([null, undefined])("treats a failed message as no answer (no-error value %s)", async (noError) => {
    const api = fakeChrome(noError, { failMessage: true });
    expect(await fetchActiveTabStatus(callbackTabsApi(api))).toBeNull();
  });

  it.each([null, undefined])("gives up when the tab query fails (no-error value %s)", async (noError) => {
    const api = fakeChrome(noError, { failQuery: true });
    expect(await fetchActiveTabStatus(callbackTabsApi(api))).toBeNull();
    expect(api.sent).toEqual([]);
  });
});

describe("popup document", () => {
  beforeEach(loadPopupDocument);
  afterEach(() => {
    document.documentElement.innerHTML = "<head></head><body></body>";
    document.documentElement.removeAttribute("lang");
  });

  it("starts in the checking state before any script runs", () => {
    expect(document.getElementById("status")?.dataset["state"]).toBe("checking");
    expect(visibleText()).toEqual([POPUP_TEXT.checkingHeading]);
  });

  it("is labelled for assistive technology", () => {
    expect(document.documentElement.getAttribute("lang")).toBe("en");
    expect(document.getElementById("status")?.getAttribute("aria-live")).toBe("polite");
    expect(document.querySelector("h1")?.id).toBe("heading");
  });

  it("shows a marked tab's site", async () => {
    const view = await runPopup(document, {
      activeTabId: async () => 3,
      requestStatus: async () => ({ reducedUrl: "https://www.youtube.com/", marking: true })
    }, "Win32");
    expect(view.state).toBe("marking");
    expect(document.getElementById("status")?.dataset["state"]).toBe("marking");
    expect(visibleText()).toEqual([
      "Time can see this tab",
      "youtube.com",
      POPUP_TEXT.seenDetail
    ]);
  });

  it("shows the Mac note on a Mac", async () => {
    await runPopup(document, {
      activeTabId: async () => 3,
      requestStatus: async () => ({ reducedUrl: "https://example.com/", marking: true })
    }, "MacIntel");
    expect(visibleText()).toEqual([
      "Time can see this tab",
      "example.com",
      POPUP_TEXT.seenDetail,
      POPUP_TEXT.macNote
    ]);
  });

  it("shows the restricted-page text when the tab cannot be reached", async () => {
    await runPopup(document, {
      activeTabId: async () => 3,
      requestStatus: async () => null
    }, "MacIntel");
    expect(document.getElementById("status")?.dataset["state"]).toBe("unreachable");
    expect(visibleText()).toEqual([
      "Time can’t see this tab",
      POPUP_TEXT.unreachableDetail
    ]);
  });

  it("clears an earlier site when the state changes", () => {
    renderView(document, describeTab({ reducedUrl: "https://example.com/", marking: true }, true));
    renderView(document, CHECKING_VIEW);
    expect(visibleText()).toEqual([POPUP_TEXT.checkingHeading]);
    expect(document.getElementById("site")?.textContent).toBe("");
  });

  it("does nothing in a document without the popup's elements", () => {
    document.documentElement.innerHTML = "<head></head><body></body>";
    expect(() => renderView(document, CHECKING_VIEW)).not.toThrow();
  });
});
