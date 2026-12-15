import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { compareProtocolFixture } from "./protocol-parity.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseMode = process.argv.includes("--release");
const releaseStore = process.argv
  .find((argument) => argument.startsWith("--store="))
  ?.slice("--store=".length) ?? "all";
const releasePhase = process.argv
  .find((argument) => argument.startsWith("--phase="))
  ?.slice("--phase=".length) ?? "published";
const validReleaseStores = new Set(["all", "chrome", "edge", "firefox"]);
const validReleasePhases = new Set(["submission", "published"]);
const expectedFiles = [
  "content.js",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png",
  "manifest.json",
  "popup.css",
  "popup.html",
  "popup.js"
].sort();
const expectedMatches = ["http://*/*", "https://*/*"];
const expectedAction = {
  default_popup: "popup.html",
  default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" }
};
const forbiddenManifestKeys = [
  "background",
  "commands",
  "devtools_page",
  "host_permissions",
  "omnibox",
  "optional_permissions",
  "options_page",
  "options_ui",
  "permissions"
];
const forbiddenRuntimePatterns = [
  [/(?:^|\W)fetch\s*\(/, "fetch"],
  [/XMLHttpRequest/, "XMLHttpRequest"],
  [/(?:^|\W)WebSocket\s*\(/, "WebSocket"],
  [/(?:^|\W)EventSource\s*\(/, "EventSource"],
  [/sendBeacon/, "sendBeacon"],
  [/(?:local|session)Storage/, "web storage"],
  [/(?:^|\W)indexedDB(?:\W|$)/, "IndexedDB"],
  [/(?:^|\W)caches\s*\./, "Cache API"],
  [/(?:^|\W)document\s*\.\s*cookie/, "cookies"],
  [/['"`](?:https?:)?\/\//, "remote URL literal"]
];

// The only extension APIs each script may touch. Any other mention of the
// `chrome` or `browser` namespace, including an alias that would hide a later
// call, fails the build. Neither list needs a manifest permission.
const allowedExtensionApis = {
  "content.js": ["chrome.runtime.onMessage", "chrome.runtime.id"],
  "popup.js": ["chrome.tabs.query", "chrome.tabs.sendMessage", "chrome.runtime.lastError"]
};

function verifyExtensionApiUse(browser, name, script) {
  const allowed = new Set(allowedExtensionApis[name]);
  // esbuild keeps the source's line comments, which may say "browser" in prose.
  const code = script.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const match of code.matchAll(/\b(?:chrome|browser)\b(?:\s*\.\s*[A-Za-z_$][\w$]*){0,2}/g)) {
    const reference = match[0].replace(/\s+/g, "");
    if (!allowed.has(reference)) {
      throw new Error(`${browser}: ${name} references a disallowed extension API: ${reference}`);
    }
  }
}

// The popup document may load only its own packaged script and stylesheet.
function verifyPopupDocument(browser, html, css) {
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag);
  if (scripts.length !== 1 || !/^<script src="popup\.js"( defer)?>$/.test(scripts[0])) {
    throw new Error(`${browser}: popup.html must load popup.js and nothing else`);
  }
  if (/<script\b[^>]*>[^<]/i.test(html) || /\son[a-z]+\s*=/i.test(html)) {
    throw new Error(`${browser}: popup.html must not contain inline script`);
  }
  const references = [...html.matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/gi)].map(([, value]) => value);
  if (JSON.stringify(references.sort()) !== JSON.stringify(["popup.css", "popup.js"])) {
    throw new Error(`${browser}: popup.html references unexpected resources: ${references.join(", ")}`);
  }
  if (/@import|url\s*\(/i.test(css)) {
    throw new Error(`${browser}: popup.css must not load other resources`);
  }
}

async function walk(relativeDirectory) {
  const absoluteDirectory = path.join(root, relativeDirectory);
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = path.posix.join(relativeDirectory.replaceAll("\\", "/"), entry.name);
    if (entry.isDirectory()) files.push(...await walk(relative));
    else files.push(relative.replace(/^dist\/(?:chromium|firefox)\//, ""));
  }
  return files;
}

function verifyManifest(browser, manifest) {
  if (manifest.manifest_version !== 3) throw new Error(`${browser}: manifest_version must be 3`);
  if (manifest.incognito !== "not_allowed") throw new Error(`${browser}: private browsing must be disabled`);
  if (JSON.stringify(manifest.action) !== JSON.stringify(expectedAction)) {
    throw new Error(`${browser}: action must be exactly the packaged popup and icons`);
  }
  for (const key of forbiddenManifestKeys) {
    if (Object.hasOwn(manifest, key)) throw new Error(`${browser}: forbidden manifest key ${key}`);
  }
  if (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length !== 1) {
    throw new Error(`${browser}: expected exactly one static content script`);
  }
  const contentScript = manifest.content_scripts[0];
  if (JSON.stringify(contentScript.matches) !== JSON.stringify(expectedMatches)) {
    throw new Error(`${browser}: content-script matches exceed HTTP/HTTPS scope`);
  }
  if (contentScript.all_frames !== false || contentScript.run_at !== "document_start") {
    throw new Error(`${browser}: content script must be top-level and run at document_start`);
  }
  if (JSON.stringify(contentScript.js) !== JSON.stringify(["content.js"])) {
    throw new Error(`${browser}: unexpected functional entry point`);
  }

  if (browser === "firefox") {
    const gecko = manifest.browser_specific_settings?.gecko;
    if (!gecko?.id) throw new Error("firefox: extension ID is required");
    if (gecko.strict_min_version !== "140.0") {
      throw new Error("firefox: strict_min_version must preserve Firefox 140 ESR support");
    }
    if (manifest.browser_specific_settings?.gecko_android?.strict_min_version !== "142.0") {
      throw new Error("firefox: gecko_android floor must match data-consent support in Firefox 142");
    }
    const expectedData = ["browsingActivity", "websiteContent"];
    if (JSON.stringify(gecko.data_collection_permissions?.required) !== JSON.stringify(expectedData)) {
      throw new Error(
      "firefox: data collection declaration must disclose browsingActivity and websiteContent"
      );
    }
  } else if (manifest.browser_specific_settings !== undefined) {
    throw new Error("chromium: browser-specific Firefox metadata is not allowed");
  }
}

const packagedTextFiles = ["content.js", "popup.js", "popup.html", "popup.css"];
const packages = {};
const manifests = {};
for (const browser of ["chromium", "firefox"]) {
  const packageRoot = path.join(root, "dist", browser);
  const actualFiles = (await walk(path.join("dist", browser))).sort();
  if (JSON.stringify(actualFiles) !== JSON.stringify(expectedFiles)) {
    throw new Error(`${browser}: unexpected package contents\n${actualFiles.join("\n")}`);
  }

  const manifest = JSON.parse(await readFile(path.join(packageRoot, "manifest.json"), "utf8"));
  verifyManifest(browser, manifest);
  manifests[browser] = manifest;
  packages[browser] = {};
  for (const name of packagedTextFiles) {
    packages[browser][name] = await readFile(path.join(packageRoot, name), "utf8");
  }

  for (const name of ["content.js", "popup.js", "popup.html", "popup.css"]) {
    for (const [pattern, label] of forbiddenRuntimePatterns) {
      if (pattern.test(packages[browser][name])) {
        throw new Error(`${browser}: ${name} references forbidden capability: ${label}`);
      }
    }
  }
  for (const name of ["content.js", "popup.js"]) {
    verifyExtensionApiUse(browser, name, packages[browser][name]);
  }
  verifyPopupDocument(browser, packages[browser]["popup.html"], packages[browser]["popup.css"]);
}

for (const name of packagedTextFiles) {
  if (packages.chromium[name] !== packages.firefox[name]) {
    throw new Error(`Chromium and Firefox functional code diverged in ${name}`);
  }
}

const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
if (packageJson.dependencies && Object.keys(packageJson.dependencies).length > 0) {
  throw new Error("Runtime dependencies are not allowed");
}

if (releaseMode) {
  if (!validReleaseStores.has(releaseStore)) {
    throw new Error(`Unknown release store: ${releaseStore}`);
  }
  if (!validReleasePhases.has(releasePhase)) {
    throw new Error(`Unknown release phase: ${releasePhase}`);
  }

  const metadata = JSON.parse(await readFile(path.join(root, "release", "metadata.json"), "utf8"));
  const requiredKeys = new Set(["publisher"]);
  if (releaseStore === "all" || releaseStore === "firefox") {
    requiredKeys.add("firefoxExtensionId");
  }
  if (releasePhase === "published") {
    if (releaseStore === "all" || releaseStore === "chrome") requiredKeys.add("chromeWebStoreUrl");
    if (releaseStore === "all" || releaseStore === "edge") requiredKeys.add("edgeAddonsUrl");
    if (releaseStore === "all" || releaseStore === "firefox") requiredKeys.add("firefoxAddonsUrl");
  }
  const unresolved = [...requiredKeys].filter((key) => {
    const value = metadata[key];
    return value === null
      || value === undefined
      || typeof value !== "string"
      || value.trim().length === 0
      || value.includes("__")
      || value.endsWith(".invalid");
  });
  if (unresolved.length > 0) {
    throw new Error(`Release metadata is unresolved: ${unresolved.join(", ")}`);
  }

  for (const key of ["chromeWebStoreUrl", "edgeAddonsUrl", "firefoxAddonsUrl"]) {
    if (!requiredKeys.has(key)) continue;
    let url;
    try {
      url = new URL(metadata[key]);
    } catch {
      throw new Error(`Release metadata ${key} must be a valid HTTPS URL`);
    }
    if (url.protocol !== "https:") {
      throw new Error(`Release metadata ${key} must be a valid HTTPS URL`);
    }
  }

  if (requiredKeys.has("firefoxExtensionId")) {
    if (!/^\{[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\}$/i
      .test(metadata.firefoxExtensionId)) {
      throw new Error("Release metadata firefoxExtensionId must be a UUID in braces");
    }
    if (metadata.firefoxExtensionId !== manifests.firefox.browser_specific_settings.gecko.id) {
      throw new Error("Firefox extension ID differs between release metadata and the built manifest");
    }
  }

  // A release ships a grammar the desktop parser must already accept, so the
  // comparison the ordinary test run may skip is mandatory here.
  const parity = await compareProtocolFixture();
  if (parity.status === "absent") {
    throw new Error(
      "Protocol parity is unverified: no Time desktop checkout was found at "
      + `${JSON.stringify(parity.searched)}. Set TIME_DESKTOP_REPO to the Time repository.`
    );
  }
  if (parity.status === "drifted") {
    throw new Error(
      `The shared protocol fixture differs from ${parity.fixture}. `
      + "Releasing would ship a marker grammar Time does not parse."
    );
  }
  console.log(`Protocol fixture matches ${parity.repository}.`);
}

const releaseLabel = releaseMode ? ` for ${releaseStore} ${releasePhase}` : "";
console.log(`Verified both packages${releaseLabel}.`);
