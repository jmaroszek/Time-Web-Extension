# Time Website Integration

Time Website Integration is a deliberately small browser extension for the local-first Time desktop app. It places a reduced representation of the current page in the top-level browser title:

```text
<page title> [[<location.origin><location.pathname>:TIME_URL_V1]]
```

For example:

```text
Pull request [[https://github.com/example/project/pull/42:TIME_URL_V1]]
```

The extension does not include query parameters or fragments. Time desktop v1 is designed to derive the website domain from this suffix and immediately discard the raw origin and path.

> [!IMPORTANT]
> The standalone transport and Time's corresponding first-party parser are implemented. A public release still requires production store IDs and URLs, store review/signing, and smoke tests of the exact published packages.

The complete behavioral contract is [time-browser-extension-spec.md](time-browser-extension-spec.md).

## What it does

- Runs in the top-level frame of ordinary HTTP and HTTPS pages.
- Reads `location.origin`, `location.pathname`, and `document.title`.
- Writes one versioned, terminal marker to `document.title`.
- Follows full navigation, SPA navigation, back/forward restoration, title changes, focus, and visibility changes.
- Polls the visible page's reduced location every 500 ms and does not poll hidden pages.

The extension has one shared functional implementation for Chrome, Edge, Brave, Opera, and Firefox.

## What it does not do

- No background process or service worker.
- No named browser API permissions.
- No storage, cookies, history, tab enumeration, native messaging, or filesystem access.
- No network requests, remote resources, telemetry, advertising, or analytics.
- No page-content, form, password, iframe, query-string, or fragment inspection.
- No popup, options page, account, or settings.
- No private/incognito operation.
- No support for local files, browser-internal pages, extension pages, or other protocols.

Broad HTTP/HTTPS site access is still required so the content script can run automatically. Browser permission text describes what such access could technically allow; the packaged implementation is intentionally narrower and is checked during every build.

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

`npm run package` writes deterministic store-upload ZIP files and SHA-256 metadata under `artifacts/`. Generated outputs are not committed.

For local inspection, load `dist/chromium` as an unpacked extension from the Chromium extension manager. In Firefox, use `about:debugging` to load `dist/firefox/manifest.json` temporarily.

## Release policy

Supported releases are the current stable versions of Chrome, Edge, Brave, Opera, Firefox, and the current Firefox ESR on Windows. Firefox 142 is the manifest floor because earlier releases do not understand the required AMO data-collection declaration.

Before a public release:

1. Replace every placeholder in `release/metadata.json`, including the stable Firefox ID and store ownership metadata.
2. Run `npm audit`, `npm run check`, both real-browser suites, and `npm run verify:release`.
   `npm run verify:release` refuses unless a Time desktop checkout is present and its
   copy of the shared protocol fixture is identical to this one. Point `TIME_DESKTOP_REPO`
   at that checkout when it is not a sibling directory. `npm run check` only skips the
   comparison so the extension stays buildable on its own; a release may not.
3. Inspect both unpacked packages and both deterministic archives.
4. Confirm the permissions shown by each browser match the disclosures in [PRIVACY.md](PRIVACY.md).
5. Smoke-test the exact reviewed or signed package in Chrome, Edge, Brave, Opera, and Firefox, including private-browsing exclusion.
6. Record the package hashes, source revision, browser versions, store versions, and manual results.

Publisher accounts, production IDs, store URLs, signing, submission, and signed-package approval are owner-run release gates.

## License

Time Website Integration is available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md).
