import { describe, expect, it } from "vitest";

import { MAX_PATHNAME_LENGTH } from "../src/constants";
import { boundPathname, reducePageLocation } from "../src/url";

describe("reducePageLocation", () => {
  it("uses browser-provided origin and pathname without decoding", () => {
    expect(reducePageLocation({
      protocol: "https:",
      origin: "https://www.example.com:8443",
      pathname: "/projects/my%20report"
    })).toEqual({
      reducedUrl: "https://www.example.com:8443/projects/my%20report",
      pathnameWasTruncated: false
    });
  });

  it("handles root and empty pathnames exactly as supplied", () => {
    expect(reducePageLocation({
      protocol: "https:",
      origin: "https://example.com",
      pathname: "/"
    })?.reducedUrl).toBe("https://example.com/");
    expect(reducePageLocation({
      protocol: "http:",
      origin: "http://localhost:5173",
      pathname: ""
    })?.reducedUrl).toBe("http://localhost:5173");
  });

  it("cannot include query strings, fragments, or credentials not present in its inputs", () => {
    expect(reducePageLocation({
      protocol: "https:",
      origin: "https://example.com",
      pathname: "/a"
    })?.reducedUrl).toBe("https://example.com/a");
  });

  it.each(["file:", "ftp:", "chrome-extension:", "about:"])(
    "rejects unsupported protocol %s",
    (protocol) => {
      expect(reducePageLocation({ protocol, origin: "null", pathname: "/private" })).toBeNull();
    }
  );

  it("rejects an opaque origin even if a supported protocol is claimed", () => {
    expect(reducePageLocation({ protocol: "https:", origin: "null", pathname: "/" })).toBeNull();
  });
});

describe("boundPathname", () => {
  it("does not truncate a pathname exactly at the limit", () => {
    const pathname = `/${"a".repeat(MAX_PATHNAME_LENGTH - 1)}`;
    expect(boundPathname(pathname)).toEqual({
      pathname,
      pathnameWasTruncated: false
    });
  });

  it("truncates ordinary text to the first 4,096 UTF-16 code units", () => {
    const pathname = `/${"a".repeat(MAX_PATHNAME_LENGTH + 20)}`;
    const result = boundPathname(pathname);
    expect(result.pathname).toHaveLength(MAX_PATHNAME_LENGTH);
    expect(result.pathnameWasTruncated).toBe(true);
  });

  it("retreats before a split surrogate pair", () => {
    const pathname = `${"a".repeat(MAX_PATHNAME_LENGTH - 1)}😀tail`;
    const result = boundPathname(pathname);
    expect(result.pathname).toBe("a".repeat(MAX_PATHNAME_LENGTH - 1));
    expect(result.pathname.endsWith("\ud83d")).toBe(false);
  });

  it("does not reinterpret an already-unpaired surrogate", () => {
    const pathname = `${"a".repeat(MAX_PATHNAME_LENGTH - 1)}\ud83dx-tail`;
    expect(boundPathname(pathname).pathname).toHaveLength(MAX_PATHNAME_LENGTH);
  });

  it("retreats before a percent triplet split after the percent sign", () => {
    const pathname = `${"a".repeat(MAX_PATHNAME_LENGTH - 1)}%20tail`;
    expect(boundPathname(pathname).pathname).toBe("a".repeat(MAX_PATHNAME_LENGTH - 1));
  });

  it("retreats before a percent triplet split after one hex digit", () => {
    const pathname = `${"a".repeat(MAX_PATHNAME_LENGTH - 2)}%20tail`;
    expect(boundPathname(pathname).pathname).toBe("a".repeat(MAX_PATHNAME_LENGTH - 2));
  });

  it("keeps a complete percent triplet at the boundary", () => {
    const pathname = `${"a".repeat(MAX_PATHNAME_LENGTH - 3)}%20tail`;
    expect(boundPathname(pathname).pathname).toBe(
      `${"a".repeat(MAX_PATHNAME_LENGTH - 3)}%20`
    );
  });

  it("does not retreat for a malformed percent sequence", () => {
    const pathname = `${"a".repeat(MAX_PATHNAME_LENGTH - 1)}%G0tail`;
    expect(boundPathname(pathname).pathname).toHaveLength(MAX_PATHNAME_LENGTH);
  });
});

