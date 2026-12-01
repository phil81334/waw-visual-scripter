// Run against a release build on Windows, with Playwright on Node's module path.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const exe = path.resolve(process.argv[2] || path.join(root, "src-tauri/target/release/waw-visual-scripter.exe"));
const runs = path.join(root, ".local", "verification");
fs.mkdirSync(runs, { recursive: true });
const run = fs.mkdtempSync(path.join(runs, "file-picker-"));
const folder = path.join(run, "Map scripts");
fs.mkdirSync(folder);

async function launch(profile, check) {
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const child = spawn(exe, [], {
    windowsHide: true,
    env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: path.join(run, profile),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port },
  });
  await once(child, "spawn");
  const exited = once(child, "exit");
  let browser;
  try {
    const deadline = Date.now() + 20000;
    while (!browser && Date.now() < deadline && child.exitCode === null) {
      try { browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, { timeout: 1000 }); }
      catch { await delay(200); }
    }
    assert.ok(browser, "Could not connect to the packaged app's WebView2.");
    const context = browser.contexts()[0];
    const page = context.pages()[0] || await context.waitForEvent("page");
    await page.waitForFunction(() => !document.querySelector("#empty-workspace")?.hidden && document.querySelector("#graph-tab")?.getAttribute("aria-pressed") === "true");
    await check(page);
  } finally {
    try { await browser?.close(); }
    finally {
      if (child.exitCode === null) child.kill();
      await exited;
    }
  }
}

async function pick(page, action, name) {
  await page.locator("#" + action).click();
  const dialog = page.locator("#file-picker");
  const location = dialog.getByLabel("Folder", { exact: true });
  await location.fill(folder);
  await location.press("Enter");
  await page.waitForFunction(() => !document.querySelector("#picker-submit").disabled);
  await dialog.getByLabel("File name").fill(name);
  await dialog.locator("#picker-submit").click();
}

async function verify() {
  const name = "Cargo lift.wawvs";
  const documentPath = path.join(folder, name);
  const speed = page => page.getByLabel("Follow path Units/s");
  let expectedGsc;
  await launch("profile", async page => {
    await page.locator("#behaviour-tab").click();
    await page.locator("#open-starters").click();
    await page.locator('[data-filename="escalator"]').click();
    await page.locator("#use-starter").click();
    await speed(page).fill("67");
    await pick(page, "save", name);
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    const original = fs.readFileSync(documentPath, "utf8");
    await speed(page).fill("71");
    await pick(page, "save", name);
    await page.locator("#confirm-cancel").click();
    assert.equal(fs.readFileSync(documentPath, "utf8"), original);
    await page.locator("#picker-submit").click();
    await page.locator("#confirm-accept").click();
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    assert.equal(JSON.parse(fs.readFileSync(documentPath, "utf8")).steps.at(-1).steps[0].values.speed, "71");
    const lines = await page.locator("#code .code-text").allTextContents();
    expectedGsc = lines.join("\n") + "\n";
  });
  // Relaunch with the same profile. Documents must be reopened explicitly.
  await launch("profile", async page => {
    assert.equal(await page.locator("#graph-tabs [role=tab]").count(), 0);
    assert.equal(await page.locator("#open-graphs button").count(), 0);
    await pick(page, "open", name);
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    assert.equal(await speed(page).inputValue(), "71");
    await pick(page, "export", "escalator");
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    assert.deepEqual(fs.readFileSync(path.join(folder, "escalator.gsc")), Buffer.from(expectedGsc));
  });
  console.log("PASS: save, cancel overwrite, replace, restart, open from disk and exact GSC export.");
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
