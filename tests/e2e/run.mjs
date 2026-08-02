import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  Browser,
  Builder,
  By,
  until
} from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

import { startFixtureServers } from "./site.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const browser = process.argv[2];
const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

function findInstalled(candidates) {
  return candidates.find((candidate) => existsSync(candidate));
}

function firefoxPath() {
  return findInstalled([
    process.env.TIME_TEST_FIREFOX,
    "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
    "C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe"
  ].filter(Boolean));
}

async function createFirefoxDriver(xpi, executable, privateWindow = false) {
  const options = new firefox.Options().setBinary(executable);
  if (privateWindow) options.addArguments("-private-window");
  const driver = await new Builder()
    .forBrowser(Browser.FIREFOX)
    .setFirefoxOptions(options)
    .setCapability("acceptInsecureCerts", true)
    .build();
  await driver.installAddon(xpi, true);
  return driver;
}

async function titleContains(driver, expected, timeout = 2_000) {
  try {
    await driver.wait(until.titleContains(expected), timeout);
  } catch (error) {
    const [title, url] = await Promise.all([driver.getTitle(), driver.getCurrentUrl()]);
    throw new Error(
      `Timed out waiting for title to contain ${JSON.stringify(expected)}; `
      + `current title=${JSON.stringify(title)}, url=${JSON.stringify(url)}`,
      { cause: error }
    );
  }
  return driver.getTitle();
}

async function titleEquals(driver, expected, timeout = 2_000) {
  await driver.wait(until.titleIs(expected), timeout);
  return driver.getTitle();
}

async function runSharedScenarios(driver, fixture) {
  await driver.get(`${fixture.httpOrigin}/basic?token=private#secret`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Basic [[${fixture.httpOrigin}/basic:TIME_URL_V1]]`
  );

  await driver.findElement(By.id("full-navigation")).click();
  assert.equal(
    await titleContains(driver, "/next:TIME_URL_V1]]"),
    `Next [[${fixture.httpOrigin}/next:TIME_URL_V1]]`
  );
  await driver.navigate().back();
  assert.equal(
    await titleContains(driver, "/basic:TIME_URL_V1]]"),
    `Basic [[${fixture.httpOrigin}/basic:TIME_URL_V1]]`
  );
  await driver.navigate().forward();
  assert.equal(
    await titleContains(driver, "/next:TIME_URL_V1]]"),
    `Next [[${fixture.httpOrigin}/next:TIME_URL_V1]]`
  );

  await driver.get(`${fixture.httpOrigin}/spa`);
  await titleContains(driver, "/spa:TIME_URL_V1]]");
  await driver.findElement(By.id("push")).click();
  const pushed = await titleContains(driver, "/spa-pushed:TIME_URL_V1]]", 1_500);
  assert(!pushed.includes("token=private"));
  assert(!pushed.includes("secret"));

  await driver.findElement(By.id("replace")).click();
  await titleContains(driver, "/spa-replaced:TIME_URL_V1]]", 1_500);

  await driver.get(`${fixture.httpOrigin}/spa`);
  const beforeQueryHash = await titleContains(driver, "/spa:TIME_URL_V1]]");
  await driver.findElement(By.id("query-hash")).click();
  await new Promise((resolve) => setTimeout(resolve, 650));
  assert.equal(await driver.getTitle(), beforeQueryHash);

  await driver.findElement(By.id("title-change")).click();
  await titleEquals(driver, `Changed title [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`);
  await driver.findElement(By.id("rapid-title")).click();
  await titleEquals(driver, `Final title [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`);
  await driver.findElement(By.id("remove-marker")).click();
  assert.equal(
    await driver.executeScript("return window.markerRemovalStripped"),
    true,
    "Fixture did not actually strip the marker; the restore assertion would be vacuous"
  );
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Final title [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`
  );

  // A hostile terminal marker must fail closed and stay responsive. On a parser
  // whose scan cannot retire its last "[[", this spins the page's main thread
  // and every assertion below times out instead of failing cleanly.
  await driver.findElement(By.id("hostile-title")).click();
  await titleEquals(
    driver,
    `[[not a url:TIME_URL_V1]] [[${fixture.httpOrigin}/spa:TIME_URL_V1]]`
  );
  assert.equal(await driver.executeScript("return 1 + 1"), 2, "Page main thread is blocked");

  const frame = await driver.findElement(By.id("child-frame"));
  await driver.switchTo().frame(frame);
  assert.equal(await driver.executeScript("return document.title"), "Frame");
  await driver.switchTo().defaultContent();

  await driver.get(`${fixture.httpOrigin}/no-title`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `[[${fixture.httpOrigin}/no-title:TIME_URL_V1]]`
  );
  await driver.findElement(By.id("create-title")).click();
  await titleEquals(driver, `Created later [[${fixture.httpOrigin}/no-title:TIME_URL_V1]]`);

  await driver.get(`${fixture.httpsOrigin}/basic?token=private#secret`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Basic [[${fixture.httpsOrigin}/basic:TIME_URL_V1]]`
  );

  await driver.get(`${fixture.httpOrigin}/encoded%20path`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Path fixture [[${fixture.httpOrigin}/encoded%20path:TIME_URL_V1]]`
  );

  const exactPath = `/long/${"a".repeat(4_096 - "/long/".length)}`;
  await driver.get(`${fixture.httpOrigin}${exactPath}`);
  assert((await driver.getTitle()).endsWith(`${fixture.httpOrigin}${exactPath}:TIME_URL_V1]]`));

  const overlongPath = `/long/${"b".repeat(4_200)}`;
  await driver.get(`${fixture.httpOrigin}${overlongPath}`);
  const boundedTitle = await titleContains(driver, "TIME_URL_V1");
  const boundedCandidate = boundedTitle.slice(
    boundedTitle.lastIndexOf("[[") + "[[".length,
    -":TIME_URL_V1]]".length
  );
  assert.equal(boundedCandidate.slice(fixture.httpOrigin.length).length, 4_096);
}

const fixture = await startFixtureServers();
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "time-extension-e2e-"));
let driver;
try {
  if (browser === "chrome") {
    const { runChromiumScenarios } = await import("./chromium.mjs");
    await runChromiumScenarios({ root, fixture, temporaryRoot });
  } else if (browser === "firefox") {
    const executable = firefoxPath();
    if (!executable) throw new Error("Firefox is not installed; set TIME_TEST_FIREFOX to its executable.");
    const xpi = path.join(temporaryRoot, "time-website-integration.xpi");
    await copyFile(
      path.join(
        root,
        "artifacts",
        `time-website-integration-${packageJson.version}-firefox.zip`
      ),
      xpi
    );
    driver = await createFirefoxDriver(xpi, executable);
    await runSharedScenarios(driver, fixture);

    // Current Firefox refuses WebDriver navigation to every about: page except
    // about:blank, so the privileged-page check cannot use about:addons here.
    // about:blank still proves the content script does not attach outside the
    // http/https matches, and a local file additionally covers the separate
    // "MUST NOT run on local files" requirement that no other scenario reaches.
    await driver.get("about:blank");
    assert(!(await driver.getTitle()).includes("TIME_URL_V1"));

    const localFile = path.join(temporaryRoot, "local-file-fixture.html");
    await writeFile(localFile, "<!doctype html><title>Local file fixture</title>", "utf8");
    await driver.get(pathToFileURL(localFile).href);
    assert.equal(await driver.getTitle(), "Local file fixture");

    await driver.quit();
    driver = await createFirefoxDriver(xpi, executable, true);
    await driver.get(`${fixture.httpOrigin}/basic`);
    assert(!(await driver.getTitle()).includes("TIME_URL_V1"));
  } else {
    throw new Error("Usage: node tests/e2e/run.mjs <chrome|firefox>");
  }

  const unexpectedRequests = fixture.requests.filter(({ pathname }) => ![
    "/basic",
    "/next",
    "/spa",
    "/frame.html",
    "/no-title",
    "/encoded%20path",
    "/favicon.ico"
  ].includes(pathname) && !pathname.startsWith("/long/"));
  assert.deepEqual(unexpectedRequests, []);
  console.log(`${browser} extension scenarios passed.`);
} finally {
  if (driver) await driver.quit().catch(() => undefined);
  await fixture.close();
  await rm(temporaryRoot, { recursive: true, force: true });
}
