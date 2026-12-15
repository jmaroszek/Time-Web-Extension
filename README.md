# Time Web Extension

Time Web Extension is a deliberately small browser extension for the local-first Time desktop app. It places the current site's origin in the top-level browser title:

```text
<page title> [[<location.origin>/:TIME_URL_V1]]
```

For example:

```text
Pull request [[https://github.com/:TIME_URL_V1]]
```

The extension does not read the page path, and never includes paths, query parameters, or fragments. Every page of one site produces the same marker. Time desktop derives the website domain from this suffix and immediately discards the raw origin.

The behavioral contract is enforced rather than described: `scripts/verify-package.mjs` rejects a package that gains a permission, a host, a background process, an extension API call beyond the popup's status question, or any storage, network, or telemetry capability, and the test suite covers the marker grammar against the shared fixture both this extension and Time parse.

## What it does

- Runs in the top-level frame of ordinary HTTP and HTTPS pages.
- Reads `location.origin` and `document.title`. Never reads `location.pathname`.
- Writes one versioned, terminal marker to `document.title`.
- Follows full navigation, SPA navigation, back/forward restoration, title changes, focus, and visibility changes.
- Polls the visible page's reduced location every 500 ms and does not poll hidden pages.
- Has a toolbar button whose popup says whether the current tab is marked, and
  for which site. The popup looks up only the active tab's ID and asks that
  tab's own content script, which answers with the origin already in the
  title; the popup never reads the tab's address.
  Having an action is also what keeps Chromium browsers and Firefox from
  graying the extension out in their extensions menus.

The extension has one shared functional implementation for Chrome, Edge, Brave, Opera, and Firefox.

## What it does not do

- No background process or service worker.
- No named browser API permissions.
- No storage, cookies, history, tab enumeration, native messaging, or filesystem access.
- No network requests, remote resources, telemetry, advertising, or analytics.
- No page-content, form, password, iframe, path, query-string, or fragment inspection.
- No options page, account, or settings. The popup only reports the current tab.
- No private/incognito operation.
- No support for local files, browser-internal pages, extension pages, or other protocols.

Broad HTTP/HTTPS site access is still required so the content script can run automatically. Browser permission text describes what such access could technically allow; the packaged implementation is intentionally narrower and is checked during every build.

The title marker is a local handoff to Time. Browser stores classify the origin
and the preserved title as handled browsing data even though the extension does
not persist it or send it over a network. See [PRIVACY.md](PRIVACY.md) for the
exact data flow and store declarations.

## Availability

| Store | Status | Listing |
| --- | --- | --- |
| Chrome Web Store | Published | [Time Web Extension](https://chromewebstore.google.com/detail/time-web-extension/gnlfnddpjedjehaeofdbpfmmjghieoke) |
| Firefox Add-ons | Published | [Time Web Extension](https://addons.mozilla.org/en-US/firefox/addon/time-web-extension/) |
| Microsoft Edge Add-ons | Not published | — |

Edge, Brave, and Opera can install the Chromium package from the Chrome Web
Store, which is why a separate Edge listing has not been necessary.
`release/metadata.json` is the machine-readable copy of this table and is what
`npm run verify:release` checks.

## Development

Requirements:

- Node.js 22 or newer.
- npm.
- Playwright's bundled Chromium for the automated Chromium extension suite.
- Mozilla Firefox for the Firefox end-to-end suite.

Install and run the local gates:

```powershell
npm install
npx playwright install chromium
npm run check
```

Useful individual commands:

```powershell
npm run typecheck
npm test
npm run test:coverage
npm run build
npm run verify
npm run verify:submission:chrome
npm run verify:submission:firefox
npm run verify:release
npm run verify:release:chrome
npm run verify:release:firefox
npm run lint:firefox
npm run package
npm run test:e2e:chrome
npm run test:e2e:firefox
```

`npm run check` performs typechecking, coverage, both builds, package verification, deterministic archive generation, and Firefox manifest linting. Browser tests are separate because they may open visible test windows. The Chromium suite uses Playwright's extension-capable Chromium because current Google Chrome releases no longer accept automated side-loading flags. The Firefox suite uses the installed desktop browser, with Selenium Manager supplying a compatible WebDriver when one is not already cached.

Browser automation may keep multiple targets logically visible even in a headed run. The unit suite deterministically verifies hidden-page timer shutdown; true background-tab and minimize/restore behavior remain required exact-package release smoke checks.

The local HTTPS fixture uses a checked-in, self-signed localhost certificate whose private key is test data only. Browsers are launched with certificate errors accepted for that isolated fixture.

Optional environment variables:

- `TIME_DESKTOP_REPO` — path to the Time desktop checkout whose copy of the
  shared protocol fixture is compared against this one. Defaults to a sibling
  `Time` directory.
- `TIME_TEST_FIREFOX` — path to `firefox.exe` when Firefox is not in a default
  Windows install location. The Firefox suite finds no browser without it.
- `TIME_TEST_HEADLESS=1` — run the Chromium browser suite headless.

## Build outputs

`npm run build` produces two unpacked packages from the same bundled content script and popup:

```text
dist/chromium/
dist/firefox/
```

`npm run package` writes deterministic Chromium and Firefox store-upload ZIP
files, a deterministic human-readable source ZIP for Firefox review, and
SHA-256 metadata under `artifacts/`. Generated outputs are not committed. The
source-review build instructions are in [SOURCE_REVIEW.md](SOURCE_REVIEW.md).

For local inspection, load `dist/chromium` as an unpacked extension from the Chromium extension manager. In Firefox, use `about:debugging` to load `dist/firefox/manifest.json` temporarily.

## Icons and store artwork

`icons/` holds the four packaged icon sizes and `icons/source.png`, the master
they are scaled from. All of them derive from the Time desktop app's Tauri
`icon.png`. Nothing links the two repositories automatically, so regenerate
these here whenever that app icon changes.

`images/` holds the store listing artwork. It belongs to neither package and is
excluded from the Firefox source archive:

- `store-promo-tile-440x280.png` — Chrome Web Store promotional tile.
- `store-screenshot-1-title-marker-1280x800.png` — Chrome Web Store screenshot.
- `store-screenshot-1-title-marker-firefox-1280x800.png` — the AMO screenshot,
  showing the same marker in Firefox's own window chrome.

## Release policy

Supported releases are the current stable versions of Chrome, Edge, Brave,
Opera, Firefox, and the current Firefox ESR on Windows. Firefox 140 is the
manifest floor because it is the first desktop version with Mozilla's built-in
data-collection consent experience. The Firefox for Android floor is 142, when
the same consent experience became available there; AMO lists this
desktop-companion extension for desktop Firefox only.

Store identity is established and must not change. The publisher name and the
Firefox add-on ID in `release/metadata.json` are the values both stores have
already accepted; a new Firefox ID would orphan every installed copy rather than
update it.

### Publishing an update

1. Bump `version` in `package.json`. That is the only place a version is
   written by hand — `scripts/build.mjs` injects it into both manifests, which
   are committed as `0.0.0` — and both stores reject a re-upload that reuses a
   version already published.
2. Run `npm audit`, `npm run check`, both real-browser suites,
   `npm run verify:submission:chrome`, and
   `npm run verify:submission:firefox`.
   Submission verification refuses unless a Time desktop checkout is present and its
   copy of the shared protocol fixture is identical to this one. Point `TIME_DESKTOP_REPO`
   at that checkout when it is not a sibling directory. `npm run check` only skips the
   comparison so the extension stays buildable on its own; a release may not.
3. Inspect both unpacked packages, both store archives, and the Firefox source
   archive.
4. Confirm the permissions shown by each browser match the disclosures in
   [PRIVACY.md](PRIVACY.md). A behavior change updates that policy in the same
   commit, not afterwards.
5. Upload from `artifacts/`: the `-chromium.zip` to the Chrome Web Store, and
   the `-firefox.zip` to AMO with the `-source.zip` as its source-review
   upload. AMO requires the source archive for every version, because the
   content script is bundled.
6. Smoke-test the *published* package — installed from each store, not the
   local build — in Chrome, Edge, Brave, Opera, and Firefox, including
   private-browsing exclusion. This cannot happen earlier: no signed Firefox
   package exists until AMO produces one.
7. Run `npm run verify:release`, which confirms the published Chrome and
   Firefox metadata is still complete and that the shipped marker grammar
   matches Time's parser. Edge metadata is checked only by an explicit
   `--store=edge` run, so an unpublished Edge listing never blocks a release.
8. Record the package hashes, source revision, browser versions, store versions,
   and manual results. `artifacts/release-manifest.json` already carries the
   hashes and the source revision it was built from.

Publisher accounts, production IDs, store URLs, signing, submission, and signed-package approval are owner-run release gates.

## License

Time Web Extension is available under the [MIT License](LICENSE.md) — it is free to
use, modify, and redistribute, including commercially. The Time desktop application it
pairs with is separate commercial software under its own terms.
