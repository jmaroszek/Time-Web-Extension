export const MARKER_VERSION = 1 as const;
// The version token trails the reduced URL so that a truncated tab strip shows
// the site instead of the marker's own name.
export const MARKER_OPEN = "[[";
export const MARKER_SUFFIX = ":TIME_URL_V1]]";
// The marker this version writes is an origin, but the parser still accepts the
// longer origin+path markers an earlier version may have left in a title, so
// the candidate bound stays where it was.
export const MAX_MARKER_CANDIDATE_LENGTH = 8_192;
export const POLL_INTERVAL_MS = 500;

export const SUPPORTED_PROTOCOLS = new Set(["http:", "https:"]);

