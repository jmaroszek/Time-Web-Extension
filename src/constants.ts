export const MARKER_VERSION = 1 as const;
// The version token trails the reduced URL so that a truncated tab strip shows
// the site instead of the marker's own name.
export const MARKER_OPEN = "[[";
export const MARKER_SUFFIX = ":TIME_URL_V1]]";
export const MAX_PATHNAME_LENGTH = 4_096;
export const MAX_MARKER_CANDIDATE_LENGTH = 8_192;
export const POLL_INTERVAL_MS = 500;

export const SUPPORTED_PROTOCOLS = new Set(["http:", "https:"]);

