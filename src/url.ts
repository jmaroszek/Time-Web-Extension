import { MAX_PATHNAME_LENGTH, SUPPORTED_PROTOCOLS } from "./constants";

export type PageLocation = Pick<Location, "origin" | "pathname" | "protocol">;

export type ReducedPageLocation = {
  reducedUrl: string;
  pathnameWasTruncated: boolean;
};

function isHexDigit(value: string | undefined): boolean {
  return value !== undefined && /^[0-9a-f]$/i.test(value);
}

export function boundPathname(pathname: string): {
  pathname: string;
  pathnameWasTruncated: boolean;
} {
  if (pathname.length <= MAX_PATHNAME_LENGTH) {
    return { pathname, pathnameWasTruncated: false };
  }

  let boundary = MAX_PATHNAME_LENGTH;
  const lastIncluded = pathname.charCodeAt(boundary - 1);
  const firstExcluded = pathname.charCodeAt(boundary);

  if (
    lastIncluded >= 0xd800
    && lastIncluded <= 0xdbff
    && firstExcluded >= 0xdc00
    && firstExcluded <= 0xdfff
  ) {
    boundary -= 1;
  }

  for (let start = Math.max(0, boundary - 2); start < boundary; start += 1) {
    if (
      pathname[start] === "%"
      && isHexDigit(pathname[start + 1])
      && isHexDigit(pathname[start + 2])
      && boundary > start
      && boundary < start + 3
    ) {
      boundary = start;
      break;
    }
  }

  return {
    pathname: pathname.slice(0, boundary),
    pathnameWasTruncated: true
  };
}

export function reducePageLocation(location: PageLocation): ReducedPageLocation | null {
  if (!SUPPORTED_PROTOCOLS.has(location.protocol) || location.origin === "null") {
    return null;
  }

  const { pathname, pathnameWasTruncated } = boundPathname(location.pathname);
  return {
    reducedUrl: `${location.origin}${pathname}`,
    pathnameWasTruncated
  };
}

