import { POLL_INTERVAL_MS } from "./constants";
import {
  INITIAL_RUNTIME_STATE,
  reconcileTitle,
  type RuntimeState
} from "./title";
import { reducePageLocation, type PageLocation } from "./url";

type EventTargetLike = Pick<EventTarget, "addEventListener" | "removeEventListener">;

export type ContentScriptEnvironment = {
  window: EventTargetLike & {
    setInterval(handler: TimerHandler, timeout?: number): number;
    clearInterval(id: number | undefined): void;
  };
  document: Document;
  location: PageLocation;
  MutationObserver: typeof MutationObserver;
  queueMicrotask(callback: VoidFunction): void;
};

export function browserEnvironment(): ContentScriptEnvironment {
  return {
    window,
    document,
    location,
    MutationObserver,
    // Bound to the window: the browser rejects this WebIDL operation with
    // "Illegal Invocation" when it is called with the environment as receiver.
    queueMicrotask: window.queueMicrotask.bind(window)
  };
}

export function startContentScript(
  environment: ContentScriptEnvironment = browserEnvironment()
): () => void {
  const { document, location, window: browserWindow } = environment;
  let state: RuntimeState = { ...INITIAL_RUNTIME_STATE };
  let stopped = false;
  let reconciliationScheduled = false;
  let ownedTitleElement: HTMLTitleElement | null = null;

  const rootObserver = new environment.MutationObserver(() => scheduleReconcile(true));
  const headObserver = new environment.MutationObserver(() => scheduleReconcile(true));
  const titleObserver = new environment.MutationObserver(() => scheduleReconcile(true));

  function refreshObservers(): void {
    rootObserver.disconnect();
    headObserver.disconnect();
    titleObserver.disconnect();

    if (document.documentElement !== null) {
      rootObserver.observe(document.documentElement, { childList: true });
    } else {
      rootObserver.observe(document, { childList: true });
    }

    if (document.head !== null) {
      headObserver.observe(document.head, { childList: true });
      const titleElement = document.head.querySelector("title");
      if (titleElement !== null) {
        titleObserver.observe(titleElement, {
          childList: true,
          characterData: true,
          subtree: true
        });
      }
    }
  }

  function yieldToPageCreatedTitle(): void {
    if (
      ownedTitleElement !== null
      && (!ownedTitleElement.isConnected || document.head?.contains(ownedTitleElement) !== true)
    ) {
      ownedTitleElement = null;
    }

    if (document.head === null) return;
    const titleElements = [...document.head.querySelectorAll("title")];
    const firstTitle = titleElements[0];
    const timeManagedTitle = ownedTitleElement
      ?? (
        firstTitle?.textContent === state.lastWrittenTitle
          ? firstTitle
          : null
      );
    const pageCreatedTitle = titleElements.find((element) => element !== timeManagedTitle);
    if (timeManagedTitle !== null && pageCreatedTitle !== undefined) {
      timeManagedTitle.remove();
      ownedTitleElement = null;
    }
  }

  function reconcile(rebindObservers = false): void {
    if (stopped) return;
    yieldToPageCreatedTitle();
    if (rebindObservers) refreshObservers();
    const titleBeforeReconciliation = document.head?.querySelector("title") ?? null;
    const previousWrittenTitle = state.lastWrittenTitle;
    state = reconcileTitle(document, location, state);
    if (
      titleBeforeReconciliation === null
      && state.lastWrittenTitle !== previousWrittenTitle
      && document.head !== null
    ) {
      ownedTitleElement = document.head.querySelector("title");
    }
  }

  function scheduleReconcile(rebindObservers: boolean): void {
    if (stopped || reconciliationScheduled) return;
    reconciliationScheduled = true;
    environment.queueMicrotask(() => {
      reconciliationScheduled = false;
      reconcile(rebindObservers);
    });
  }

  function stopPolling(): void {
    if (state.pollTimer === null) return;
    browserWindow.clearInterval(state.pollTimer);
    state = { ...state, pollTimer: null };
  }

  function pollLocation(): void {
    const current = reducePageLocation(location);
    const titleStructureChanged = (
      document.head?.getElementsByTagName("title").length ?? 0
    ) > 1;
    if (
      current !== null
      && (
        current.reducedUrl !== state.lastReducedUrl
        || document.title !== state.lastWrittenTitle
        || titleStructureChanged
      )
    ) {
      reconcile(titleStructureChanged);
    }
  }

  function startPolling(): void {
    if (state.pollTimer !== null || document.visibilityState !== "visible") return;
    const pollTimer = browserWindow.setInterval(pollLocation, POLL_INTERVAL_MS);
    state = { ...state, pollTimer };
  }

  function syncPolling(): void {
    if (document.visibilityState === "visible") {
      reconcile(true);
      startPolling();
    } else {
      stopPolling();
    }
  }

  const onNavigation = (): void => reconcile();
  const onPageShow = (): void => syncPolling();
  const onPageHide = (): void => stopPolling();
  const onFocus = (): void => reconcile();
  const onVisibilityChange = (): void => syncPolling();

  browserWindow.addEventListener("popstate", onNavigation);
  browserWindow.addEventListener("pageshow", onPageShow);
  browserWindow.addEventListener("pagehide", onPageHide);
  browserWindow.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibilityChange);

  refreshObservers();
  reconcile();
  startPolling();

  return () => {
    if (stopped) return;
    stopped = true;
    stopPolling();
    rootObserver.disconnect();
    headObserver.disconnect();
    titleObserver.disconnect();
    browserWindow.removeEventListener("popstate", onNavigation);
    browserWindow.removeEventListener("pageshow", onPageShow);
    browserWindow.removeEventListener("pagehide", onPageHide);
    browserWindow.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
