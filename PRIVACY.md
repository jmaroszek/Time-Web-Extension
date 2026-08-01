# Privacy

Time Website Integration has one purpose: it adds the current website's origin and path to the browser window title so the local Time desktop app can identify the website and make a privacy-reduced path available locally.

## Data accessed

On an ordinary top-level HTTP or HTTPS page, the extension reads only:

- the current page origin;
- the current page pathname;
- the current page title.

It writes only the current top-level page title. The value added to that title is exactly:

```text
location.origin + location.pathname
```

The extension never includes query parameters, URL fragments, or credentials in its marker. It does not decode the pathname.

## Data not accessed or collected

The extension does not read page text, forms, passwords, cookies, browser history, browser storage, network traffic, downloads, clipboard contents, iframe URLs, or iframe contents.

It does not collect, persist, upload, sell, share, or transmit browsing data. It has no storage, network requests, native messaging, remote code, analytics, advertising, telemetry, or crash-report uploads. It does not run in private or incognito windows.

## Site-access warning

Your browser may warn that this extension can read and change data on websites you visit. Broad site access is required so the extension can update the title automatically on ordinary HTTP and HTTPS pages. That warning describes what a content script with this access could technically do, not the narrower behavior implemented here.

The source and final package are designed to be inspectable. Automated package checks reject named browser permissions, unexpected host scope, background processes, storage and network APIs, remote resources, telemetry, and divergent Chromium/Firefox functional code.

## Path sensitivity and the operating-system boundary

Removing query strings and fragments materially reduces exposure, but paths can still contain reset tokens, document names, patient identifiers, account identifiers, or other private information.

The path is intentionally placed in the browser title. It is therefore visible to the operating system and to other software capable of reading window titles; it is not confined inside the browser.

Private browsing is excluded. Time desktop v1 is designed to validate the marker, derive the normalized website domain, and discard the raw origin and path. It does not retain path history. Time's separate **Store window titles** setting determines whether the ordinary clean page title is stored and must not disable domain-based Website rules or exclusions.

## Unsupported pages

The extension does not run on local files, browser-internal pages, extension pages, browser-store pages where injection is prohibited, protected pages, unsupported protocols, subframes, or private-browsing pages. The absence of a marker on those pages is expected.

