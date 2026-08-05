import { describe, expect, it } from "vitest";

import { reducePageLocation } from "../src/url";

describe("reducePageLocation", () => {
  it("reports the origin with a root pathname and no page path", () => {
    expect(reducePageLocation({
      protocol: "https:",
      origin: "https://www.example.com:8443"
    })).toBe("https://www.example.com:8443/");
  });

  it("produces the same marker for every page on one site", () => {
    const location = { protocol: "https:", origin: "https://example.com" };
    expect(reducePageLocation(location)).toBe("https://example.com/");
    expect(reducePageLocation({ ...location })).toBe("https://example.com/");
  });

  it("stays a well-formed V1 candidate the desktop parser accepts", () => {
    const reduced = reducePageLocation({
      protocol: "http:",
      origin: "http://localhost:5173"
    });
    const parsed = new URL(reduced as string);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(reduced);
    expect(parsed.search).toBe("");
    expect(parsed.hash).toBe("");
  });

  it.each(["file:", "ftp:", "chrome-extension:", "about:"])(
    "rejects unsupported protocol %s",
    (protocol) => {
      expect(reducePageLocation({ protocol, origin: "null" })).toBeNull();
    }
  );

  it("rejects an opaque origin even if a supported protocol is claimed", () => {
    expect(reducePageLocation({ protocol: "https:", origin: "null" })).toBeNull();
  });
});
