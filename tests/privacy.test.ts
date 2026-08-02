import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function sourceText(): Promise<string> {
  const sourceDirectory = path.join(root, "src");
  const names = (await readdir(sourceDirectory)).filter((name) => name.endsWith(".ts"));
  return (await Promise.all(names.map((name) => readFile(path.join(sourceDirectory, name), "utf8"))))
    .join("\n");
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
      expect(manifest.action).toBeUndefined();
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
      "chrome.tabs",
      "browser.tabs",
      "nativeMessaging",
      "telemetry",
      "analytics"
    ]) {
      expect(source).not.toContain(forbidden);
    }
  });

  it("contains no main-world history patch", async () => {
    const source = await sourceText();
    expect(source).not.toContain("history.pushState =");
    expect(source).not.toContain("history.replaceState =");
  });
});
