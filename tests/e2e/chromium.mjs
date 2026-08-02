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
    `Basic [[${fixture.httpOrigin}/basic:TIME_URL_V1]]`
  );

  await page.locator("#full-navigation").click();
  assert.equal(
    await titleContains(page, "/next:TIME_URL_V1]]"),
    `Next [[${fixture.httpOrigin}/next:TIME_URL_V1]]`
  );
  await page.goBack();
  assert.equal(
    await titleContains(page, "/basic:TIME_URL_V1]]"),
    `Basic [[${fixture.httpOrigin}/basic:TIME_URL_V1]]`
  );
  await page.goForward();
  assert.equal(
    await titleContains(page, "/next:TIME_URL_V1]]"),
    `Next [[${fixture.httpOrigin}/next:TIME_URL_V1]]`
  );

  await page.goto(`${fixture.httpOrigin}/spa`);
  await titleContains(page, "/spa:TIME_URL_V1]]");
  await page.locator("#push").click();
  const pushed = await titleContains(page, "/spa-pushed:TIME_URL_V1]]", 1_500);
  assert(!pushed.includes("token=private"));
  assert(!pushed.includes("secret"));

  await page.locator("#replace").click();
  await titleContains(page, "/spa-replaced:TIME_URL_V1]]", 1_500);

  await page.goto(`${fixture.httpOrigin}/spa`);
  const beforeQueryHash = await titleContains(page, "/spa:TIME_URL_V1]]");
  await page.locator("#query-hash").click();
  await page.waitForTimeout(650);
  assert.equal(await page.title(), beforeQueryHash);

  await page.locator("#title-change").click();
  await titleEquals(page, `Changed title [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`);
  await page.locator("#rapid-title").click();
  await titleEquals(page, `Final title [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`);
  await page.locator("#remove-marker").click();
  assert.equal(
    await page.evaluate(() => window.markerRemovalStripped),
    true,
    "Fixture did not actually strip the marker; the restore assertion would be vacuous"
  );
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Final title [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`
  );

  // A hostile terminal marker must fail closed and stay responsive. On a parser
  // whose scan cannot retire its last "[[", this spins the page's main thread
  // and every assertion below times out instead of failing cleanly.
  await page.locator("#hostile-title").click();
  await titleEquals(
    page,
    `[[not a url:TIME_URL_V1]] [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`
  );
  assert.equal(await page.evaluate(() => 1 + 1), 2, "Page main thread is blocked");

  const frame = page.frames().find((candidate) => candidate.url().endsWith("/frame.html"));
  assert(frame, "Iframe fixture did not load");
  assert.equal(await frame.title(), "Frame");

  await page.goto(`${fixture.httpOrigin}/no-title`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `[[${fixture.httpOrigin}/no-title:TIME_URL_V1]]`
  );
  await page.locator("#create-title").click();
  await titleEquals(page, `Created later [[${fixture.httpOrigin}/no-title:TIME_URL_V1]]`);

  await page.goto(`${fixture.httpsOrigin}/basic?token=private#secret`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Basic [[${fixture.httpsOrigin}/basic:TIME_URL_V1]]`
  );

  await page.goto(`${fixture.httpOrigin}/encoded%20path`);
  assert.equal(
    await titleContains(page, "TIME_URL_V1"),
    `Path fixture [[${fixture.httpOrigin}/encoded%20path:TIME_URL_V1]]`
  );

  const exactPath = `/long/${"a".repeat(4_096 - "/long/".length)}`;
  await page.goto(`${fixture.httpOrigin}${exactPath}`);
  assert(
    (await page.title()).endsWith(
      `${fixture.httpOrigin}${exactPath}:TIME_URL_V1]]`
    )
  );

  const overlongPath = `/long/${"b".repeat(4_200)}`;
  await page.goto(`${fixture.httpOrigin}${overlongPath}`);
  const boundedTitle = await titleContains(page, "TIME_URL_V1");
  const boundedCandidate = boundedTitle.slice(
    boundedTitle.lastIndexOf("[[") + "[[".length,
    -":TIME_URL_V1]]".length
  );
  assert.equal(boundedCandidate.slice(fixture.httpOrigin.length).length, 4_096);
}

async function runVisibilityScenarios(context, page, fixture) {
  await page.goto(`${fixture.httpOrigin}/spa`);
  await titleContains(page, "/spa:TIME_URL_V1]]");

  const pageCreated = context.waitForEvent("page");
  const session = await context.newCDPSession(page);
  await session.send("Target.createTarget", {
    url: `${fixture.httpOrigin}/basic`,
    background: false,
    forTab: true
  });
  const secondPage = await pageCreated;
  await secondPage.bringToFront();
  await titleContains(secondPage, "/basic:TIME_URL_V1]]");
  const visibilityState = await page.evaluate(() => document.visibilityState);
  await page.evaluate(() => window.scheduleHiddenPathChange());
  await secondPage.waitForTimeout(700);
  const hiddenTitle = await page.title();
  if (visibilityState === "hidden") {
    assert(hiddenTitle.endsWith("/spa:TIME_URL_V1]]"), `Hidden tab polled continuously: ${hiddenTitle}`);
  } else {
    console.warn("Chromium automation kept both targets visible; hidden-tab timing remains a manual release smoke gate.");
  }

  await page.bringToFront();
  await titleContains(page, "/hidden-path:TIME_URL_V1]]", 750);
  await secondPage.close();
}

export async function runChromiumScenarios({ root, fixture, temporaryRoot }) {
  const extensionPath = path.join(root, "dist", "chromium");
  const context = await launch(extensionPath, path.join(temporaryRoot, "chromium-profile"));
  try {
    const pages = context.pages();
    const page = pages[0] ?? await context.newPage();
    await runFunctionalScenarios(page, fixture);
    await runVisibilityScenarios(context, page, fixture);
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
