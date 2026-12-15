// The extension and the Time desktop app parse one shared marker grammar, but
// they live in separate repositories and each keeps its own copy of the
// conformance fixture. Both copies are checked against their own parser, so a
// check confined to one repository can only prove self-consistency: editing a
// fixture and its own expectations together leaves both suites green while the
// two products disagree. Comparing the copies is the only check that observes
// both sides at once.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const EXTENSION_FIXTURE = path.join(root, "tests", "fixtures", "protocol.json");
// Where Time keeps its copy. contracts/ since the Python tracker was deleted;
// the older place is still searched so a Time checkout from before then matches.
export const DESKTOP_FIXTURE_RELATIVES = [
  path.join("contracts", "browser_title_protocol.json"),
  path.join("tracker", "tests", "fixtures", "browser_title_protocol.json"),
];

// Set TIME_DESKTOP_REPO to check a Time checkout that is not beside this one.
const DEFAULT_SIBLINGS = ["Time", "time"];

async function readIfPresent(file) {
  try {
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

/** Locate the Time desktop repository, or null when it is not on this machine. */
export async function findDesktopFixture() {
  const configured = process.env.TIME_DESKTOP_REPO;
  const candidates = configured
    ? [path.resolve(configured)]
    : DEFAULT_SIBLINGS.map((name) => path.resolve(root, "..", name));

  for (const repository of candidates) {
    for (const relative of DESKTOP_FIXTURE_RELATIVES) {
      const fixture = path.join(repository, relative);
      const contents = await readIfPresent(fixture);
      if (contents !== null) return { repository, fixture, contents };
    }
  }
  return null;
}

/**
 * Compare the shared protocol fixture against the Time checkout.
 *
 * Returns a result rather than throwing so callers choose the severity: the
 * ordinary test run skips when Time is absent, while the release gate refuses.
 */
export async function compareProtocolFixture() {
  const ours = await readFile(EXTENSION_FIXTURE, "utf8");
  const desktop = await findDesktopFixture();
  if (desktop === null) {
    return { status: "absent", searched: process.env.TIME_DESKTOP_REPO ?? DEFAULT_SIBLINGS };
  }
  if (desktop.contents !== ours) {
    return { status: "drifted", repository: desktop.repository, fixture: desktop.fixture };
  }
  return { status: "matched", repository: desktop.repository, fixture: desktop.fixture };
}
