import { parseEditorDocument as parseDocument } from "./graph.js";

const byId = id => document.getElementById(id);
const childPath = (folder, name) => folder.replace(/[\\/]+$/, "") + "\\" + name;

export function confirmAction(title, message, action) {
  const dialog = byId("confirmation");
  byId("confirm-title").textContent = title;
  byId("confirm-message").replaceChildren(message);
  byId("confirm-accept").textContent = action;
  dialog.returnValue = "cancel";
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "accept"), { once: true });
    dialog.showModal();
    byId("confirm-cancel").focus();
  });
}

// The embedded UI owns navigation and confirmations. Rust lists and accesses
// files only when the user chooses a folder or submits a filename.
export function pickFile(invoke, { action, suggested = "", stem, contentsForName, documentKind = "behaviour" }) {
  const opening = action === "Open";
  const script = action === "Export";
  const extension = script ? ".gsc" : ".wawvs";
  const memoryKey = "waw-visual-scripter.folder" + extension;
  const dialog = byId("file-picker");
  const controls = byId("picker-controls");
  const address = byId("picker-path");
  const filename = byId("picker-name");
  const list = byId("picker-list");
  const up = byId("picker-up");
  const submit = byId("picker-submit");
  const cancel = byId("picker-cancel");
  const status = byId("picker-status");
  let folder = "", parent = null, operation = false, active = true, revision = 0, selection = null;

  function report(message = "", error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  function button(text, onClick) {
    const node = document.createElement("button");
    node.type = "button";
    node.textContent = text;
    node.onclick = onClick;
    return node;
  }

  function enable(writing = false) {
    operation = writing;
    controls.disabled = writing;
    submit.disabled = writing || !folder;
    cancel.disabled = writing;
    up.disabled = !parent;
  }

  async function browse(path) {
    const request = ++revision;
    address.value = path;
    report("Loading folder…");
    submit.disabled = true;
    try {
      const listing = await invoke("list_folder", { folder: path, script });
      if (!active || request !== revision) return;
      if (opening && folder && path !== folder) filename.value = "";
      folder = path;
      parent = listing.parent;
      const rows = [];
      for (const name of listing.folders) {
        const row = button(name, () => browse(childPath(folder, name)));
        row.dataset.folder = "";
        row.title = "Open folder " + name;
        rows.push(row);
      }
      for (const name of listing.files) {
        const row = button(name, () => {
          filename.value = name;
          list.querySelector("[aria-current]")?.removeAttribute("aria-current");
          row.setAttribute("aria-current", "true");
          report();
        });
        row.ondblclick = () => byId("picker-file").requestSubmit();
        row.onkeydown = event => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          row.click();
          byId("picker-file").requestSubmit();
        };
        rows.push(row);
      }
      if (!rows.length) {
        const empty = document.createElement("p");
        empty.textContent = "No folders or " + extension + " files here.";
        rows.push(empty);
      }
      list.replaceChildren(...rows);
      list.scrollTop = 0;
      report();
      enable();
    } catch (error) {
      if (!active || request !== revision) return;
      folder = "";
      parent = null;
      list.replaceChildren();
      report(String(error), true);
      enable();
    }
  }

  async function finish() {
    if (operation) return;
    if (!folder || address.value !== folder) { await browse(address.value); return; }
    let name = filename.value;
    if (!name.trim()) { report("Enter a filename.", true); filename.focus(); return; }
    if (!name.includes(".")) name += extension;
    filename.value = name;
    ++revision;
    enable(true);
    report();
    try {
      let document;
      if (opening) {
        document = parseDocument(await invoke("open_document", { folder, name }));
      } else {
        const args = { folder, name, script, stem, contents: contentsForName(name, childPath(folder, name)) };
        const saved = await invoke("save_file", { ...args, overwrite: false });
        if (!saved) {
          const replace = await confirmAction("Replace file?", name + " already exists in this folder.", "Replace");
          if (!replace) return;
          await invoke("save_file", { ...args, overwrite: true });
        }
      }
      selection = { name, path: childPath(folder, name), document };
      try { localStorage.setItem(memoryKey, folder); } catch { /* The picker also works without preferences. */ }
      dialog.close();
    } catch (error) {
      report(error.message || String(error), true);
    } finally {
      enable();
      if (dialog.open) filename.focus();
    }
  }

  async function start() {
    try {
      const { home, drives } = await invoke("locations");
      if (!active) return;
      byId("picker-locations").replaceChildren(
        button("Home folder", () => browse(home)),
        ...drives.map(drive => button(drive, () => browse(drive))),
      );
      let initial = home;
      try { initial = localStorage.getItem(memoryKey) || home; } catch { /* Use Home. */ }
      if (revision === 0 && !address.value) await browse(initial);
    } catch (error) {
      if (active) report(String(error), true);
    }
  }

  byId("picker-title").textContent = script ? "Export GSC" : opening ? "Open document" : action + " " + documentKind;
  submit.textContent = action;
  list.replaceChildren();
  byId("picker-locations").replaceChildren();
  address.value = "";
  filename.value = suggested;
  report();
  enable();
  up.onclick = () => browse(parent);
  cancel.onclick = () => dialog.close();
  dialog.oncancel = event => { if (operation) event.preventDefault(); };
  byId("picker-address").onsubmit = event => { event.preventDefault(); browse(address.value); };
  byId("picker-file").onsubmit = event => { event.preventDefault(); finish(); };
  return new Promise(resolve => {
    dialog.addEventListener("close", () => { active = false; resolve(selection); }, { once: true });
    dialog.showModal();
    filename.focus();
    filename.select();
    start();
  });
}
