# Time Browser Extension: Architecture, Privacy, and Permission Specification

**Status:** Proposed v1 implementation specification  
**Audience:** Coding agents and maintainers of the Time desktop app and browser extension  
**Primary platforms:** Windows; Chrome, Edge, Brave, Opera, and Firefox  
**Normative language:** **MUST**, **MUST NOT**, **SHOULD**, and **MAY** indicate requirement strength.

## 1. Summary

Time should own a small, first-party browser extension that identifies the current website through the top-level browser title. The existing Windows foreground-window capture can read that title; no direct browser-to-desktop communication channel is required.

The extension MUST expose only:

```text
location.origin + "/"
```

It MUST NOT expose paths, query parameters, fragments, credentials, page contents, or browser history. It MUST NOT store data, make network requests, use native messaging, run a background worker, collect telemetry, or operate in incognito/private browsing.

The transport is a deterministic, versioned suffix:

```text
<original page title> [[<origin>/:TIME_URL_V1]]
```

Example:

```text
GitHub - Pull Request #42 [[https://github.com/:TIME_URL_V1]]
```

The Time desktop app MUST remove the marker before treating the remaining text as the page title. Time's schema and classification model are domain-only, and the marker is scoped to match: the desktop integration derives the normalized host for existing Website rules and discards the raw origin after parsing. The extension emits no path, so no path can be retained by either side. Path-aware rules, analytics, or history are out of scope and would require a new marker version, a separate schema, and a separate privacy specification.

## 2. Goals

The v1 extension MUST:

1. Let Time distinguish websites and paths in supported Windows browsers.
2. Use one shared functional implementation across Chromium and Firefox.
3. Preserve the page's ordinary title while appending a Time-owned, versioned marker.
4. Update the marker after full navigation and single-page-app (SPA) navigation.
5. Exclude query strings and fragments by construction.
6. Operate automatically on ordinary HTTP and HTTPS pages in normal browsing windows.
7. Minimize permissions and keep its behavior inspectable.
8. Preserve Time's existing local-first architecture and desktop privacy controls.
9. Fail safely: if the marker is absent, malformed, unsupported, or stale, Time falls back to ordinary browser-application tracking.

## 3. Non-goals

The v1 extension MUST NOT:

- communicate directly with the Time desktop app;
- use native messaging, localhost HTTP, WebSockets, custom protocols, or any network transport;
- persist, upload, synchronize, sell, or share browsing activity with the developer or third parties;
- become a browser-history database;
- inspect page text, form fields, passwords, cookies, storage, requests, responses, downloads, or clipboard data;
- expose query parameters or URL fragments;
- run on local files, browser-internal pages, extension pages, or private-browsing pages;
- classify activity itself;
- provide settings, an options page, a popup, an account system, analytics, advertising, telemetry, or remote configuration;
- patch `history.pushState` or `history.replaceState` in the page's main JavaScript world;
- request `webNavigation`, `tabs`, `history`, `storage`, or another named extension API permission;
- attempt to bypass browser restrictions on protected pages.

Historical storage of raw page paths is outside this extension's scope and requires a separate, explicit Time product/privacy decision.

## 4. System architecture

```text
Top-level browser page
    |
    | read location.origin, document.title
    v
Time content script (isolated world)
    |
    | append a versioned marker to document.title
    v
Browser/window title exposed to Windows
    |
    | existing foreground-window capture
    v
Time desktop parser
    |-- clean original page title
    |-- reduced browser URL
    v
Time privacy settings and classification rules
    |-- optionally store clean title under existing title policy
    |-- derive normalized host and match existing Website rules
    `-- discard the raw origin in desktop v1
```

### 4.1 Components

**Content script**

- Runs only in the top-level frame of matching HTTP/HTTPS documents.
- Reads `location.origin` and `document.title`. Never reads `location.pathname`.
- Maintains one valid Time marker at the end of the title.
- Detects relevant URL and title changes.
- Holds only ephemeral in-memory state for the current document.

**Time desktop parser**

- Recognizes only a valid, terminal, supported Time marker.
- Separates the marker from the original page title.
- Validates the embedded reduced URL before using it.
- Derives the normalized domain for Time's existing Website rules.
- Discards the raw origin after domain extraction in desktop v1.
- Applies Time's title-storage and website-classification policies independently.

There is no extension background service worker, persistent extension process, direct application bridge, or shared persistent store.

## 5. Data model

### 5.1 Extension inputs

For the top-level document only:

```ts
type PageSnapshot = {
  origin: string;       // location.origin
  pageTitle: string;    // document.title with a terminal Time marker removed
};
```

`location.pathname` is deliberately absent. The type the implementation passes to its reduction function MUST NOT carry a pathname, so that reading one fails to compile rather than relying on review to catch it.

### 5.2 Derived reduced URL

```ts
type ReducedUrl = string; // `${location.origin}/`
```

The extension MUST derive this value from browser-provided `location` properties, not by manually splitting `location.href`. The trailing slash keeps the value a well-formed `origin + pathname` candidate at the root, so a site-only marker needs no change to the wire format or to the desktop parser.

### 5.3 Ephemeral state

The content script MAY keep only document-lifetime state such as:

```ts
type RuntimeState = {
  lastReducedUrl: string | null;
  lastWrittenTitle: string | null;
  lastCleanTitle: string;
  pollTimer: number | null;
};
```

This state MUST NOT be persisted or exposed beyond the content script.

### 5.4 Desktop parse result

```ts
type ParsedBrowserTitle =
  | {
      markerVersion: 1;
      originalTitle: string;
      reducedUrl: string;
    }
  | {
      markerVersion: null;
      originalTitle: string;
      reducedUrl: null;
    };
```

## 6. URL normalization and reduction rules

Given:

```text
https://www.example.com:8443/projects/my%20report?filter=open#comments
```

the extension MUST expose:

```text
https://www.example.com:8443/
```

| URL component | Include? | Rule |
|---|---:|---|
| Scheme | Yes | Only `http:` or `https:` pages are eligible. Preserve browser canonicalization. |
| Hostname | Yes | Use the value represented by `location.origin`; do not apply custom case or IDN logic. |
| Port | When represented by origin | Non-default ports remain; default ports follow browser canonicalization. |
| Pathname | No | Never read. The marker carries a literal `/` in its place. |
| Query string | No | Never read into the reduced URL or marker. |
| Fragment/hash | No | Never read into the reduced URL or marker. |
| Username/password | No | `location.origin` excludes credentials. Do not parse `location.href`. |
| Page contents | No | Never inspect for URL construction. |

Additional rules:

1. The extension MUST NOT read `location.pathname`, and MUST NOT reconstruct a path from `location.href` or from page contents.
2. The reduced URL MUST end in exactly one `/` immediately after the origin, so that it round-trips as `origin + pathname` for a root path.
3. Every page of one site MUST produce an identical reduced URL. In-page, query-only, and hash-only navigation therefore cannot change it. A legitimate page-title change during such navigation may still cause the marker to be re-applied to the new clean title.
4. Because the reduced URL is bounded by the origin, it needs no length limit, truncation, surrogate-pair handling, or percent-triplet handling. An implementation MUST NOT reintroduce a pathname bound as a way to reintroduce paths.

### 6.1 Privacy rationale

Paths, query strings, and fragments are the URL components that carry reset tokens, document names, patient identifiers, account identifiers, and other private data. The extension reads none of them. The origin is the least the marker can disclose while still letting the desktop app tell one website from another, and it is the whole of what the marker discloses.

This matters more than for an ordinary in-browser reader: the marker is deliberately placed in the window title, which leaves the browser's protection and is readable by any software that can read window titles (§8.3). Limiting the marker to the origin is what makes that boundary crossing defensible.

The desktop app MUST still treat the reduced URL as privacy-sensitive input, derive the normalized domain, and discard the raw origin immediately.

## 7. Title marker protocol

### 7.1 Version 1 wire format

```text
 [[<reduced-url>:TIME_URL_V1]]
```

The leading space is part of the suffix separator. The full browser title is:

```text
<clean-title><space>[[<reduced-url>:TIME_URL_V1]]
```

If the clean title is empty, the extension SHOULD omit the separator space:

```text
[[<reduced-url>:TIME_URL_V1]]
```

The marker MUST be a terminal suffix. Versioning is mandatory so future formats can coexist with deterministic parser behavior.

The version token trails the reduced URL rather than leading it. A browser tab strip truncates the title from the right, so a leading token would spend the first visible characters naming the marker instead of showing the site. Placing it last means the opening delimiter costs two characters instead of fourteen.

That choice makes the opening delimiter `[[` non-distinctive: a page-authored title may contain it, including a title crafted to imitate a marker. Parsers MUST therefore resolve the marker start by candidate validation rather than by the first match, as specified in §16.2.

Candidate validation MUST accept any `origin + pathname` candidate, not only the root-path form this version writes. A page that authors a convincing terminal marker is then recognized and replaced rather than left standing in the title ahead of the real one.

### 7.2 Extension write behavior

The implementation MUST be idempotent:

1. Read `document.title`.
2. If it exactly equals `lastWrittenTitle`, do nothing unless the reduced URL changed.
3. Otherwise, remove a syntactically valid terminal `TIME_URL_V1` suffix produced by this extension before treating the remainder as the clean title.
4. Remove only the delimiter space owned by the suffix; preserve all other title whitespace and content.
5. Construct exactly one new terminal marker from the current reduced URL.
6. Write only if the resulting full title differs from `document.title`.
7. Update ephemeral state after a successful write.

The extension MUST NOT repeatedly append markers to its own output. Its `MutationObserver` callback MUST tolerate mutations caused by its own `document.title` assignment.

If a page rewrites its title, the next title signal MUST preserve the page's new clean title and append one current marker. If the page removes the marker without otherwise changing the title, the content script SHOULD restore it on the next observer, focus, visibility, navigation, or polling signal.

### 7.3 Reserved marker handling

Only the terminal suffix is transport data. Marker-like text in the middle of a legitimate page title MUST remain part of the page title. The desktop parser MUST NOT scan for and remove arbitrary non-terminal occurrences.

The URL comes from browser-canonical `origin`. The extension MUST NOT accept marker content from page script, DOM attributes, or messages.

## 8. Privacy model

### 8.1 Actual behavior

The extension reads only:

- the current top-level page origin;
- the current page title.

The extension writes only:

- the current top-level page title.

The extension does not read:

- the page path, query string, or fragment;
- page text or rendered content;
- form inputs or passwords;
- cookies;
- browser history;
- local storage, session storage, or IndexedDB;
- network traffic;
- downloads;
- clipboard contents;
- iframe URLs or contents.

The extension does not:

- send network requests;
- contact Time directly;
- persist browsing data or send it over a network;
- upload browsing data to the developer or sell or share it with third parties;
- use analytics, advertising, telemetry, crash-report uploads, or remote code;
- operate in private browsing.

### 8.2 Permission capability versus implementation behavior

Automatic operation on all ordinary websites requires broad site access. Browser installation UI may describe this as permission to **read and change data on the websites the user visits**. That warning describes what a content script with this site access could technically do, not what this implementation does.

The implementation and public disclosure MUST state this distinction plainly. The extension's narrow source SHOULD be public and auditable. Store submissions MUST contain all executable logic; no remote executable code is permitted.

### 8.3 OS-visible title boundary

The reduced URL is intentionally placed in a window title visible to the operating system and to software that can inspect window titles. The privacy claim MUST NOT imply that the origin remains confined inside the browser. Limiting the marker to the origin (§6.1) is what keeps that exposure proportionate.

Time is the next privacy boundary. It MUST extract the marker before applying its existing window-title storage setting, and MUST keep title storage independent from URL-based classification.

## 9. Exact permission model

### 9.1 Named API permissions

The manifest MUST omit the `permissions` key or use an empty list. It MUST NOT request:

```text
storage
tabs
activeTab
history
webNavigation
webRequest
cookies
scripting
nativeMessaging
downloads
clipboardRead
clipboardWrite
notifications
```

No other named permission may be added without a new architecture and privacy review.

### 9.2 Site access

The statically declared content script requires these match patterns:

```json
[
  "http://*/*",
  "https://*/*"
]
```

This broad site access is required for automatic tracking. `activeTab` is not an acceptable substitute because it would require the user to activate the extension on individual pages and would make automatic tracking unreliable.

For Chromium, do not duplicate these patterns in a separate `host_permissions` block merely for the static content script. If a target browser or store later requires different manifest packaging, preserve the same effective scope and document the packaging-only difference.

### 9.3 Explicitly rejected `webNavigation` permission

The extension MUST NOT request `webNavigation`, even though `onHistoryStateUpdated` can detect SPA navigation. The resulting browsing-history warning is a poor fit for Time's privacy model, and visible-page comparison provides the required v1 reliability without a background worker.

## 10. Chromium manifest guidance

The Chromium build targets Manifest V3 and SHOULD be structurally equivalent to:

```json
{
  "manifest_version": 3,
  "name": "Time Web Extension",
  "version": "1.0.0",
  "description": "Adds the current site’s address to the browser title for the Time desktop app to read. Nothing leaves your device.",
  "incognito": "not_allowed",
  "content_scripts": [
    {
      "matches": [
        "http://*/*",
        "https://*/*"
      ],
      "js": [
        "content.js"
      ],
      "run_at": "document_start",
      "all_frames": false
    }
  ],
  "icons": {
    "16": "icons/icon-16.png",
    "32": "icons/icon-32.png",
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  }
}
```

Requirements:

- No background/service-worker entry.
- No action, popup, options page, commands, omnibox integration, or devtools page in v1.
- No `permissions`, `optional_permissions`, or extra `host_permissions` entries.
- No remotely loaded scripts, WebAssembly, configuration, fonts, images, or other runtime dependencies.
- Content script runs in the default isolated world; do not request main-world execution.
- `run_at: "document_start"` allows early setup. The implementation must tolerate a missing `<head>` or `<title>` and attach/retry observation safely as the document is created.

## 11. Firefox differences

Firefox uses the same functional content-script implementation and the same behavioral requirements. Maintain a separate Firefox manifest only for packaging metadata or manifest compatibility.

The Firefox manifest MUST:

- declare equivalent `http://*/*` and `https://*/*` content-script matches;
- use `all_frames: false` and `run_at: "document_start"`;
- declare `incognito: "not_allowed"`;
- contain no background script and no named API permissions;
- add the required Firefox extension identifier under `browser_specific_settings.gecko` for signing and updates;
- comply with the current Mozilla Add-ons manifest requirements at packaging time without expanding runtime capability.

Conceptual Firefox-only metadata:

```json
{
  "browser_specific_settings": {
    "gecko": {
      "id": "{stable-production-guid}",
      "strict_min_version": "140.0",
      "data_collection_permissions": {
        "required": ["browsingActivity", "websiteContent"]
      }
    },
    "gecko_android": {
      "strict_min_version": "142.0"
    }
  }
}
```

The final production ID MUST be stable and owned by Time. Firefox declares
`browsingActivity` because the site origin leaves the local browser through
the title marker, and `websiteContent` because the extension reads and
preserves the page title. These declarations describe the local handoff; they
do not add runtime API permissions or imply remote collection. Firefox 140 is
the desktop floor for Mozilla's built-in data-consent experience; Firefox for
Android uses 142 for the same reason. AMO distribution MUST remain desktop-only
because the companion Time application is a Windows desktop product.

Firefox blocks content scripts on some protected pages and domains. This is expected. Time falls back to browser-application tracking when no marker is available.

Functional code MUST NOT fork by browser unless a verified compatibility issue requires it. Any fork requires a regression test covering both implementations.

## 12. SPA and title-change handling

### 12.1 Required signals

The content script MUST combine these signals:

| Signal | Required response |
|---|---|
| Initial script execution | Attempt setup and apply the marker when title access is available. |
| DOM/title mutation | Reconcile the clean title and marker. |
| `popstate` | Check the reduced URL immediately. |
| `pageshow` | Check immediately, including back-forward cache restoration. |
| `visibilitychange` to visible | Check immediately and start visible-page polling. |
| `visibilitychange` to hidden | Stop visible-page polling. |
| Window `focus` | Check immediately. |
| Visible-page interval | Compare the current `origin` every 500 ms. |

The DOM observer SHOULD monitor enough of the document to detect creation, replacement, and text changes of `<title>` without inspecting unrelated content values. Observer callbacks MUST be debounced or reconciled idempotently to avoid loops.

### 12.2 Visible-page polling

- Poll interval: **500 ms**.
- The interval MUST run only while `document.visibilityState === "visible"`.
- At most one interval may exist per document.
- It MUST be stopped when the page becomes hidden and during teardown where applicable.
- Becoming visible MUST trigger an immediate check before or while starting the interval.
- A `pushState` or `replaceState` navigation that changes the origin on a visible page MUST reach the title within approximately one interval, with an acceptance bound of **750 ms** under normal test conditions. A same-site path change MUST NOT change the marker, because the marker does not encode the path.

This polling is deliberately narrow: compare the already accessible `location.origin`; do not read the DOM on every tick unless reconciliation is required.

### 12.3 Explicitly excluded approaches

Do not:

- use `webNavigation`;
- use `tabs` or `history` APIs;
- add a service worker;
- monkey-patch page history methods;
- inject a main-world script;
- continuously poll hidden/background tabs.

## 13. Incognito and private-browsing policy

Both packages MUST declare:

```json
"incognito": "not_allowed"
```

There is no v1 setting to override this policy.

Expected behavior:

```text
Normal window:
Time may receive the site origin through the title marker.

Incognito/private window:
No Time content script and no marker. Time may still observe ordinary browser
application usage through Windows, but receives no extension-supplied URL.
```

Private-browsing exclusion is part of the product's privacy contract and MUST be covered in automated or manual release testing.

## 14. Storage and network restrictions

V1 has no persistent storage and no settings.

The implementation MUST NOT use:

- extension storage APIs;
- `localStorage` or `sessionStorage`;
- IndexedDB;
- cookies;
- Cache API;
- filesystem access;
- network requests of any kind, including `fetch`, `XMLHttpRequest`, WebSocket, EventSource, `sendBeacon`, or dynamically created remote resources;
- native messaging;
- analytics, crash-report uploads, update pings implemented by extension code, or telemetry.

Normal browser/store package update mechanisms are outside the extension runtime and are not prohibited. All runtime assets MUST be bundled in the signed package.

The production build SHOULD include a static verification step that fails when forbidden APIs, remote URL literals, background entries, or unexpected permissions appear.

## 15. Supported protocols and pages

### 15.1 Supported

- Top-level `http://` pages.
- Top-level `https://` pages.
- Non-default HTTP/HTTPS ports.
- Traditional multi-page sites.
- SPAs using History API or hash routing, subject to the privacy rule that hashes are never exposed.

### 15.2 Unsupported by design

- `file://` URLs.
- `ftp://` and other schemes.
- Browser-internal pages such as `chrome://`, `edge://`, `brave://`, `opera://`, and `about:`.
- Browser extension/store pages where injection is prohibited.
- Other browser-protected pages or protected Firefox domains.
- Incognito/private-browsing pages.
- Subframes and embedded documents.

Local file access MUST NOT be requested. A local URL could expose sensitive filesystem paths, such as a user's documents or tax records, with little benefit to Time's website analytics.

For every unsupported page, absence of the marker is normal. The desktop app MUST continue ordinary browser-app tracking and MUST NOT treat marker absence as an error requiring user interruption.

## 16. Time desktop parser behavior

### 16.1 Current Time baseline and v1 integration contract

The extension repository may be implemented immediately from this specification and MUST NOT invent changes to Time's schema or rule model. The following facts describe the existing Time application and are authoritative inputs to desktop integration:

- Time's tracker samples the foreground process and window title approximately once per second.
- Ordinary title changes must persist for two consecutive tracker ticks before splitting a session.
- Production browser configuration recognizes `chrome.exe`, `msedge.exe`, `firefox.exe`, `opera.exe`, and `brave.exe` by default. Browser recognition remains configurable.
- The `sessions` table stores `process`, a privacy-controlled clean `title`, and a normalized `domain`; it has no URL or pathname column.
- Rules currently match `process`, `domain`, or `title`. Website/domain rule normalization deliberately removes scheme, port, path, query, and fragment.
- Time currently detects generic URLs in browser titles and sanitizes URL material before title storage. That generic behavior is not sufficient for the V1 marker because it can leave marker syntax in the stored title.
- **Store window titles** is an independent, default-off privacy control. Time still derives the browser domain when title storage is off so Website rules and exclusions continue to work.
- The dashboard currently links to a vetted third-party Chrome extension and describes the integration as third-party. Those links and that copy must be replaced before release.

The desktop v1 contract is therefore:

```text
recognized browser process + raw OS title
    |
    v
strict terminal TIME_URL_V1 parse
    |-- clean page title
    `-- validated origin
              |
              v
       derive normalized host
              |
              |-- existing Website rules/exclusions/session domain
              `-- discard the raw origin
```

Desktop v1 MUST NOT add a URL/path column, path-rule type, path-history view, or new session-splitting identity. No path reaches the desktop, so a path-only navigation splits a Time session only when another existing identity component, such as the clean page title, also changes.

The raw OS title is what the browser renders, not what the extension wrote: browsers append their own window suffix (`" - Google Chrome"`, `" - Mozilla Firefox"`), so a marker that is terminal in `document.title` arrives non-terminal here. The desktop parser MUST therefore retry its strict terminal parse against the title with that browser suffix removed, and MUST return the title untouched when neither attempt finds a valid marker.

The implementation points in the current Time repository are:

```text
tracker/domains.py
    Add strict V1 parsing and clean-title extraction; retain normalized-host logic.

tracker/session_manager.py
    Consume one parsed result so domain extraction and title privacy cannot disagree.

tracker/db.py
dashboard/src-tauri/src/database.rs
    No v1 schema change. Preserve the existing domain-only contract.

dashboard/src/lib/classify.ts
    No v1 path-rule change. Preserve existing domain-rule semantics.

dashboard/src/lib/browserExtensions.ts
dashboard/src/components/ExtensionLinks.tsx
dashboard/src/tabs/SettingsTab.tsx
dashboard/src-tauri/capabilities/default.json
    Replace third-party listings/copy and allow the first-party store URLs.
```

The strict V1 parser MUST run before any retained legacy/generic URL-in-title fallback. Legacy support MAY remain for compatibility, but it MUST NOT be a release dependency and MUST NOT parse or sanitize the V1 marker piecemeal.

### 16.2 Recognition

The parser MUST recognize only a terminal V1 marker. A recommended conceptual pattern is:

```text
(optional owned separator)[[<candidate>:TIME_URL_V1]]<end of string>
```

Implementation requirements:

1. Invoke browser-marker parsing only for an executable/process already recognized by Time as a supported browser. Do not interpret the marker in arbitrary application titles.
2. Require the title to end with `:TIME_URL_V1]]`; that literal fixes the end of the candidate. If the raw title does not, retry once against the title with a recognized browser window suffix removed (§15), because the marker is terminal in the page but not in the window title the OS reports. Then resolve the candidate's start by scanning occurrences of `[[` right to left, accepting the first whose candidate satisfies every rule below. Do not accept the rightmost `[[` unconditionally: a candidate may itself contain `[[`, which would otherwise truncate it and reject a valid marker. Abandon the scan once a candidate exceeds the length ceiling in requirement 8, since widening it can only make it longer.
3. Do not accept trailing characters after `]]`.
4. Extract the candidate without URL-decoding it.
5. Require an absolute `http:` or `https:` URL.
6. Reject candidates containing a username, password, query, or fragment.
7. Require a non-empty host.
8. Enforce a conservative total candidate-length limit of **8,192 characters**. The extension's own marker is bounded by the origin and never approaches this, but the candidate under inspection may be page-authored text, so the ceiling bounds the right-to-left scan rather than the extension's output.
9. On success, remove the marker and only its owned separator space from the page title.
10. On failure, treat the entire OS title as an ordinary title and return `reducedUrl: null`.
11. Unknown marker versions MUST be treated as ordinary title text until their parser is explicitly implemented.

The parser MUST NOT throw on malformed or hostile window-title input.

### 16.3 Title privacy setting

After successful parsing:

```text
Raw OS title
    |
    v
Parse marker
    |----------------------> reduced URL -> normalized domain -> existing Website rules
    v
clean original title
    |
    +-- Store window titles ON  -> existing title-storage policy
    `-- Store window titles OFF -> discard
```

The marker itself MUST never be stored as part of the page title.

Turning **Store window titles** off MUST discard the clean original page title but MUST NOT disable domain extraction, Website classification, or Website exclusions. Conversely, transport through the title MUST NOT be used to bypass the title-storage setting.

### 16.4 URL retention

Required desktop v1 flow:

```text
reduced origin -> validate -> derive normalized domain
               -> existing Website rules/classification
               -> discard the raw origin
```

Time MUST NOT persist the reduced URL or add path-aware rules. Paths are unavailable by construction, not merely unused: the extension never reads one, so no path can reach this flow. If a UI feature later requires historical URLs or paths, it requires a new marker version as well as schema migration, matching semantics, precedence, retention, visibility, deletion, export, exclusions, and privacy controls in a separate approved specification.

### 16.5 Multiple or stale markers

- A valid terminal marker is authoritative for V1 parsing.
- Non-terminal marker-like text remains ordinary title content.
- If buggy earlier extension behavior creates nested or duplicated terminal markers, the parser SHOULD remove only the one terminal valid marker. Cleanup of older embedded marker text is not a v1 parser responsibility.
- Time cannot independently prove that a page-supplied marker is authentic; the marker is a deterministic transport convention, not a security boundary. URL validation and supported-browser detection reduce accidental parsing but do not make window titles trusted input.

## 17. Repository structure

The extension SHOULD live in a separate public repository, recommended name `time-browser-extension`. It has independent browser-store releases, versioning, signing, build tooling, and a deliberately small auditable privacy surface. The Time desktop app remains in its existing repository.

Do not use a Git submodule or introduce a shared runtime package in v1. The protocol is deliberately tiny and versioned; shared fixtures and mirrored constants are simpler than coupling the two release systems.

Recommended standalone repository layout:

```text
time-browser-extension/
├── src/
│   ├── constants.ts
│   ├── content.ts
│   ├── navigation.ts
│   ├── title.ts
│   └── url.ts
├── manifests/
│   ├── chromium.json
│   └── firefox.json
├── tests/
│   ├── fixtures/
│   │   └── navigation-site/
│   ├── manifest.test.ts
│   ├── navigation.test.ts
│   ├── privacy.test.ts
│   ├── title.test.ts
│   └── url.test.ts
├── icons/
│   ├── icon-16.png
│   ├── icon-32.png
│   ├── icon-48.png
│   └── icon-128.png
├── scripts/
│   ├── build.mjs
│   └── verify-package.mjs
├── dist/
│   ├── chromium/
│   └── firefox/
├── package.json
├── README.md
├── LICENSE
└── PRIVACY.md
```

`dist/` SHOULD be generated and excluded from source control unless release policy requires committed artifacts. The functional code MUST be shared. Manifests and signing metadata may differ.

The desktop parser and its tests belong in the Time desktop repository, not the extension repository. Keep the authoritative protocol fixtures in the extension repository and mirror the small fixed fixture set in Time. Each repository MUST test its side of those examples. Extension and desktop versions are independent; compatibility is defined by marker version, not matching package version numbers.

## 18. Build and distribution plan

### 18.1 Build outputs

One build command SHOULD produce:

```text
dist/chromium/   # Chrome, Edge, Brave, Opera
dist/firefox/    # Firefox
```

Each directory must be a self-contained, unpacked extension package with no development-only source maps that reveal local paths or include unnecessary source. Release archives SHOULD be generated reproducibly from these directories. Because Firefox receives an esbuild-bundled `content.js`, packaging MUST also create a deterministic human-readable source archive containing the TypeScript, pinned lockfile, open-source build tooling, and exact reproduction instructions required by AMO review.

### 18.2 Package targets

| Browser | Package/listing |
|---|---|
| Chrome | Chromium build; Chrome Web Store |
| Edge | Same Chromium build; Microsoft Edge Add-ons |
| Brave | Chrome Web Store Chromium listing |
| Opera | Chrome Web Store Chromium listing, subject to current Opera compatibility validation |
| Firefox | Firefox build; Mozilla Add-ons |

The project maintains two generated packages from one functional implementation, not five independent extensions.

### 18.3 Release gates

Before store submission:

1. Run unit, integration, manifest, privacy, and cross-browser tests.
2. Inspect both final package contents and the Firefox source-review archive.
3. Confirm no unexpected permission or host scope.
4. Confirm no background entry, network endpoint, remote code, telemetry, or storage API.
5. Confirm private-browsing exclusion in package metadata and browser behavior.
6. Confirm the store privacy disclosure matches the shipped code.
7. Smoke-test the exact signed/reviewed package, not only the development build.
8. Record package hashes and source revision for the release.

Store accounts, listings, screenshots, review workflows, and signing are expected to require more operational work than the core extension logic.

## 19. Testing matrix

### 19.1 Browser matrix

Run the compatibility suite on current supported Windows releases of:

- Google Chrome;
- Microsoft Edge;
- Brave;
- Opera;
- Mozilla Firefox.

Chrome, Edge, Brave, and Opera use the Chromium build. Firefox uses the Firefox package. Define a supported-version policy before public release and repeat smoke tests after major browser updates.

### 19.2 Functional scenarios

The local test site and browser suite MUST cover:

1. Initial page load.
2. Traditional full-page link navigation.
3. `history.pushState()` with no title change.
4. `history.replaceState()` with no title change.
5. Back navigation.
6. Forward navigation.
7. Dynamic `<title>` change.
8. Repeated and rapid `<title>` changes.
9. Query-string-only navigation.
10. Hash-only navigation.
11. Deep, encoded, and unusually long paths, none of which may reach the marker.
12. Empty/root pathname behavior.
13. Non-default ports.
14. Same-site navigation across many distinct paths.
15. Cross-origin navigation.
16. Multiple open tabs.
17. Rapid tab switching.
18. Hidden/background tabs.
19. Minimize and restore.
20. Window blur and focus.
21. Back-forward cache restoration (`pageshow`).
22. Iframe navigation.
23. Incognito/private browsing.
24. Internal/protected browser pages.
25. HTTP and HTTPS.
26. Pages with no initial `<title>`.
27. Pages that create or replace `<title>` after load.
28. Pages that remove or rewrite the Time suffix.
29. Marker-like text in the middle of a legitimate title.
30. Malformed and unknown-version markers in desktop-parser fixtures.

### 19.3 Privacy/static checks

Automated checks SHOULD fail the build if:

- either manifest contains a named API permission;
- match patterns include anything beyond HTTP/HTTPS;
- `all_frames` is not false;
- incognito/private browsing is not disabled;
- a background worker/script is declared;
- runtime code references storage, cookies, browsing history, tab enumeration, native messaging, or network APIs;
- runtime assets reference remote URLs or remote executable content;
- source or package includes analytics/telemetry dependencies;
- Chromium and Firefox builds contain divergent functional code without an approved exception.

Static checks supplement review and runtime tests; they are not a complete security audit.

## 20. Acceptance criteria

V1 is accepted only when all of the following pass:

### URL and marker correctness

- `https://example.com/a?foo=123` produces a marker containing exactly `https://example.com/`.
- `https://example.com/a#section` produces a marker containing exactly `https://example.com/`.
- `https://example.com:8443/a` preserves `:8443` and produces `https://example.com:8443/`.
- `/my%20documents/report` never appears in the marker in any form, encoded or decoded.
- Every page of one site produces a byte-identical marker.
- Exactly one terminal V1 marker exists after reconciliation.
- Page-authored title changes remain visible, with the current marker appended.
- The desktop parser returns the clean title without marker text.
- Malformed, oversized, unsupported-scheme, query-bearing, fragment-bearing, and unknown-version candidates fail closed without throwing.
- Desktop v1 derives the same normalized domain Time currently derives from an ordinary supported URL title.
- Desktop v1 does not persist the reduced URL or add a path-only session boundary.
- The desktop parser recognizes a marker behind a browser window suffix (`" - Google Chrome"`, `" - Mozilla Firefox"`), and leaves a title with no valid marker untouched.
- With title storage disabled, the clean title is discarded while domain extraction and Website exclusions still work.

### Navigation reliability

- A visible-page `pushState` or `replaceState` that changes the origin updates the marker within 750 ms under normal test conditions; one that changes only the path leaves the marker unchanged.
- Back/forward and back-forward-cache restoration refresh immediately on their event signal.
- A hidden tab has no continuous 500 ms interval.
- A tab becoming visible checks its path immediately and resumes one interval only.
- Query-only or hash-only navigation does not leak the query/hash into the marker.
- Iframe navigation cannot change the top-level marker.

### Privacy and permissions

- Neither final manifest requests a named extension API permission.
- Only HTTP/HTTPS site match patterns are present.
- No content script runs in an incognito/private window.
- No marker is added to local-file, internal, protected, extension, or unsupported-protocol pages.
- No persistent storage is written.
- No extension-originated network request occurs during install, browsing, navigation, idle time, or teardown.
- No remote code, analytics, advertising, or telemetry exists.
- Time's **Store window titles** setting applies to the clean title independently of domain extraction and Website classification.
- The marker is never stored as part of a page title.
- Raw origin values are discarded after normalized-domain derivation and are not retained as browsing history.
- Existing domain-rule matching, Website exclusions, and supported-browser configuration continue to work without a schema migration.

### Cross-browser packaging

- The Chromium package passes the full suite in Chrome and smoke tests in Edge, Brave, and Opera.
- The Firefox package passes the same functional and privacy suite in Firefox.
- Both packages are generated from the same functional source revision.
- The exact release packages pass final inspection and signed-package smoke testing.

## 21. Privacy disclosure language

### 21.1 Short store disclosure

> Time Web Extension has one purpose: it adds the current website's address to the browser window title so the local Time desktop app can identify the website. It reads the site origin only, and excludes paths, query parameters, and URL fragments. This is a local handoff to Time: the extension does not persist the browsing data, send it over a network, upload it to the developer, or sell or share it with third parties. It does not use analytics, advertising, telemetry, or remote code or run in private browsing windows. Time desktop v1 derives the website domain and discards the raw origin.

### 21.2 Site-access explanation

> Your browser may warn that this extension can read and change data on websites you visit. Broad site access is required so the extension can update the title automatically on ordinary HTTP and HTTPS pages. The extension actually reads only the current page's origin and title, and writes only the title. It does not read the page path, query string, fragment, page text, forms, passwords, cookies, browsing history, local storage, or network traffic.

### 21.3 Marker-scope disclosure

> Paths, query strings, and fragments are the parts of a web address that can carry private information, and this extension reads none of them. Only the site origin is placed in the operating-system-visible browser title, so every page of one website produces the same marker. Private browsing is excluded. Time desktop v1 derives the website domain and discards the raw origin; it retains no browsing history. Time's desktop privacy settings separately determine whether the ordinary page title is stored.

Public documentation and store listings MUST NOT overstate privacy by saying
the extension has no access to or does not transmit browsing data. It reads the
current origin and title and deliberately hands them to the local Time product
through the OS-visible browser title. The accurate claim is that it reads no
path, query string, or fragment, and does not persist the raw origin, send
browsing data over a network, upload it to the developer, or sell or share it
with third parties.

## 22. Recommended v1 scope

Ship exactly this scope:

```text
Manifest V3 Chromium package
Firefox WebExtensions package
One shared content-script implementation
HTTP and HTTPS only
Top-level frame only
Default isolated world
No background worker
No named API permissions
No persistent storage
No network access
No native messaging
No telemetry or analytics
No settings, popup, or options page
No incognito/private browsing
location.origin only
No path, query string, or fragment
Versioned terminal title marker
500 ms polling only while the page is visible
Event-driven title, focus, visibility, popstate, and pageshow reconciliation
Strict, fail-closed parser in Time
Domain-only Time v1 integration with no schema migration or path retention
Existing Website rules and exclusions preserved when title storage is off
Open-source, auditable repository
Two release packages from one implementation
```

Do not add `webNavigation` in v1. Although it is a technically direct SPA-navigation API, its browsing-history warning is not justified when narrow visible-page comparison can meet the reliability target without a background process.

## 23. Deferred decisions

The following require separate approval and must not be inferred during implementation:

- reading the page path at all, whether for persistent storage, path-aware rules, or path-only session splitting, which would require a new marker version;
- user-configurable per-site exclusions;
- optional private-browsing support;
- direct extension-to-desktop communication;
- support for local files or additional protocols;
- extension settings or UI;
- telemetry or remote diagnostics;
- a new marker version or additional URL components;
- permissions beyond static HTTP/HTTPS content-script site access.

## 24. Implementation order

1. Create the separate `time-browser-extension` repository; use production IDs, publisher metadata, and store URLs as explicit release placeholders until the owner supplies them.
2. Define shared marker and URL fixtures used by extension and desktop tests.
3. Implement pure URL reduction and title reconciliation functions.
4. Implement the content-script lifecycle and visible-page navigation watcher.
5. Add extension unit, integration, manifest, and privacy tests.
6. In the Time repository, add strict V1 parsing before legacy parsing, retry the strict parse behind a browser window suffix, derive the existing normalized domain, strip the complete marker from the clean title, and discard the raw origin.
7. Preserve the current schema, domain rules, Website exclusions, title-storage behavior, browser configuration, and two-tick title debounce.
8. Replace Time's third-party extension links/copy and expand its static store-URL allowlist for the first-party listings.
9. Generate and statically verify Chromium and Firefox manifests/packages.
10. Run the full Windows browser matrix and Time integration tests.
11. Review final source, package contents, permissions, desktop behavior, and disclosures together.
12. Submit store packages and smoke-test the exact signed artifacts from Time's release flow.

The implementation is complete only when both the extension transport and Time's parser/privacy behavior satisfy the acceptance criteria.
