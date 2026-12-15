import assert from "node:assert/strict";
import path from "node:path";

import { chromium } from "@playwright/test";

async function launch(extensionPath, userDataDir, incognito = false) {
  return chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: process.env.TIME_TEST_HEADLESS === "1",
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      ...(incognito ? ["--incognito"] : [])
    ]
  });
}

async function titleContains(page, expected, timeout = 2_000) {
  await page.waitForFunction(
    (needle) => document.title.includes(needle),
    expected,
    { timeout }
  );
  return page.title();
}

async function titleEquals(page, expected, timeout = 2_000) {
  try {
    await page.waitForFunction(
      (title) => document.title === title,
      expected,
      { timeout }
    );
  } catch (error) {
    const titles = await page.locator("title").allTextContents();
    throw new Error(
      `Timed out waiting for exact title ${JSON.stringify(expected)}; `
      + `current=${JSON.stringify(await page.title())}, title elements=${JSON.stringify(titles)}`,
      { cause: error }
    );
  }
  return page.title();
}

async function runFunctionalScenarios(page, fixture) {
  await page.goto(`${fixture.httpOrigin}/basic?token=private#secret`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Basic [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  await page.locator("#full-navigation").click();
  assert.equal(
    await titleContains(page, "Next [["),
    `Next [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  await page.goBack();
  assert.equal(
    await titleContains(page, "Basic [["),
    `Basic [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  await page.goForward();
  assert.equal(
    await titleContains(page, "Next [["),
    `Next [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  await page.goto(`${fixture.httpOrigin}/spa`);
  await titleContains(page, "SPA [[");
  // History changes move the path, never the site, so the marker must not move.
  const spaTitle = `SPA [[${fixture.httpOrigin}/:TIME_URL_V1]]`;
  assert.equal(await page.title(), spaTitle);
  await page.locator("#push").click();
  await page.waitForTimeout(650);
  assert.equal(await page.title(), spaTitle);

  await page.locator("#replace").click();
  await page.waitForTimeout(650);
  assert.equal(await page.title(), spaTitle);

  await page.goto(`${fixture.httpOrigin}/spa`);
  const beforeQueryHash = await titleContains(page, "SPA [[");
  await page.locator("#query-hash").click();
  await page.waitForTimeout(650);
  assert.equal(await page.title(), beforeQueryHash);

  await page.locator("#title-change").click();
  await titleEquals(page, `Changed title [[${fixture.httpOrigin}/:TIME_URL_V1]]`);
  await page.locator("#rapid-title").click();
  await titleEquals(page, `Final title [[${fixture.httpOrigin}/:TIME_URL_V1]]`);
  await page.locator("#remove-marker").click();
  assert.equal(
    await page.evaluate(() => window.markerRemovalStripped),
    true,
    "Fixture did not actually strip the marker; the restore assertion would be vacuous"
  );
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Final title [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  // A hostile terminal marker must fail closed and stay responsive. On a parser
  // whose scan cannot retire its last "[[", this spins the page's main thread
  // and every assertion below times out instead of failing cleanly.
  await page.locator("#hostile-title").click();
  await titleEquals(
    page,
    `[[not a url:TIME_URL_V1]] [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  assert.equal(await page.evaluate(() => 1 + 1), 2, "Page main thread is blocked");

  const frame = page.frames().find((candidate) => candidate.url().endsWith("/frame.html"));
  assert(frame, "Iframe fixture did not load");
  assert.equal(await frame.title(), "Frame");

  await page.goto(`${fixture.httpOrigin}/no-title`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `[[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  await page.locator("#create-title").click();
  await titleEquals(page, `Created later [[${fixture.httpOrigin}/:TIME_URL_V1]]`);

  await page.goto(`${fixture.httpsOrigin}/basic?token=private#secret`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Basic [[${fixture.httpsOrigin}/:TIME_URL_V1]]`
  );

  await page.goto(`${fixture.httpOrigin}/encoded%20path`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Path fixture [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  // A path of any length still yields the bare origin.
  await page.goto(`${fixture.httpOrigin}/long/${"b".repeat(4_200)}`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Path fixture [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
}

async function runVisibilityScenarios(context, page, fixture) {
  await page.goto(`${fixture.httpOrigin}/spa`);
  await titleContains(page, "SPA [[");

  const pageCreated = context.waitForEvent("page");
  const session = await context.newCDPSession(page);
  await session.send("Target.createTarget", {
    url: `${fixture.httpOrigin}/basic`,
    background: false,
    forTab: true
  });
  const secondPage = await pageCreated;
  await secondPage.bringToFront();
  await titleContains(secondPage, "Basic [[");
  // A path change in a background tab is invisible in the marker, which is the
  // point: only the site is reported. The unit suite covers hidden-page timer
  // shutdown, and true background behavior stays a manual release smoke check.
  const spaTitle = `SPA [[${fixture.httpOrigin}/:TIME_URL_V1]]`;
  await page.evaluate(() => window.scheduleHiddenPathChange());
  await secondPage.waitForTimeout(700);
  assert.equal(await page.title(), spaTitle);

  await page.bringToFront();
  await page.waitForTimeout(650);
  assert.equal(await page.title(), spaTitle);
  await secondPage.close();
}

async function extensionId(page) {
  await page.goto("chrome://extensions/");
  const extensions = await page.evaluate(
    () => new Promise((resolve) => chrome.developerPrivate.getExtensionsInfo(resolve))
  );
  const extension = extensions.find(({ name }) => name === "Time Web Extension");
  assert(extension, "The unpacked extension is not loaded");
  return extension.id;
}

// The popup document, opened in a tab of its own, stands in for the toolbar
// popup: it runs the same script, and from there the suite asks the other tab
// exactly what the popup asks. Its own tab is an extension page with no
// content script, so the document itself must show the restricted-page text.
async function runPopupScenarios(context, page, fixture) {
  const id = await extensionId(page);
  await page.goto(`${fixture.httpsOrigin}/basic?token=private#secret`);
  await titleContains(page, "Basic [[");

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.waitForFunction(
    () => document.getElementById("status")?.dataset.state !== "checking"
  );
  assert.equal(
    await popup.evaluate(() => document.getElementById("status").dataset.state),
    "unreachable"
  );
  assert.equal(await popup.locator("h1").textContent(), "Time can’t see this tab");

  const askOtherTab = () => popup.evaluate(async (request) => {
    const self = await chrome.tabs.getCurrent();
    const [other] = (await chrome.tabs.query({})).filter((tab) => tab.id !== self.id);
    const reply = await chrome.tabs.sendMessage(other.id, request)
      .catch((error) => ({ error: error.message }));
    return {
      reply,
      // Without the "tabs" permission the browser must not reveal the address.
      url: other.url ?? null,
      enabled: await chrome.action.isEnabled(other.id)
    };
  }, { type: "time-web-extension/tab-status-v1" });

  const marked = await askOtherTab();
  assert.deepEqual(marked.reply, {
    reducedUrl: `${fixture.httpsOrigin}/`,
    marking: true
  });
  assert.equal(marked.url, null);
  // An action that is enabled on the tab is what keeps Chromium from graying
  // the extension in its menu and toolbar.
  assert.equal(marked.enabled, true);

  await page.locator("#full-navigation").click();
  await titleContains(page, "Next [[");
  await page.evaluate(() => { document.title = "Stripped"; });
  const stripped = await popup.evaluate(async (request) => {
    const self = await chrome.tabs.getCurrent();
    const [other] = (await chrome.tabs.query({})).filter((tab) => tab.id !== self.id);
    return chrome.tabs.sendMessage(other.id, request);
  }, { type: "time-web-extension/tab-status-v1" });
  // The content script restores the marker almost at once; either answer is
  // truthful, but it must name only the site.
  assert.equal(stripped.reducedUrl, `${fixture.httpsOrigin}/`);

  await page.goto("chrome://version/");
  const restricted = await askOtherTab();
  assert.match(restricted.reply.error, /Receiving end does not exist/);
  assert.equal(restricted.enabled, true);

  await popup.close();
}

export async function runChromiumScenarios({ root, fixture, temporaryRoot }) {
  const extensionPath = path.join(root, "dist", "chromium");
  const context = await launch(extensionPath, path.join(temporaryRoot, "chromium-profile"));
  try {
    const pages = context.pages();
    const page = pages[0] ?? await context.newPage();
    await runFunctionalScenarios(page, fixture);
    await runVisibilityScenarios(context, page, fixture);
    await runPopupScenarios(context, page, fixture);
    await page.goto("chrome://version/");
    assert(!(await page.title()).includes("TIME_URL_V1"));
  } finally {
    await context.close();
  }

  const privateContext = await launch(
    extensionPath,
    path.join(temporaryRoot, "chromium-private-profile"),
    true
  );
  try {
    const pages = privateContext.pages();
    const page = pages[0] ?? await privateContext.newPage();
    await page.goto(`${fixture.httpOrigin}/basic`);
    await page.waitForTimeout(650);
    assert(!(await page.title()).includes("TIME_URL_V1"));
  } finally {
    await privateContext.close();
  }
}
