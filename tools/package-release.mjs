import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { name, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const tag = "v" + version;
const release = join(root, "release", tag);
const assets = join(root, ".local", "release-artifacts", tag);
const target = resolve(root, process.env.CARGO_TARGET_DIR || "src-tauri/target");
const exe = name + ".exe";
const source = name + "-source-" + tag + ".zip";
const notices = "THIRD-PARTY-NOTICES.txt";
const built = join(target, "release", exe);
const digest = file => createHash("sha256").update(readFileSync(file)).digest("hex");

// Keep the source download reproducible from an extracted checkout as well as Git.
const sourceInputs = [
  ".gitattributes", ".gitignore", "ATTRIBUTION.md", "LICENCE", "README.md", notices,
  "package.json", "package-lock.json", "images", "ui", "test", "tools",
  "src-tauri/build.rs", "src-tauri/Cargo.lock", "src-tauri/Cargo.toml",
  "src-tauri/tauri.conf.json", "src-tauri/icons", "src-tauri/src",
];

function archive() {
  if (!existsSync(built)) throw Error("Build the release executable first: " + built);
  const destination = join(release, exe);
  const record = join(release, "release-info.md");
  // A prepared release has a local record before the GitHub release goes live.
  const archived = existsSync(record) && !/^- Published: Pending\.\r?$/m.test(readFileSync(record, "utf8"));
  if (existsSync(destination) && archived) {
    if (digest(destination) !== digest(built)) {
      throw Error(tag + " is archived. Choose a new version to package the changed executable under release/.");
    }
    console.log("Verified archived executable: " + destination);
    return;
  }
  const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
  const manifest = readFileSync(join(root, "src-tauri/Cargo.toml"), "utf8");
  const markup = readFileSync(join(root, "ui/index.html"), "utf8");
  if (config.version !== version || manifest.match(/^version\s*=\s*"([^"]+)"/m)?.[1] !== version ||
      !markup.includes('id="app-version">' + tag + '<')) {
    throw Error("Align the package, Cargo, Tauri and displayed versions before packaging.");
  }
  mkdirSync(release, { recursive: true });
  mkdirSync(assets, { recursive: true });
  const stage = mkdtempSync(join(assets, "pack-"));
  const zip = join(stage, source);
  const sums = join(stage, "SHA256SUMS.txt");
  const stagedExe = join(stage, exe);
  try {
    execFileSync("tar.exe", ["-acf", zip, "--exclude", "__pycache__", "--exclude", "*.pyc",
      "--exclude", "AGENTS.md", "--exclude", ".agents", "--exclude", ".codex", ...sourceInputs], { cwd: root });
    writeFileSync(sums, digest(built) + "  " + exe + "\n" + digest(zip) + "  " + source + "\n" +
      digest(join(root, notices)) + "  " + notices + "\n");
    copyFileSync(built, stagedExe, constants.COPYFILE_EXCL);
    renameSync(stagedExe, destination);
    copyFileSync(join(root, notices), join(assets, notices));
    renameSync(zip, join(assets, source));
    renameSync(sums, join(assets, "SHA256SUMS.txt"));
  } finally {
    for (const file of [zip, sums, stagedExe]) if (existsSync(file)) unlinkSync(file);
    rmdirSync(stage);
  }
  console.log("Packaged " + join(release, exe) + "\nSource and checksums: " + assets);
}

archive();
