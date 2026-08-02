import {
  MARKER_OPEN,
  MARKER_SUFFIX,
  MAX_MARKER_CANDIDATE_LENGTH,
  MARKER_VERSION
} from "./constants";
import { reducePageLocation, type PageLocation } from "./url";

export type RuntimeState = {
  lastReducedUrl: string | null;
  lastWrittenTitle: string | null;
  lastCleanTitle: string;
  // Spec 5.3 requires this ephemeral safety signal even though v1 has no
  // reader: it is deliberately never added to the marker, persisted, logged,
  // or reported. It is specified state, not a leftover -- do not drop it.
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

  // A candidate that passes must equal `origin + pathname`, and `URL.origin`
  // always serializes its scheme in lowercase. Anything else -- an uppercase
  // scheme, a leading space the URL parser would strip -- fails the round-trip
  // check below anyway, so this prefix test only skips work, never a match. It
  // keeps a title packed with "[[" from paying for one URL parse per opening.
  if (!candidate.startsWith("http")) {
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

  // "[[" alone is not distinctive, so a page-authored title or a pathname may
  // contain it. Walk candidate openings right to left and let strict candidate
  // validation decide; widening candidates can only get longer, so an
  // over-length candidate ends the search.
  const candidateEnd = title.length - MARKER_SUFFIX.length;

  // Time's parser uses Python's rfind(sub, 0, searchFrom), which requires the
  // whole opening below searchFrom and reports -1 on an empty range. JS
  // lastIndexOf constrains only the match's start index and clamps a negative
  // fromIndex to 0, so the naive translation re-finds index 0 forever on a
  // title that opens with "[[". Subtracting the opening's length restores the
  // exclusive-end range, and the loop condition keeps fromIndex off the clamp.
  for (let searchFrom = candidateEnd; searchFrom >= MARKER_OPEN.length; ) {
    const markerStart = title.lastIndexOf(MARKER_OPEN, searchFrom - MARKER_OPEN.length);
    if (markerStart < 0) break;

    const candidate = title.slice(markerStart + MARKER_OPEN.length, candidateEnd);
    if (candidate.length > MAX_MARKER_CANDIDATE_LENGTH) break;

    if (isValidExtensionCandidate(candidate)) {
      const ownedSeparatorLength =
        markerStart > 0 && title[markerStart - 1] === " " ? 1 : 0;
      return {
        originalTitle: title.slice(0, markerStart - ownedSeparatorLength),
        candidate
      };
    }

    searchFrom = markerStart;
  }

  return { originalTitle: title, candidate: null };
}

export function composeTitle(originalTitle: string, reducedUrl: string): string {
  const marker = `${MARKER_OPEN}${reducedUrl}${MARKER_SUFFIX}`;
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
