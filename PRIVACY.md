# Privacy

Time Web Extension has one purpose: it adds the current website's address to the browser window title, so the local Time desktop app can identify the website.

## Data accessed and local handoff

On an ordinary HTTP or HTTPS page, the extension reads only:

- the current page origin (`https://example.org`);
- the current page title (the text shown in the browser tab, as set by the website).

It writes only that page title. The value added to it is exactly:

```text
location.origin + "/"
```

The extension does not read the page path. It never includes paths, query
parameters, URL fragments, or credentials in its marker. Every page of one
website produces the same marker, so the marker distinguishes sites from each
other and nothing finer.

This title marker is a local handoff. It makes the site origin
available to the operating system and to the local Time desktop app, which
already reads the foreground browser title. Time validates the marker, derives
the normalized website domain, and immediately discards the raw origin. Time's
separate **Store window titles** setting determines whether the ordinary page
title is retained.

## Toolbar popup

The extension has a toolbar button. Clicking it opens a small popup that says
whether the current tab carries the marker, and for which site, for example
"Time can see this tab: wikipedia.org".

The popup does not read the tab's address itself. It asks the extension's own
content script in that tab, which answers with the same origin it has already
put in the title, and with whether the title still ends with the marker. The
popup shows the site's name while it is open and keeps nothing after it
closes. The question and the answer pass only between the two parts of the
extension, inside the browser.

When no content script answers, as on new tabs, browser settings, and store
pages, the popup says that Time can't see the tab. It cannot tell whether the
Time desktop app is installed, running, or recording, and it does not claim to.

Browser stores classify this local handoff as handling browsing data even
though nothing is sent over a network. Firefox therefore declares
`browsingActivity` for the origin and `websiteContent` for the page title it
reads and preserves.

## Data not otherwise accessed or retained

The extension does not read page-body text, forms, passwords, cookies, browser history, browser storage, network traffic, downloads, clipboard contents, iframe URLs, or iframe contents.

It does not persist browsing data; send it over a network; upload it to the
developer; or sell or share it with advertisers, data brokers, or other third
parties. It has no storage, network requests, native messaging, remote code,
analytics, advertising, telemetry, or crash-report uploads. It does not run in
private or incognito windows.

## Site-access warning

Your browser may warn that this extension can read and change data on websites you visit. Broad site access is required so the extension can update the title automatically on ordinary HTTP and HTTPS pages. That warning describes what a content script with this access could technically do, not the narrower behavior implemented here.

The source and final package are designed to be inspectable. Automated package checks reject named browser permissions, unexpected host scope, background processes, storage and network APIs, remote resources, telemetry, any extension API call beyond the popup's status question, and divergent Chromium/Firefox functional code. Firefox's data declarations describe the local handoff above; they do not grant an additional runtime API capability.

## Marker scope and the operating-system boundary

Paths, query strings, and fragments are the parts of a URL that carry reset
tokens, document names, patient identifiers, account identifiers, and other
private information. The extension does not read or transmit any of them. The
marker is the site origin, which is the least it can disclose and still let Time
tell one website from another.

That origin is intentionally placed in the browser title. It is therefore
visible to the operating system and to other software capable of reading window
titles; it is not confined inside the browser. This is why the marker is limited
to the origin.

Private browsing is excluded. Time desktop is designed to validate the
marker, derive the normalized website domain, and discard the raw origin. Time's
separate **Store window titles** setting determines whether the ordinary clean
page title is stored and must not disable domain-based Website rules or
exclusions. Page titles are page-authored text and can themselves be revealing,
which is why that setting is off unless you turn it on.

## Limited use

Browsing data is handled only to provide the extension's single purpose: local
website identification for Time. It is not used for advertising, analytics,
profiling, eligibility decisions, or any unrelated purpose. This use complies
with the Chrome Web Store User Data Policy, including its Limited Use
requirements.

## Unsupported pages

The extension does not run on local files, browser-internal pages, extension pages, browser-store pages where injection is prohibited, protected pages, unsupported protocols, subframes, or private-browsing pages. The absence of a marker on those pages is expected.

## Changes and contact

This policy describes the extension as currently published, and is updated in the same change that alters the extension's behavior. The published version is generated from the extension's source repository, so the policy and the code it describes are traceable to the same revision.

Questions about this policy may be sent to [support@trackwithtime.com](mailto:support@trackwithtime.com).
