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

// Firefox gives each install a random internal UUID; fixing it in advance is
// the only way WebDriver can open the extension's own popup document.
const FIREFOX_EXTENSION_UUID = "3d5c0a4e-6c1f-4f61-9d39-2b8f0c7e1a55";

async function createFirefoxDriver(xpi, executable, privateWindow = false) {
  const manifest = JSON.parse(await readFile(path.join(root, "dist", "firefox", "manifest.json"), "utf8"));
  const options = new firefox.Options()
    .setBinary(executable)
    .setPreference(
      "extensions.webextensions.uuids",
      JSON.stringify({ [manifest.browser_specific_settings.gecko.id]: FIREFOX_EXTENSION_UUID })
    );
  if (privateWindow) options.addArguments("-private-window");
  const driver = await new Builder()
    .forBrowser(Browser.FIREFOX)
    .setFirefoxOptions(options)
    // WebDriver refuses to navigate to moz-extension: pages, so the popup
    // scenario opens its tab from the browser's own (chrome) context, which
    // geckodriver allows only when started with this flag.
    .setFirefoxService(new firefox.ServiceBuilder().addArguments("--allow-system-access"))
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
    `Basic [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  await driver.findElement(By.id("full-navigation")).click();
  assert.equal(
    await titleContains(driver, "Next [["),
    `Next [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  await driver.navigate().back();
  assert.equal(
    await titleContains(driver, "Basic [["),
    `Basic [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  await driver.navigate().forward();
  assert.equal(
    await titleContains(driver, "Next [["),
    `Next [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  await driver.get(`${fixture.httpOrigin}/spa`);
  await titleContains(driver, "SPA [[");
  // History changes move the path, never the site, so the marker must not move.
  const spaTitle = `SPA [[${fixture.httpOrigin}/:TIME_URL_V1]]`;
  assert.equal(await driver.getTitle(), spaTitle);
  await driver.findElement(By.id("push")).click();
  await new Promise((resolve) => setTimeout(resolve, 650));
  assert.equal(await driver.getTitle(), spaTitle);

  await driver.findElement(By.id("replace")).click();
  await new Promise((resolve) => setTimeout(resolve, 650));
  assert.equal(await driver.getTitle(), spaTitle);

  await driver.get(`${fixture.httpOrigin}/spa`);
  const beforeQueryHash = await titleContains(driver, "SPA [[");
  await driver.findElement(By.id("query-hash")).click();
  await new Promise((resolve) => setTimeout(resolve, 650));
  assert.equal(await driver.getTitle(), beforeQueryHash);

  await driver.findElement(By.id("title-change")).click();
  await titleEquals(driver, `Changed title [[${fixture.httpOrigin}/:TIME_URL_V1]]`);
  await driver.findElement(By.id("rapid-title")).click();
  await titleEquals(driver, `Final title [[${fixture.httpOrigin}/:TIME_URL_V1]]`);
  await driver.findElement(By.id("remove-marker")).click();
  assert.equal(
    await driver.executeScript("return window.markerRemovalStripped"),
    true,
    "Fixture did not actually strip the marker; the restore assertion would be vacuous"
  );
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Final title [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  // A hostile terminal marker must fail closed and stay responsive. On a parser
  // whose scan cannot retire its last "[[", this spins the page's main thread
  // and every assertion below times out instead of failing cleanly.
  await driver.findElement(By.id("hostile-title")).click();
  await titleEquals(
    driver,
    `[[not a url:TIME_URL_V1]] [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  assert.equal(await driver.executeScript("return 1 + 1"), 2, "Page main thread is blocked");

  const frame = await driver.findElement(By.id("child-frame"));
  await driver.switchTo().frame(frame);
  assert.equal(await driver.executeScript("return document.title"), "Frame");
  await driver.switchTo().defaultContent();

  await driver.get(`${fixture.httpOrigin}/no-title`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `[[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
  await driver.findElement(By.id("create-title")).click();
  await titleEquals(driver, `Created later [[${fixture.httpOrigin}/:TIME_URL_V1]]`);

  await driver.get(`${fixture.httpsOrigin}/basic?token=private#secret`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Basic [[${fixture.httpsOrigin}/:TIME_URL_V1]]`
  );

  await driver.get(`${fixture.httpOrigin}/encoded%20path`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Path fixture [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );

  // A path of any length still yields the bare origin.
  await driver.get(`${fixture.httpOrigin}/long/${"b".repeat(4_200)}`);
  assert.equal(
    await titleContains(driver, "TIME_URL_V1"),
    `Path fixture [[${fixture.httpOrigin}/:TIME_URL_V1]]`
  );
}

// Mirrors the Chromium popup scenario: the popup document in a tab of its own
// shows the restricted-page text, and asks the site tab what the toolbar popup
// would ask it.
async function runFirefoxPopupScenarios(driver, fixture) {
  await driver.get(`${fixture.httpsOrigin}/basic?token=private#secret`);
  await titleContains(driver, "Basic [[");
  const siteHandle = await driver.getWindowHandle();

  // Firefox lists an extension without an action as a plain panel row whose
  // button is disabled (drawn at half opacity) whenever it already has access
  // to the site. With an action it gets a toolbar widget instead. Read the
  // real Extensions panel to prove the row is not the grayed one.
  const manifest = JSON.parse(await readFile(path.join(root, "dist", "firefox", "manifest.json"), "utf8"));
  await driver.setContext(firefox.Context.CHROME);
  const panelRow = await driver.executeAsyncScript(`
    const [extensionId, done] = arguments;
    const panel = gUnifiedExtensions.panel;
    panel.addEventListener("popupshown", () => {
      const item = [...panel.querySelectorAll(".unified-extensions-item")]
        .find((row) => row.querySelector("[data-extensionid]")?.dataset.extensionid === extensionId
          || row.getAttribute("extension-id") === extensionId);
      const button = item?.querySelector(".unified-extensions-item-action-button");
      const result = item ? {
        element: item.localName,
        disabled: button.disabled === true || button.hasAttribute("disabled"),
        opacity: getComputedStyle(button).opacity
      } : null;
      panel.hidePopup();
      done(result);
    }, { once: true });
    window.focus();
    gUnifiedExtensions.togglePanel();
  `, manifest.browser_specific_settings.gecko.id);
  await driver.setContext(firefox.Context.CONTENT);
  assert.deepEqual(panelRow, { element: "toolbaritem", disabled: false, opacity: "1" });

  const handlesBefore = await driver.getAllWindowHandles();
  await driver.setContext(firefox.Context.CHROME);
  await driver.executeScript(`
    gBrowser.selectedTab = gBrowser.addTab(arguments[0], {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()
    });
  `, `moz-extension://${FIREFOX_EXTENSION_UUID}/popup.html`);
  await driver.setContext(firefox.Context.CONTENT);
  let popupHandle;
  await driver.wait(async () => {
    popupHandle = (await driver.getAllWindowHandles()).find((handle) => !handlesBefore.includes(handle));
    return popupHandle !== undefined;
  }, 2_000);
  await driver.switchTo().window(popupHandle);
  await driver.wait(async () => (await driver.getCurrentUrl()).endsWith("/popup.html"), 2_000);
  await driver.wait(async () => (
    await driver.executeScript("return document.getElementById('status').dataset.state")
  ) !== "checking", 2_000);
  assert.equal(
    await driver.executeScript("return document.getElementById('status').dataset.state"),
    "unreachable"
  );
  assert.equal(
    await driver.findElement(By.css("h1")).getText(),
    "Time can’t see this tab"
  );

  const reply = await driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    chrome.tabs.getCurrent((self) => {
      chrome.tabs.query({}, (tabs) => {
        const other = tabs.find((tab) => tab.id !== self.id);
        chrome.tabs.sendMessage(other.id, { type: "time-web-extension/tab-status-v1" }, (answer) => {
          const lastError = chrome.runtime.lastError;
          done({
            answer: answer ?? null,
            error: lastError?.message ?? null,
            // Firefox leaves null here after a call that worked, where Chrome
            // leaves undefined; the popup must read both as success.
            noErrorValue: lastError === null ? "null" : typeof lastError
          });
        });
      });
    });
  `);
  assert.deepEqual(reply, {
    answer: { reducedUrl: `${fixture.httpsOrigin}/`, marking: true },
    error: null,
    noErrorValue: "null"
  });

  await driver.close();
  await driver.switchTo().window(siteHandle);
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
    const xpi = path.join(temporaryRoot, "time-web-extension.xpi");
    await copyFile(
      path.join(
        root,
        "artifacts",
        `time-web-extension-${packageJson.version}-firefox.zip`
      ),
      xpi
    );
    driver = await createFirefoxDriver(xpi, executable);
    await runSharedScenarios(driver, fixture);
    await runFirefoxPopupScenarios(driver, fixture);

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
