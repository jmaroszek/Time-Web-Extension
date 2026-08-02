import { describe, expect, it } from "vitest";

// @ts-expect-error -- build tooling is plain ESM with no type declarations.
import { compareProtocolFixture } from "../scripts/protocol-parity.mjs";

describe("shared desktop protocol", () => {
  it("matches the Time checkout when one is present", async (context) => {
    const result = await compareProtocolFixture();

    if (result.status === "absent") {
      // Skipped rather than passed, so an unverified run is visible in the
      // summary instead of hiding behind a green test. This is deliberately not
      // a failure: the extension must stay buildable and auditable on its own,
      // including for store reviewers who never have the desktop repository.
      // `npm run verify:release` refuses instead of skipping, so a release
      // cannot be cut without this comparison actually running.
      context.skip(
        "Time desktop repository not found; protocol parity unverified. "
        + `Searched: ${JSON.stringify(result.searched)}. `
        + "Set TIME_DESKTOP_REPO to check it."
      );
      return;
    }

    expect(
      result.status,
      `The shared protocol fixture differs from ${result.fixture}. `
      + "The extension and Time must ship one identical fixture; update both."
    ).toBe("matched");
  });
});
