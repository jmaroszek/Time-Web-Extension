import { build } from "esbuild";
import {
  cp,
  mkdir,
  readFile,
  rm,
  writeFile
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distRoot = path.join(root, "dist");
const generatedTargets = [
  path.join(distRoot, "chromium"),
  path.join(distRoot, "firefox")
];

function assertGeneratedTarget(target) {
  const resolved = path.resolve(target);
  if (path.dirname(resolved) !== distRoot) {
    throw new Error(`Refusing to replace unexpected directory: ${resolved}`);
  }
}

for (const target of generatedTargets) {
  assertGeneratedTarget(target);
  await rm(target, { recursive: true, force: true });
  await mkdir(path.join(target, "icons"), { recursive: true });
}

const temporaryOutput = path.join(distRoot, "content.js");
await build({
  absWorkingDir: root,
  entryPoints: ["./src/content.ts"],
  outfile: "dist/content.js",
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["chrome120", "firefox128"],
  sourcemap: false,
  minify: false,
  legalComments: "none",
  charset: "utf8",
  treeShaking: true
});

const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const releaseMetadata = JSON.parse(
  await readFile(path.join(root, "release", "metadata.json"), "utf8")
);

for (const browser of ["chromium", "firefox"]) {
  const target = path.join(distRoot, browser);
  const manifest = JSON.parse(
    await readFile(path.join(root, "manifests", `${browser}.json`), "utf8")
  );
  manifest.version = packageJson.version;

  if (browser === "firefox") {
    manifest.browser_specific_settings.gecko.id = releaseMetadata.firefoxExtensionId;
  }

  await writeFile(
    path.join(target, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );
  await cp(temporaryOutput, path.join(target, "content.js"));

  for (const size of [16, 32, 48, 128]) {
    await cp(
      path.join(root, "icons", `icon-${size}.png`),
      path.join(target, "icons", `icon-${size}.png`)
    );
  }
}

await rm(temporaryOutput, { force: true });
console.log("Built dist/chromium and dist/firefox from one content script.");
