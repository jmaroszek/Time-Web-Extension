import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POLL_INTERVAL_MS } from "../src/constants";
import { browserEnvironment, startContentScript } from "../src/navigation";

class SilentMutationObserver {
  disconnect(): void {}
  observe(): void {}
  takeRecords(): MutationRecord[] { return []; }
}

function setVisibility(value: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value
  });
}

async function flushMutationWork(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("content-script lifecycle", () => {
  let activeStops: Array<() => void>;

  function start(): () => void {
    const stop = startContentScript();
    activeStops.push(stop);
    return stop;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    activeStops = [];
    document.documentElement.innerHTML = "<head><title>Initial</title></head><body></body>";
    window.history.replaceState({}, "", "/a?secret=1#fragment");
    setVisibility("visible");
  });

  afterEach(() => {
    for (const stop of activeStops) stop();
    vi.useRealTimers();
  });

  it("marks the initial top-level page and starts one visible interval", () => {
    const stop = start();
    expect(document.title).toBe(
      `Initial [[${window.location.origin}/a:TIME_URL_V1]]`
    );
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("observes page-authored title changes without appending recursively", async () => {
    const stop = start();
    document.title = "Changed";
    await flushMutationWork();
    expect(document.title).toBe(
      `Changed [[${window.location.origin}/a:TIME_URL_V1]]`
    );
    expect(document.title.match(/:TIME_URL_V1\]\]/g)).toHaveLength(1);
    stop();
  });

  it("detects pushState within one polling interval", () => {
    const stop = start();
    window.history.pushState({}, "", "/b?private=yes#hidden");
    vi.advanceTimersByTime(POLL_INTERVAL_MS - 1);
    expect(document.title).toContain(`${window.location.origin}/a:TIME_URL_V1]]`);
    vi.advanceTimersByTime(1);
    expect(document.title).toContain(`${window.location.origin}/b:TIME_URL_V1]]`);
    expect(document.title).not.toContain("private=yes");
    expect(document.title).not.toContain("hidden");
    stop();
  });

  it("responds immediately to popstate and pageshow", () => {
    const stop = start();
    window.history.replaceState({}, "", "/pop");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(document.title).toContain(`${window.location.origin}/pop:TIME_URL_V1]]`);

    window.history.replaceState({}, "", "/shown");
    window.dispatchEvent(new PageTransitionEvent("pageshow"));
    expect(document.title).toContain(`${window.location.origin}/shown:TIME_URL_V1]]`);
    expect(vi.getTimerCount()).toBe(1);
    stop();
  });

  it("stops hidden polling, checks immediately when visible, and never duplicates timers", () => {
    const stop = start();
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);

    window.history.replaceState({}, "", "/hidden-change");
    vi.advanceTimersByTime(POLL_INTERVAL_MS * 2);
    expect(document.title).toContain(`${window.location.origin}/a:TIME_URL_V1]]`);

    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(document.title).toContain(`${window.location.origin}/hidden-change:TIME_URL_V1]]`);
    expect(vi.getTimerCount()).toBe(1);
    stop();
  });

  it("stops on pagehide and resumes on pageshow", () => {
    const stop = start();
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(vi.getTimerCount()).toBe(0);
    window.dispatchEvent(new PageTransitionEvent("pageshow"));
    expect(vi.getTimerCount()).toBe(1);
    stop();
  });

  it("rebinds when the title element is removed and recreated", async () => {
    const stop = start();
    document.querySelector("title")?.remove();
    await flushMutationWork();
    const replacement = document.createElement("title");
    replacement.textContent = "Replacement";
    document.head.append(replacement);
    await flushMutationWork();
    expect(document.title).toBe(
      `Replacement [[${window.location.origin}/a:TIME_URL_V1]]`
    );
    stop();
  });

  it("marks a head with no initial title and later yields to a page-created title", async () => {
    document.querySelector("title")?.remove();
    const stop = start();
    expect(document.title).toBe(`[[${window.location.origin}/a:TIME_URL_V1]]`);

    const pageTitle = document.createElement("title");
    pageTitle.textContent = "Created later";
    document.head.append(pageTitle);
    await flushMutationWork();
    expect(document.title).toBe(
      `Created later [[${window.location.origin}/a:TIME_URL_V1]]`
    );
    expect(document.querySelectorAll("title")).toHaveLength(1);
    stop();
  });

  it("restores a removed suffix on the title mutation signal", async () => {
    const stop = start();
    document.title = "Initial";
    await flushMutationWork();
    expect(document.title).toBe(
      `Initial [[${window.location.origin}/a:TIME_URL_V1]]`
    );
    stop();
  });

  it("uses visible polling as a safety net when a title mutation signal is missed", () => {
    const stop = startContentScript({
      ...browserEnvironment(),
      MutationObserver: SilentMutationObserver as unknown as typeof MutationObserver
    });
    activeStops.push(stop);
    document.title = "Polling fallback";
    vi.advanceTimersByTime(POLL_INTERVAL_MS - 1);
    expect(document.title).toBe("Polling fallback");
    vi.advanceTimersByTime(1);
    expect(document.title).toBe(
      `Polling fallback [[${window.location.origin}/a:TIME_URL_V1]]`
    );
  });

  it("uses visible polling to yield a marker-only title to a late page title", () => {
    document.querySelector("title")?.remove();
    const stop = startContentScript({
      ...browserEnvironment(),
      MutationObserver: SilentMutationObserver as unknown as typeof MutationObserver
    });
    activeStops.push(stop);
    const pageTitle = document.createElement("title");
    pageTitle.textContent = "Late title";
    document.head.append(pageTitle);
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    expect(document.title).toBe(
      `Late title [[${window.location.origin}/a:TIME_URL_V1]]`
    );
    expect(document.querySelectorAll("title")).toHaveLength(1);
  });

  it("survives a browser's queueMicrotask receiver check after a title mutation", async () => {
    // jsdom's queueMicrotask has no WebIDL brand check; a real browser throws
    // "Illegal Invocation" when the operation is called off the window.
    const realQueueMicrotask = globalThis.queueMicrotask;
    const guarded = function (this: unknown, callback: VoidFunction): void {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      realQueueMicrotask(callback);
    };
    globalThis.queueMicrotask = guarded as typeof queueMicrotask;
    try {
      const stop = start();
      document.title = "Brand checked";
      await flushMutationWork();
      expect(document.title).toBe(
        `Brand checked [[${window.location.origin}/a:TIME_URL_V1]]`
      );
      stop();
    } finally {
      globalThis.queueMicrotask = realQueueMicrotask;
    }
  });

  it("teardown removes observers, listeners, and polling", async () => {
    const stop = start();
    stop();
    stop();
    document.title = "After stop";
    window.history.pushState({}, "", "/after-stop");
    window.dispatchEvent(new PopStateEvent("popstate"));
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    await flushMutationWork();
    expect(document.title).toBe("After stop");
    expect(vi.getTimerCount()).toBe(0);
  });
});
