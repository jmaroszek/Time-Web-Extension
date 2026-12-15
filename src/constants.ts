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


// The one message the popup sends a tab. Versioned like the marker, so a popup
// and a content script from different releases fail closed instead of guessing.
export const STATUS_REQUEST_TYPE = "time-web-extension/tab-status-v1";
// A tab that never answers (a frozen or discarded page) must not leave the popup
// saying nothing.
export const STATUS_TIMEOUT_MS = 1_000;
