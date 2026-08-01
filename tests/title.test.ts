import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { INITIAL_RUNTIME_STATE } from "../src/title";
import {
  composeTitle,
  parseBrowserTitle,
  reconcileTitle,
  splitTerminalV1Marker,
  type TitleDocument
} from "../src/title";

const locationA = {
  protocol: "https:",
  origin: "https://example.com",
  pathname: "/a"
};
const fixtures = JSON.parse(readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "protocol.json"),
  "utf8"
)) as {
  validV1: Array<{ rawTitle: string; originalTitle: string; reducedUrl: string }>;
  invalidOrOrdinary: string[];
};

function titleDocument(initialTitle: string, hasHead = true): TitleDocument & { writes: number } {
  let title = initialTitle;
  let writes = 0;
  return {
    head: hasHead ? document.head : null,
    get title() {
      return title;
    },
    set title(value: string) {
      writes += 1;
      title = value;
    },
    get writes() {
      return writes;
    }
  };
}

describe("title marker protocol", () => {
  it("composes titles with exactly one owned separator", () => {
    expect(composeTitle("Page", "https://example.com/a")).toBe(
      "Page [[TIME_URL_V1:https://example.com/a]]"
    );
    expect(composeTitle("", "https://example.com/")).toBe(
      "[[TIME_URL_V1:https://example.com/]]"
    );
    expect(composeTitle("Page ", "https://example.com/")).toBe(
      "Page  [[TIME_URL_V1:https://example.com/]]"
    );
  });

  it("splits only a valid terminal V1 marker", () => {
    expect(splitTerminalV1Marker(
      "Page [[TIME_URL_V1:https://example.com/a]]"
    )).toEqual({ originalTitle: "Page", candidate: "https://example.com/a" });
    expect(splitTerminalV1Marker(
      "[[TIME_URL_V1:https://example.com/]]"
    )).toEqual({ originalTitle: "", candidate: "https://example.com/" });
  });

  it("removes only the marker-owned space", () => {
    expect(splitTerminalV1Marker(
      "Page  [[TIME_URL_V1:https://example.com/]]"
    ).originalTitle).toBe("Page ");
  });

  it.each([
    "Page [[TIME_URL_V1:https://example.com/a]] trailing",
    "Page [[TIME_URL_V2:https://example.com/a]]",
    "Page [[TIME_URL_V1:ftp://example.com/a]]",
    "Page [[TIME_URL_V1:https://user:secret@example.com/a]]",
    "Page [[TIME_URL_V1:https://example.com/a?secret=1]]",
    "Page [[TIME_URL_V1:https://example.com/a#secret]]",
    "Page [[TIME_URL_V1:https://example.com]]",
    "Page [[TIME_URL_V1:https://EXAMPLE.com/a]]",
    "Page [[TIME_URL_V1:https://example.com/a b]]",
    "Page [[TIME_URL_V1:not a url]]"
  ])("preserves invalid, unsupported, or non-terminal marker-like text: %s", (title) => {
    expect(splitTerminalV1Marker(title)).toEqual({ originalTitle: title, candidate: null });
  });

  it("removes only one terminal marker when older marker text is embedded", () => {
    const title = "Page [[TIME_URL_V1:https://old.example/a]] [[TIME_URL_V1:https://example.com/a]]";
    expect(splitTerminalV1Marker(title)).toEqual({
      originalTitle: "Page [[TIME_URL_V1:https://old.example/a]]",
      candidate: "https://example.com/a"
    });
  });

  it("exposes the protocol fixture shape without decoding", () => {
    expect(parseBrowserTitle("Report [[TIME_URL_V1:https://example.com/my%20report]]")).toEqual({
      markerVersion: 1,
      originalTitle: "Report",
      reducedUrl: "https://example.com/my%20report"
    });
    expect(parseBrowserTitle("Ordinary title")).toEqual({
      markerVersion: null,
      originalTitle: "Ordinary title",
      reducedUrl: null
    });
  });

  it("keeps the shared desktop protocol fixtures authoritative", () => {
    for (const fixture of fixtures.validV1) {
      expect(parseBrowserTitle(fixture.rawTitle)).toEqual({
        markerVersion: 1,
        originalTitle: fixture.originalTitle,
        reducedUrl: fixture.reducedUrl
      });
    }
    for (const rawTitle of fixtures.invalidOrOrdinary) {
      expect(parseBrowserTitle(rawTitle)).toEqual({
        markerVersion: null,
        originalTitle: rawTitle,
        reducedUrl: null
      });
    }
  });
});

describe("reconcileTitle", () => {
  it("writes one marker and converges without a second write", () => {
    const target = titleDocument("Page");
    const first = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    const second = reconcileTitle(target, locationA, first);

    expect(target.title).toBe("Page [[TIME_URL_V1:https://example.com/a]]");
    expect(target.writes).toBe(1);
    expect(second).toBe(first);
  });

  it("preserves a page-authored title change", () => {
    const target = titleDocument("First");
    const first = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    target.title = "Second";
    const second = reconcileTitle(target, locationA, first);

    expect(target.title).toBe("Second [[TIME_URL_V1:https://example.com/a]]");
    expect(second.lastCleanTitle).toBe("Second");
  });

  it("updates the marker after a pathname change without nesting", () => {
    const target = titleDocument("Page");
    const first = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    const second = reconcileTitle(target, { ...locationA, pathname: "/b" }, first);

    expect(target.title).toBe("Page [[TIME_URL_V1:https://example.com/b]]");
    expect(second.lastCleanTitle).toBe("Page");
  });

  it("restores a marker removed by the page", () => {
    const target = titleDocument("Page");
    const first = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    target.title = "Page";
    reconcileTitle(target, locationA, first);
    expect(target.title).toBe("Page [[TIME_URL_V1:https://example.com/a]]");
  });

  it("replaces a page-supplied valid terminal candidate with the current location", () => {
    const target = titleDocument("Page [[TIME_URL_V1:https://attacker.example/private]]");
    const next = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    expect(target.title).toBe("Page [[TIME_URL_V1:https://example.com/a]]");
    expect(next.lastReducedUrl).toBe("https://example.com/a");
  });

  it("does nothing before a head exists or on an unsupported page", () => {
    const noHead = titleDocument("Page", false);
    const unsupported = titleDocument("Page");
    const initial = { ...INITIAL_RUNTIME_STATE };
    expect(reconcileTitle(noHead, locationA, initial)).toBe(initial);
    expect(reconcileTitle(unsupported, {
      protocol: "file:", origin: "null", pathname: "/private"
    }, initial)).toBe(initial);
    expect(noHead.writes).toBe(0);
    expect(unsupported.writes).toBe(0);
  });

  it("keeps prior state if the browser rejects a title assignment", () => {
    const target: TitleDocument = {
      head: document.head,
      get title() { return "Page"; },
      set title(_value: string) { throw new Error("blocked"); }
    };
    const initial = { ...INITIAL_RUNTIME_STATE };
    expect(reconcileTitle(target, locationA, initial)).toBe(initial);
  });
});
