# Time Web Extension

Time Web Extension is a deliberately small browser extension for the local-first Time desktop app. It places the current site's origin in the top-level browser title:

```text
<page title> [[<location.origin>/:TIME_URL_V1]]
```

For example:

```text
Pull request [[https://github.com/:TIME_URL_V1]]
```

The extension does not read the page path, and never includes paths, query parameters, or fragments. Every page of one site produces the same marker. Time desktop v1 derives the website domain from this suffix and immediately discards the raw origin.

> [!IMPORTANT]
> The standalone transport and Time's corresponding first-party parser are implemented. A public release still requires production store IDs and URLs, store review/signing, and smoke tests of the exact published packages.

The behavioral contract is enforced rather than described: `scripts/verify-package.mjs` rejects a package that gains a permission, a host, a background process, or any storage, network, or telemetry capability, and the test suite covers the marker grammar against the shared fixture both this extension and Time parse.

## What it does

- Runs in the top-level frame of ordinary HTTP and HTTPS pages.
- Reads `location.origin` and `document.title`. Never reads `location.pathname`.
- Writes one versioned, terminal marker to `document.title`.
- Follows full navigation, SPA navigation, back/forward restoration, title changes, focus, and visibility changes.
- Polls the visible page's reduced location every 500 ms and does not poll hidden pages.

The extension has one shared functional implementation for Chrome, Edge, Brave, Opera, and Firefox.

## What it does not do

- No background process or service worker.
- No named browser API permissions.
- No storage, cookies, history, tab enumeration, native messaging, or filesystem access.
- No network requests, remote resources, telemetry, advertising, or analytics.
- No page-content, form, password, iframe, path, query-string, or fragment inspection.
- No popup, options page, account, or settings.
- No private/incognito operation.
- No support for local files, browser-internal pages, extension pages, or other protocols.

Broad HTTP/HTTPS site access is still required so the content script can run automatically. Browser permission text describes what such access could technically allow; the packaged implementation is intentionally narrower and is checked during every build.

The title marker is a local handoff to Time. Browser stores classify the origin
and the preserved title as handled browsing data even though the extension does
not persist it or send it over a network. See [PRIVACY.md](PRIVACY.md) for the
exact data flow and store declarations.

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
npm run lint:firefox
npm run package
npm run test:e2e:chrome
npm run test:e2e:firefox
```

`npm run check` performs typechecking, coverage, both builds, package verification, deterministic archive generation, and Firefox manifest linting. Browser tests are separate because they may open visible test windows. The Chromium suite uses Playwright's extension-capable Chromium because current Google Chrome releases no longer accept automated side-loading flags. The Firefox suite uses the installed desktop browser, with Selenium Manager supplying a compatible WebDriver when one is not already cached.

Browser automation may keep multiple targets logically visible even in a headed run. The unit suite deterministically verifies hidden-page timer shutdown; true background-tab and minimize/restore behavior remain required exact-package release smoke checks.

The local HTTPS fixture uses a checked-in, self-signed localhost certificate whose private key is test data only. Browsers are launched with certificate errors accepted for that isolated fixture.

## Build outputs

`npm run build` produces two unpacked packages from the same bundled content script:

```text
dist/chromium/
dist/firefox/
```

`npm run package` writes deterministic Chromium and Firefox store-upload ZIP
files, a deterministic human-readable source ZIP for Firefox review, and
SHA-256 metadata under `artifacts/`. Generated outputs are not committed. The
source-review build instructions are in [SOURCE_REVIEW.md](SOURCE_REVIEW.md).

For local inspection, load `dist/chromium` as an unpacked extension from the Chromium extension manager. In Firefox, use `about:debugging` to load `dist/firefox/manifest.json` temporarily.

## Release policy

Supported releases are the current stable versions of Chrome, Edge, Brave,
Opera, Firefox, and the current Firefox ESR on Windows. Firefox 140 is the
manifest floor because it is the first desktop version with Mozilla's built-in
data-collection consent experience. The Firefox for Android floor is 142, when
the same consent experience became available there; AMO should list this
desktop-companion extension for desktop Firefox only.

Before a public release:

1. Replace the publisher placeholder in `release/metadata.json` and confirm the
   stable Firefox ID before the first submission. Store URLs remain `null` until
   each store creates its listing.
2. Run `npm audit`, `npm run check`, both real-browser suites,
   `npm run verify:submission:chrome`, and
   `npm run verify:submission:firefox`.
   Submission verification refuses unless a Time desktop checkout is present and its
   copy of the shared protocol fixture is identical to this one. Point `TIME_DESKTOP_REPO`
   at that checkout when it is not a sibling directory. `npm run check` only skips the
   comparison so the extension stays buildable on its own; a release may not.
3. Inspect both unpacked packages, both store archives, and the Firefox source
   archive.
4. Confirm the permissions shown by each browser match the disclosures in [PRIVACY.md](PRIVACY.md).
5. Smoke-test the exact reviewed or signed package in Chrome, Edge, Brave, Opera, and Firefox, including private-browsing exclusion.
6. After Chrome and Firefox assign listing URLs, record them in
   `release/metadata.json` and run `npm run verify:release`. Edge metadata is
   checked only by an explicit `--store=edge` release verification, so it does
   not block a Chrome-and-Firefox release.
7. Record the package hashes, source revision, browser versions, store versions, and manual results.

Publisher accounts, production IDs, store URLs, signing, submission, and signed-package approval are owner-run release gates.

## License

Time Web Extension is available under the [MIT License](LICENSE.md) — it is free to
use, modify, and redistribute, including commercially. The Time desktop application it
pairs with is separate commercial software under its own terms.
