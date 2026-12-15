# Firefox source review

This archive is the human-readable source for Time Web Extension. The
submitted Firefox package contains two unminified scripts, `content.js` and
`popup.js`, each bundled from the TypeScript in `src/` with esbuild, and
`popup.html` and `popup.css`, copied from `src/` unchanged except for line
endings.

## Build environment

- Ubuntu, macOS, or Windows
- Node.js 22 or newer
- npm 11 or newer
- No proprietary or web-hosted build tools

All build and test dependencies are pinned in `package-lock.json` and are
downloaded from the official npm registry.

## Reproduce the submitted Firefox package

From the archive root, run:

```text
npm ci
npm run package
```

The Firefox upload candidate is written to:

```text
artifacts/time-web-extension-<version>-firefox.zip
```

The build is deterministic. Compare that archive byte-for-byte or by SHA-256
with the submitted package. `npm run package` also verifies that the Chromium
and Firefox packages contain identical functional code, no unexpected files,
no background process, no named browser API permissions, no extension API call
beyond the popup's status question, and no storage, network, telemetry, or
remote-code capability.

The complete non-browser verification suite is:

```text
npm run check
```
