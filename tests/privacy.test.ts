import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function sourceFiles(): Promise<Map<string, string>> {
  const sourceDirectory = path.join(root, "src");
  const names = (await readdir(sourceDirectory)).filter((name) => /\.(?:ts|html|css)$/.test(name));
  return new Map(await Promise.all(names.map(async (name) =>
    [name, await readFile(path.join(sourceDirectory, name), "utf8")] as const
  )));
}

async function sourceText(): Promise<string> {
  return [...(await sourceFiles()).values()].join("\n");
}

describe("privacy surface", () => {
  it("keeps both manifests permissionless and HTTP/HTTPS-only", async () => {
    for (const browser of ["chromium", "firefox"]) {
      const manifest = JSON.parse(
        await readFile(path.join(root, "manifests", `${browser}.json`), "utf8")
      );
      expect(manifest.permissions).toBeUndefined();
      expect(manifest.host_permissions).toBeUndefined();
      expect(manifest.background).toBeUndefined();
      // The action exists so browsers list the extension as active; it opens
      // the packaged popup and nothing else.
      expect(manifest.action).toEqual({
        default_popup: "popup.html",
        default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" }
      });
      expect(manifest.optional_permissions).toBeUndefined();
      expect(manifest.optional_host_permissions).toBeUndefined();
      expect(manifest.incognito).toBe("not_allowed");
      expect(manifest.content_scripts).toHaveLength(1);
      expect(manifest.content_scripts[0]).toMatchObject({
        matches: ["http://*/*", "https://*/*"],
        all_frames: false,
        run_at: "document_start"
      });
    }
  });

  it("accurately declares Firefox's local handoff and ESR floor", async () => {
    const manifest = JSON.parse(
      await readFile(path.join(root, "manifests", "firefox.json"), "utf8")
    );
    const metadata = JSON.parse(
      await readFile(path.join(root, "release", "metadata.json"), "utf8")
    );
    const gecko = manifest.browser_specific_settings.gecko;

    expect(gecko.id).toMatch(/^\{[0-9a-f-]{36}\}$/i);
    expect(metadata.firefoxExtensionId).toBe(gecko.id);
    expect(gecko.strict_min_version).toBe("140.0");
    expect(manifest.browser_specific_settings.gecko_android.strict_min_version).toBe("142.0");
    expect(gecko.data_collection_permissions.required).toEqual([
      "browsingActivity",
      "websiteContent"
    ]);
  });

  it("declares no runtime npm dependencies", async () => {
    const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
    expect(packageJson.dependencies).toBeUndefined();
  });

  it("contains no storage, network, telemetry, or privileged extension API use", async () => {
    const source = await sourceText();
    for (const forbidden of [
      "fetch(",
      "XMLHttpRequest",
      "WebSocket(",
      "EventSource(",
      "sendBeacon",
      "localStorage",
      "sessionStorage",
      "indexedDB",
      "document.cookie",
      "browser.tabs",
      "browser.runtime",
      "chrome.storage",
      "chrome.history",
      "chrome.scripting",
      "chrome.webRequest",
      "chrome.webNavigation",
      "chrome.cookies",
      "chrome.runtime.sendMessage",
      "chrome.runtime.connect",
      "onMessageExternal",
      "nativeMessaging",
      "telemetry",
      "analytics"
    ]) {
      expect(source).not.toContain(forbidden);
    }
  });

  it("confines extension API calls to the popup's tab lookup and the status reply", async () => {
    const references = new Map<string, Set<string>>();
    for (const [name, text] of await sourceFiles()) {
      if (name.endsWith(".d.ts")) continue;
      const code = text.replace(/^\s*\/\/.*$/gm, "");
      for (const [reference] of code.matchAll(/\bchrome(?:\.[A-Za-z]+){1,2}/g)) {
        references.set(name, (references.get(name) ?? new Set()).add(reference));
      }
    }
    expect(Object.fromEntries([...references].map(([name, set]) => [name, [...set].sort()])))
      .toEqual({
        "content.ts": ["chrome.runtime.id", "chrome.runtime.onMessage"],
        "popup-main.ts": ["chrome.runtime.lastError", "chrome.tabs.query", "chrome.tabs.sendMessage"]
      });
  });

  it("asks the tab for its status without reading the tab's address", async () => {
    const popup = (await sourceFiles()).get("popup-main.ts") ?? "";
    // Without the "tabs" permission the browser withholds these fields anyway;
    // the popup must not depend on them, or it would come to need one.
    for (const field of [".url", ".pendingUrl", ".title", ".favIconUrl"]) {
      expect(popup).not.toContain(field);
    }
  });

  it("contains no main-world history patch", async () => {
    const source = await sourceText();
    expect(source).not.toContain("history.pushState =");
    expect(source).not.toContain("history.replaceState =");
  });

  it("never reads the page path", async () => {
    const source = await sourceText();
    // The marker reports the site only. `location.pathname` is absent from the
    // PageLocation type, so reading a path cannot compile -- this asserts the
    // same guarantee against the text, where a widened type would show up.
    expect(source).not.toContain("location.pathname");
    expect(source).not.toContain("\"pathname\"");
    expect(source).not.toContain("boundPathname");
  });

  it("marks every page of one site with the same site-only value", async () => {
    const { reducePageLocation } = await import("../src/url");
    const marker = reducePageLocation({
      protocol: "https:",
      origin: "https://example.com"
    });
    expect(marker).toBe("https://example.com/");
    const parsed = new URL(marker as string);
    expect(parsed.pathname).toBe("/");
    expect(parsed.search).toBe("");
    expect(parsed.hash).toBe("");
  });
});
