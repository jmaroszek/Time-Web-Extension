export const MARKER_VERSION = 1 as const;
export const MARKER_PREFIX = "[[TIME_URL_V1:";
export const MARKER_SUFFIX = "]]";
export const MAX_PATHNAME_LENGTH = 4_096;
export const MAX_MARKER_CANDIDATE_LENGTH = 8_192;
export const POLL_INTERVAL_MS = 500;

export const SUPPORTED_PROTOCOLS = new Set(["http:", "https:"]);

