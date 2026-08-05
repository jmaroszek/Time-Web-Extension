import { SUPPORTED_PROTOCOLS } from "./constants";

// The marker reports the site, never the page. Omitting `pathname` from this
// type is the guarantee: the content script cannot read a path it never
// receives, so path capture cannot return by accident.
export type PageLocation = Pick<Location, "origin" | "protocol">;

export function reducePageLocation(location: PageLocation): string | null {
  if (!SUPPORTED_PROTOCOLS.has(location.protocol) || location.origin === "null") {
    return null;
  }

  // The trailing slash keeps the value a well-formed V1 candidate --
  // `origin + pathname` with a root pathname -- so the desktop parser and the
  // shared protocol fixture need no change to accept a site-only marker.
  return `${location.origin}/`;
}
