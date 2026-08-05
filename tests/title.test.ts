import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { MAX_MARKER_CANDIDATE_LENGTH } from "../src/constants";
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
  origin: "https://example.com"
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
      "Page [[https://example.com/a:TIME_URL_V1]]"
    );
    expect(composeTitle("", "https://example.com/")).toBe(
      "[[https://example.com/:TIME_URL_V1]]"
    );
    expect(composeTitle("Page ", "https://example.com/")).toBe(
      "Page  [[https://example.com/:TIME_URL_V1]]"
    );
  });

  it("splits only a valid terminal V1 marker", () => {
    expect(splitTerminalV1Marker(
      "Page [[https://example.com/a:TIME_URL_V1]]"
    )).toEqual({ originalTitle: "Page", candidate: "https://example.com/a" });
    expect(splitTerminalV1Marker(
      "[[https://example.com/:TIME_URL_V1]]"
    )).toEqual({ originalTitle: "", candidate: "https://example.com/" });
  });

  it("removes only the marker-owned space", () => {
    expect(splitTerminalV1Marker(
      "Page  [[https://example.com/:TIME_URL_V1]]"
    ).originalTitle).toBe("Page ");
  });

  it.each([
    "Page [[https://example.com/a:TIME_URL_V1]] trailing",
    "Page [[https://example.com/a:TIME_URL_V2]]",
    "Page [[ftp://example.com/a:TIME_URL_V1]]",
    "Page [[https://user:secret@example.com/a:TIME_URL_V1]]",
    "Page [[https://example.com/a?secret=1:TIME_URL_V1]]",
    "Page [[https://example.com/a#secret:TIME_URL_V1]]",
    "Page [[https://example.com:TIME_URL_V1]]",
    "Page [[https://EXAMPLE.com/a:TIME_URL_V1]]",
    "Page [[https://example.com/a b:TIME_URL_V1]]",
    "Page [[not a url:TIME_URL_V1]]"
  ])("preserves invalid, unsupported, or non-terminal marker-like text: %s", (title) => {
    expect(splitTerminalV1Marker(title)).toEqual({ originalTitle: title, candidate: null });
  });

  // The shared fixture proves both products agree on the *result*. These prove
  // the scan terminates at all: a right-to-left walk that fails to retire its
  // last opening spins forever instead of failing closed, which the fixture
  // assertions cannot distinguish from a hang. Spec 16.2 requires the parser
  // not to throw on hostile titles; looping is strictly worse than throwing.
  it.each([
    "[[not a url:TIME_URL_V1]]",
    "[[ftp://example.com/a:TIME_URL_V1]]",
    "[[[not a url:TIME_URL_V1]]",
    "[[[[:TIME_URL_V1]]",
    "[[:TIME_URL_V1]]",
    "[:TIME_URL_V1]]",
    ":TIME_URL_V1]]",
    "[[https://example.com/a?secret=1:TIME_URL_V1]]"
  ])("terminates and fails closed on a bracket-leading invalid marker: %s", (title) => {
    expect(splitTerminalV1Marker(title)).toEqual({ originalTitle: title, candidate: null });
  }, 1_000);

  it("abandons the scan once a widening candidate exceeds the ceiling", () => {
    const oversized = `[[https://example.com/${"a".repeat(MAX_MARKER_CANDIDATE_LENGTH)}:TIME_URL_V1]]`;
    expect(splitTerminalV1Marker(oversized)).toEqual({
      originalTitle: oversized,
      candidate: null
    });
  }, 1_000);

  it("scans a title packed with openings without quadratic URL parsing", () => {
    const packed = `x${"[[".repeat(2_000)}:TIME_URL_V1]]`;
    expect(splitTerminalV1Marker(packed)).toEqual({ originalTitle: packed, candidate: null });
  }, 1_000);

  it("removes only one terminal marker when older marker text is embedded", () => {
    const title = "Page [[https://old.example/a:TIME_URL_V1]] [[https://example.com/a:TIME_URL_V1]]";
    expect(splitTerminalV1Marker(title)).toEqual({
      originalTitle: "Page [[https://old.example/a:TIME_URL_V1]]",
      candidate: "https://example.com/a"
    });
  });

  it("exposes the protocol fixture shape without decoding", () => {
    expect(parseBrowserTitle("Report [[https://example.com/my%20report:TIME_URL_V1]]")).toEqual({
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

    expect(target.title).toBe("Page [[https://example.com/:TIME_URL_V1]]");
    expect(target.writes).toBe(1);
    expect(second).toBe(first);
  });

  it("preserves a page-authored title change", () => {
    const target = titleDocument("First");
    const first = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    target.title = "Second";
    const second = reconcileTitle(target, locationA, first);

    expect(target.title).toBe("Second [[https://example.com/:TIME_URL_V1]]");
    expect(second.lastCleanTitle).toBe("Second");
  });

  it("updates the marker after a site change without nesting", () => {
    const target = titleDocument("Page");
    const first = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    const second = reconcileTitle(
      target,
      { ...locationA, origin: "https://other.example" },
      first
    );

    expect(target.title).toBe("Page [[https://other.example/:TIME_URL_V1]]");
    expect(second.lastCleanTitle).toBe("Page");
  });

  it("strips a path marker left by an earlier extension version", () => {
    const target = titleDocument("Page [[https://example.com/private/path:TIME_URL_V1]]");
    const next = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });

    expect(target.title).toBe("Page [[https://example.com/:TIME_URL_V1]]");
    expect(next.lastCleanTitle).toBe("Page");
  });

  it("restores a marker removed by the page", () => {
    const target = titleDocument("Page");
    const first = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    target.title = "Page";
    reconcileTitle(target, locationA, first);
    expect(target.title).toBe("Page [[https://example.com/:TIME_URL_V1]]");
  });

  it("replaces a page-supplied valid terminal candidate with the current location", () => {
    const target = titleDocument("Page [[https://attacker.example/private:TIME_URL_V1]]");
    const next = reconcileTitle(target, locationA, { ...INITIAL_RUNTIME_STATE });
    expect(target.title).toBe("Page [[https://example.com/:TIME_URL_V1]]");
    expect(next.lastReducedUrl).toBe("https://example.com/");
  });

  it("does nothing before a head exists or on an unsupported page", () => {
    const noHead = titleDocument("Page", false);
    const unsupported = titleDocument("Page");
    const initial = { ...INITIAL_RUNTIME_STATE };
    expect(reconcileTitle(noHead, locationA, initial)).toBe(initial);
    expect(reconcileTitle(unsupported, {
      protocol: "file:", origin: "null"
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
