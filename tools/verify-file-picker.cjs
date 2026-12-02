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
  await launch("profile", async page => {
    await page.locator("#behaviour-tab").click();
    assert.equal(await page.locator("#new-canvas").textContent(), "New behaviour");
    await page.locator("#open-starters").click();
    await page.locator('[data-filename="escalator"]').click();
    await page.locator("#use-starter").click();
    await speed(page).fill("67");
    await pick(page, "save", name);
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    const original = fs.readFileSync(documentPath, "utf8");
    await speed(page).fill("71");
    await pick(page, "save-as", name);
    await page.locator("#confirm-cancel").click();
    assert.equal(fs.readFileSync(documentPath, "utf8"), original);
    await page.locator("#picker-submit").click();
    await page.locator("#confirm-accept").click();
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    assert.equal(JSON.parse(fs.readFileSync(documentPath, "utf8")).steps.at(-1).steps[0].values.speed, "71");
  });
  // Relaunch with the same profile. Documents must be reopened explicitly.
  await launch("profile", async page => {
    assert.equal(await page.locator("#graph-tabs [role=tab]").count(), 0);
    assert.equal(await page.locator("#open-graphs button").count(), 0);
    await pick(page, "open", name);
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    await speed(page).waitFor();
    assert.equal(await speed(page).inputValue(), "71");
    assert.equal(await page.locator("#open-graphs .close-graph-tab").count(), 0);
    assert.equal(await page.locator("#graph-tabs .close-graph-tab").count(), 1);
    await speed(page).fill("73");
    await page.locator("#save").click();
    await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Saved "));
    assert.equal(await page.locator("#file-picker").isHidden(), true);
    assert.equal(await page.locator("#confirmation").isHidden(), true);
    assert.equal(JSON.parse(fs.readFileSync(documentPath, "utf8")).steps.at(-1).steps[0].values.speed, "73");
    const expectedGsc = (await page.locator("#code .code-text").allTextContents()).join("\n") + "\n";
    await pick(page, "export", "escalator");
    await page.locator("#file-picker").waitFor({ state: "hidden" });
    assert.deepEqual(fs.readFileSync(path.join(folder, "escalator.gsc")), Buffer.from(expectedGsc));
  });
  console.log("PASS: behaviour tab-only close, Save As confirmation, direct Save after reopen and exact GSC export.");
}

async function verifyGraphFirstSave() {
  const name = "Array append.wawvs";
  await launch("graph-profile", async page => {
    const click = id => page.locator("#" + id).click();
    const button = label => page.getByRole("button", { name: label, exact: true });
    const title = () => page.locator("#title").inputValue();
    const pickerClosed = () => page.locator("#file-picker").waitFor({ state: "hidden" });
    const fromDisk = file => JSON.parse(fs.readFileSync(path.join(folder, file), "utf8"));

    await click("new");
    await page.locator("#catalog").getByText("Wait", { exact: true }).click();
    await button("Main Next output").evaluate(node => node.click());
    await button("Wait Run input").evaluate(node => node.click());
    await pick(page, "save", "Array append");
    await pickerClosed();
    assert.equal(await title(), "Array append");
    assert.equal(await page.getByRole("tab", { name: "Array append", exact: true }).count(), 1);
    assert.equal(await page.locator("#open-graphs").getByText("Array append", { exact: true }).count(), 1);
    assert.equal(fromDisk(name).title, "Array append");
    assert.equal(fromDisk(name).filename, "array_append");
    await page.locator("#graph-view").press("Control+z");
    assert.equal(await title(), "Array append");
    await page.locator("#graph-view").press("Control+y");
    await button("Close Array append tab").click();
    await pick(page, "open", name);
    await pickerClosed();
    await page.getByRole("tab", { name: "Array append", exact: true, selected: true }).waitFor();
    assert.equal(await title(), "Array append");
    await page.locator("#title").fill("Array append renamed");
    await page.locator("#title").press("Control+s");
    await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Saved "));
    assert.equal(await page.locator("#file-picker").isHidden(), true);
    assert.equal(fromDisk(name).title, "Array append renamed");
    const expected = (await page.locator("#code .code-text").allTextContents()).join("\n") + "\n";
    assert.match(expected, /array_append::main/);
    await pick(page, "export", "array_append.gsc");
    await pickerClosed();
    assert.equal(fs.readFileSync(path.join(folder, "array_append.gsc"), "utf8"), expected);

    await click("new");
    await page.locator("#title").fill("My custom title");
    await page.locator(".setup summary").click();
    await page.locator("#filename").fill("custom_script");
    await pick(page, "save", "Different file name.wawvs");
    await pickerClosed();
    const named = fromDisk("Different file name.wawvs");
    assert.equal(named.title, "My custom title");
    assert.equal(named.filename, "custom_script");
    await pick(page, "save-as", name);
    await page.locator("#picker-status").filter({ hasText: "This file is open in another tab." }).waitFor();
    await click("picker-cancel");
    assert.equal(fromDisk(name).title, "Array append renamed");

    await click("open-starters");
    await page.locator('[data-filename="count_group"]').click();
    await click("use-starter");
    await button("Open count_group graph").evaluate(node => node.click());
    await page.getByRole("tab", { name: "count_group", exact: true, selected: true }).waitFor();
    const callable = (await page.locator("#code .code-text").allTextContents()).join("\n") + "\n";
    const setupCall = "result = maps\\count_group::main(items);";
    assert.ok(callable.includes(setupCall));
    await pick(page, "export", "group_size.gsc");
    await pickerClosed();
    assert.equal(fs.readFileSync(path.join(folder, "group_size.gsc"), "utf8"),
      callable.replace(setupCall, "result = maps\\group_size::main(items);"));
  });
  console.log("PASS: graph naming, direct Save, Save As protection and renamed exports with arguments.");
}

verify().then(verifyGraphFirstSave).catch(error => { console.error(error); process.exitCode = 1; });
