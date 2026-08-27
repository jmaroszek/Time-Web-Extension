import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artifactsRoot = path.join(root, "artifacts");
const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function collectFiles(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await collectFiles(absolute, relative));
    else files.push({ name: relative, data: await readFile(absolute) });
  }
  return files.sort((left, right) => left.name.localeCompare(right.name));
}

async function collectSourceFiles() {
  const files = [];
  // The Firefox source archive is assembled from this explicit list rather than
  // from the working tree, so a new top-level document reaches reviewers only
  // once it is added here.
  const rootFiles = [
    ".npmrc",
    "LICENSE.md",
    "PRIVACY.md",
    "README.md",
    "SOURCE_REVIEW.md",
    "package-lock.json",
    "package.json",
    "tsconfig.json",
    "vitest.config.ts"
  ];
  const sourceDirectories = ["icons", "manifests", "release", "scripts", "src", "tests"];

  for (const name of rootFiles) {
    files.push({ name, data: await readFile(path.join(root, name)) });
  }
  for (const directory of sourceDirectories) {
    files.push(...await collectFiles(path.join(root, directory), directory));
  }
  return files.sort((left, right) => left.name.localeCompare(right.name));
}

function createStoredZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const checksum = crc32(file.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x0021, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, file.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + file.data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function git(command) {
  try {
    return execFileSync(
      "git",
      ["-c", `safe.directory=${root}`, ...command],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
  } catch {
    return null;
  }
}

await mkdir(artifactsRoot, { recursive: true });
const generatedArtifacts = [];
for (const browser of ["chromium", "firefox"]) {
  const filename = `time-web-extension-${packageJson.version}-${browser}.zip`;
  const output = path.join(artifactsRoot, filename);
  await rm(output, { force: true });
  const archive = createStoredZip(await collectFiles(path.join(root, "dist", browser)));
  await writeFile(output, archive);
  generatedArtifacts.push({
    browser,
    filename,
    sha256: createHash("sha256").update(archive).digest("hex")
  });
}

const sourceFilename = `time-web-extension-${packageJson.version}-source.zip`;
const sourceOutput = path.join(artifactsRoot, sourceFilename);
await rm(sourceOutput, { force: true });
const sourceArchive = createStoredZip(await collectSourceFiles());
await writeFile(sourceOutput, sourceArchive);
const sourceArtifact = {
  filename: sourceFilename,
  sha256: createHash("sha256").update(sourceArchive).digest("hex")
};

const revision = git(["rev-parse", "HEAD"]);
const status = git(["status", "--porcelain"]);
const releaseManifest = {
  version: packageJson.version,
  sourceRevision: revision,
  sourceDirty: status === null || status.length > 0,
  artifacts: generatedArtifacts,
  source: sourceArtifact
};
await writeFile(
  path.join(artifactsRoot, "release-manifest.json"),
  `${JSON.stringify(releaseManifest, null, 2)}\n`,
  "utf8"
);

for (const artifact of generatedArtifacts) {
  console.log(`${artifact.sha256}  ${artifact.filename}`);
}
console.log(`${sourceArtifact.sha256}  ${sourceArtifact.filename}`);
