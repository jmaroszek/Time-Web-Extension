import {
  MARKER_PREFIX,
  MARKER_SUFFIX,
  MAX_MARKER_CANDIDATE_LENGTH,
  MARKER_VERSION
} from "./constants";
import { reducePageLocation, type PageLocation } from "./url";

export type RuntimeState = {
  lastReducedUrl: string | null;
  lastWrittenTitle: string | null;
  lastCleanTitle: string;
  pathnameWasTruncated: boolean;
  pollTimer: number | null;
};

export type TitleDocument = {
  head: HTMLHeadElement | null;
  title: string;
};

export type TerminalMarkerSplit = {
  originalTitle: string;
  candidate: string | null;
};

export const INITIAL_RUNTIME_STATE: RuntimeState = {
  lastReducedUrl: null,
  lastWrittenTitle: null,
  lastCleanTitle: "",
  pathnameWasTruncated: false,
  pollTimer: null
};

function isValidExtensionCandidate(candidate: string): boolean {
  if (!candidate || candidate.length > MAX_MARKER_CANDIDATE_LENGTH) {
    return false;
  }

  try {
    const parsed = new URL(candidate);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:")
      && parsed.hostname.length > 0
      && parsed.username === ""
      && parsed.password === ""
      && parsed.search === ""
      && parsed.hash === ""
      && candidate === `${parsed.origin}${parsed.pathname}`
    );
  } catch {
    return false;
  }
}

export function splitTerminalV1Marker(title: string): TerminalMarkerSplit {
  if (!title.endsWith(MARKER_SUFFIX)) {
    return { originalTitle: title, candidate: null };
  }

  const markerStart = title.lastIndexOf(MARKER_PREFIX);
  if (markerStart < 0) {
    return { originalTitle: title, candidate: null };
  }

  const candidate = title.slice(
    markerStart + MARKER_PREFIX.length,
    -MARKER_SUFFIX.length
  );
  if (!isValidExtensionCandidate(candidate)) {
    return { originalTitle: title, candidate: null };
  }

  const ownedSeparatorLength = markerStart > 0 && title[markerStart - 1] === " " ? 1 : 0;
  return {
    originalTitle: title.slice(0, markerStart - ownedSeparatorLength),
    candidate
  };
}

export function composeTitle(originalTitle: string, reducedUrl: string): string {
  const marker = `${MARKER_PREFIX}${reducedUrl}${MARKER_SUFFIX}`;
  return originalTitle.length === 0 ? marker : `${originalTitle} ${marker}`;
}

export function reconcileTitle(
  document: TitleDocument,
  location: PageLocation,
  state: RuntimeState
): RuntimeState {
  const reduced = reducePageLocation(location);
  if (reduced === null || document.head === null) {
    return state;
  }

  const currentTitle = document.title;
  if (
    currentTitle === state.lastWrittenTitle
    && reduced.reducedUrl === state.lastReducedUrl
  ) {
    return state;
  }

  const originalTitle = currentTitle === state.lastWrittenTitle
    ? state.lastCleanTitle
    : splitTerminalV1Marker(currentTitle).originalTitle;
  const nextTitle = composeTitle(originalTitle, reduced.reducedUrl);

  if (currentTitle !== nextTitle) {
    try {
      document.title = nextTitle;
    } catch {
      return state;
    }
  }

  return {
    ...state,
    lastReducedUrl: reduced.reducedUrl,
    lastWrittenTitle: nextTitle,
    lastCleanTitle: originalTitle,
    pathnameWasTruncated: reduced.pathnameWasTruncated
  };
}

export type ParsedBrowserTitle =
  | {
      markerVersion: typeof MARKER_VERSION;
      originalTitle: string;
      reducedUrl: string;
    }
  | {
      markerVersion: null;
      originalTitle: string;
      reducedUrl: null;
    };

export function parseBrowserTitle(title: string): ParsedBrowserTitle {
  const parsed = splitTerminalV1Marker(title);
  if (parsed.candidate === null) {
    return { markerVersion: null, originalTitle: title, reducedUrl: null };
  }
  return {
    markerVersion: MARKER_VERSION,
    originalTitle: parsed.originalTitle,
    reducedUrl: parsed.candidate
  };
}
