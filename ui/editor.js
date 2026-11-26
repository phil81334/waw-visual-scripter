import { accepts, blocks, chatterStates, gameModes, groups, makeStep, newDocument, parseDocument, perkIds, referenceKinds, supportsMode, teamNames, valueFormats } from "./blocks.js";
import { compile } from "./compiler.js";
import { confirmAction, pickFile } from "./file-picker.js";
import { highlightGscLine } from "./gsc-highlight.js";
import { enablePaneResizing, enableSetupResizing } from "./splitter.js";
import { enableReference } from "./reference.js";

const $ = id => document.getElementById(id);
const draftKey = "waw-visual-scripter.draft.v1";
const invoke = window.__TAURI__?.core.invoke;
const starterGroups = [...$("starter").querySelectorAll("optgroup")];
const starters = [...$("starter").options].filter(option => option.value).map(option => ({
  filename: option.value, title: option.text, section: option.parentElement.label,
  modes: option.closest("[data-shared]") ? gameModes : [option.parentElement.dataset.mode ?? "Zombies"],
}));
let displayedMode;
const history = [], future = [];
let doc, result, selected = null, position = { parent: null, after: null };
let dirty = false, busy = false, fieldSession = null;
let behaviourFilename = "";
const example = await fetch("./examples/escalator.wawvs").then(r => {
  if (!r.ok) throw Error("Could not load the bundled example.");
  return r.text();
});
let startupMessage = "";
try {
  const stored = localStorage.getItem(draftKey);
  const draft = stored && JSON.parse(stored);
  // Earlier builds stored just the document, without its saved state.
  doc = parseDocument(draft?.document ? JSON.stringify(draft.document) : stored || example);
  dirty = draft?.document ? draft.dirty !== false : !!stored;
  if (typeof draft?.behaviourFilename === "string") behaviourFilename = draft.behaviourFilename;
} catch {
  doc = parseDocument(example);
  startupMessage = "The previous draft could not be opened. Showing the example.";
}

function el(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = value;
  return node;
}

function button(label, title, action) {
  const b = el("button", "", label);
  b.type = "button";
  b.title = title;
  b.setAttribute("aria-label", title);
  b.addEventListener("click", action);
  return b;
}

function find(id, steps = doc.steps, parent = null) {
  for (const [index, node] of steps.entries()) {
    if (node.id === id) return { node, index, steps, parent };
    if (node.steps) {
      const found = find(id, node.steps, node.id);
      if (found) return found;
    }
  }
}

function checkpoint() {
  history.push(JSON.stringify(doc));
  if (history.length > 80) history.shift();
  future.length = 0;
}

function storeDraft(hasChanges = true) {
  dirty = hasChanges;
  try {
    localStorage.setItem(draftKey, JSON.stringify({ document: doc, dirty, behaviourFilename }));
  } catch {
    $("status").textContent = "Draft storage is unavailable. Use Save as to keep your work.";
  }
}

function edit(action) {
  checkpoint();
  action();
  fieldSession = null;
  refresh();
  storeDraft();
}

function renderLibrary() {
  const query = $("search").value.trim().toLowerCase();
  const nav = $("catalog");
  const collapsed = new Set([...nav.querySelectorAll("details:not([open])")].map(d => d.dataset.category));
  const items = [];
  for (const [category, [symbol, colour]] of Object.entries(groups)) {
    const entries = Object.entries(blocks).filter(([type, b]) => supportsMode(type, doc.mode)
      && b.category === category && (b.label + " " + category).toLowerCase().includes(query));
    if (!entries.length) continue;
    const group = el("details");
    group.className = colour;
    group.dataset.category = category;
    group.open = !!query || !collapsed.has(category);
    const summary = el("summary");
    summary.append(el("span", "icon", symbol), category);
    group.append(summary);
    for (const [type, spec] of entries) {
      const b = button(spec.label, "Add " + spec.label + ". " + spec.tip, () => insert(type));
      b.className = "lib-block";
      group.append(b);
    }
    items.push(group);
  }
  nav.replaceChildren(...(items.length ? items : [el("p", "search", "No matching blocks.")]));
}

function insert(type) {
  const stats = countSteps(doc.steps);
  const parent = find(position.parent);
  let depth = 0;
  for (let p = parent; p; p = find(p.parent)) depth++;
  if (stats >= 500 || depth > 16 || (blocks[type].container && depth === 16)) {
    $("status").textContent = "Document limit reached here. Choose a shallower location or remove a block.";
    return;
  }
  edit(() => {
    const steps = parent?.node.steps || doc.steps;
    const after = steps.findIndex(s => s.id === position.after);
    const step = makeStep(type, doc.mode);
    steps.splice(after < 0 ? steps.length : after + 1, 0, step);
    // A freshly inserted action should use names available at its exact position.
    const scope = compile(doc).scopes.get(step.id) || new Map();
    for (const f of blocks[type].fields) {
      if (referenceKinds.has(f.kind) && !accepts(f.kind, scope.get(step.values[f.key]))) {
        const choices = [...scope].filter(([, kind]) => accepts(f.kind, kind));
        if (choices.length) step.values[f.key] = choices.at(-1)[0];
      }
      if (f.kind === "name" && scope.has(step.values[f.key])) {
        let suffix = 2;
        while (scope.has(f.initial + suffix)) suffix++;
        step.values[f.key] = f.initial + suffix;
      }
    }
    selected = step.id;
    position = step.steps ? { parent: step.id, after: null } : { parent: parent?.node.id || null, after: step.id };
  });
  document.querySelector(".row.selected")?.scrollIntoView({ block: "nearest" });
}

function select(id, scrollCode = true) {
  const location = find(id);
  if (!location) return;
  selected = id;
  position = { parent: location.parent, after: id };
  for (const row of $("outline").querySelectorAll(".row")) row.classList.toggle("selected", row.dataset.id === id);
  for (const b of $("outline").querySelectorAll(".add.active")) b.classList.remove("active");
  for (const l of $("code").querySelectorAll(".code-line")) l.classList.toggle("mark", l.dataset.id === id);
  if (scrollCode) $("code").querySelector(".mark")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function addSlot(parent) {
  const text = parent ? "+ Add nested step" : "+ Add step";
  const b = button(text, text + " from the block library", () => {
    selected = null;
    position = { parent, after: null };
    renderOutline();
    refreshPreview();
    $("search").focus();
    $("status").textContent = "Choose a block from the library.";
  });
  b.className = "add" + (position.parent === parent && !position.after ? " active" : "");
  return b;
}

function inputChange(id, change) {
  if (fieldSession !== id) {
    checkpoint();
    fieldSession = id;
  }
  change();
  refreshPreview();
  storeDraft();
}

function field(step, f) {
  const label = el("label");
  label.append(f.label);
  const choices = { mode: ["Together", "In sequence"], "perk-id": perkIds, "value-format": valueFormats, team: teamNames, "chatter-state": chatterStates }[f.kind];
  const input = el(choices ? "select" : "input");
  input.setAttribute("aria-label", blocks[step.type].label + " " + f.label);
  input.spellcheck = false;
  const value = step.values[f.key];
  if (choices) {
    for (const opt of choices) input.add(new Option(opt, opt));
  } else if (["positive", "angle", "count"].includes(f.kind)) input.className = "num";
  const suggest = referenceKinds.has(f.kind) || ["flag", "weapon", "string-key", "stored-value"].includes(f.kind);
  if (suggest) {
    const list = el("datalist");
    list.id = "choices-" + step.id + "-" + f.key;
    input.setAttribute("list", list.id);
    input.addEventListener("focus", () => {
      const scope = [...(result.scopes.get(step.id) || [])];
      let options = scope.filter(([, kind]) => accepts(f.kind, kind)).map(([key]) => key);
      if (f.kind === "flag") options = doc.mode === "Zombies" ? ["electricity_on", "all_players_connected"]
        : doc.mode === "Single player" ? ["all_players_connected"] : [];
      if (f.kind === "weapon") options = scope.filter(([, kind]) => kind === "weapon-name").map(([key]) => "$" + key);
      if (f.kind === "string-key" || (f.kind === "stored-value" && step.values.format === "Variable")) {
        options = scope.filter(([, kind]) => accepts("scalar", kind)).map(([key]) => f.kind === "string-key" ? "$" + key : key);
      }
      list.replaceChildren(...options.map(v => new Option(v, v)));
    });
    label.append(list);
  }
  input.value = value;
  function sizeToContent() {
    if (input.tagName === "INPUT") input.size = Math.min(24, Math.max(5, input.value.length + (suggest ? 3 : 1)));
  }
  sizeToContent();
  input.addEventListener("focus", () => select(step.id));
  input.addEventListener("blur", () => { fieldSession = null; });
  input.addEventListener("input", () => {
    sizeToContent();
    inputChange(step.id + ":" + f.key, () => { step.values[f.key] = input.value; });
  });
  label.append(input);
  return label;
}

function renderOutline() {
  function branch(steps, parent) {
    const wrap = el("div", parent ? "branch" : "");
    for (const [index, step] of steps.entries()) {
      const spec = blocks[step.type];
      const [symbol, colour] = groups[spec.category];
      const row = el("div", "row " + colour + (selected === step.id ? " selected" : ""));
      row.dataset.id = step.id;
      row.addEventListener("click", event => { if (!event.target.closest("button,input,select")) select(step.id); });
      const title = el("span", "row-name", spec.label);
      title.title = spec.tip;
      const heading = el("span", "block-heading");
      heading.append(el("span", "icon", symbol), title);
      row.append(heading, ...spec.fields.map(f => field(step, f)));
      const actions = el("div", "row-actions");
      for (const [delta, glyph] of [[-1, "↑"], [1, "↓"]]) {
        const dest = index + delta;
        const b = button(glyph, "Move " + spec.label + (delta < 0 ? " up" : " down"), () => edit(() => {
          steps.splice(index, 1);
          steps.splice(dest, 0, step);
          selected = step.id;
          position = { parent, after: step.id };
        }));
        b.disabled = dest < 0 || dest >= steps.length;
        actions.append(b);
      }
      actions.append(button("×", "Remove " + spec.label, () => edit(() => {
        steps.splice(index, 1);
        selected = null;
        position = { parent, after: null };
      })));
      row.append(actions);
      wrap.append(row);
      if (step.steps) wrap.append(branch(step.steps, step.id));
    }
    wrap.append(addSlot(parent));
    return wrap;
  }
  $("outline").replaceChildren(branch(doc.steps, null));
}

function countSteps(steps) {
  return steps.reduce((sum, s) => sum + 1 + (s.steps ? countSteps(s.steps) : 0), 0);
}

function highlight(text, node) {
  for (const [kind, word] of highlightGscLine(text)) {
    node.append(kind ? el("span", kind, word) : word);
  }
}

function refreshPreview() {
  result = compile(doc);
  const frag = document.createDocumentFragment();
  if (result.issues.length) {
    const issues = el("div", "issues");
    for (const issue of result.issues) issues.append(el("div", "", issue.message));
    frag.append(issues);
  }
  result.lines.forEach(({ text, id }, i) => {
    const line = el("div", "code-line" + (id && id === selected ? " mark" : ""));
    if (id) line.dataset.id = id;
    line.append(el("span", "line-no", String(i + 1)));
    const content = el("span", "code-text");
    highlight(text, content);
    line.append(content);
    frag.append(line);
  });
  $("code").replaceChildren(frag);
  for (const row of $("outline").querySelectorAll(".row")) row.classList.toggle("invalid", result.issues.some(i => i.id === row.dataset.id));
  $("pre").textContent = result.pre;
  $("post").textContent = result.post;
  $("export").disabled = busy || !!result.issues.length;
  $("copy").disabled = !!result.issues.length;
  $("undo").disabled = !history.length;
  $("redo").disabled = !future.length;
  $("count").textContent = countSteps(doc.steps) + " blocks";
  $("status").textContent = result.issues[0]?.message || "Ready to export";
  $("status").classList.toggle("bad", !!result.issues.length);
}

function refresh() {
  if (displayedMode !== doc.mode) {
    displayedMode = doc.mode;
    $("document-mode").value = doc.mode;
    const options = [$("starter").options[0]];
    for (const group of starterGroups) {
      const choices = starters.filter(s => s.section === group.label && s.modes.includes(doc.mode));
      if (!choices.length) continue;
      const section = group.cloneNode(false);
      section.append(...choices.map(s => new Option(s.title, s.filename)));
      options.push(section);
    }
    $("starter").replaceChildren(...options);
    $("starter").value = "";
    renderLibrary();
  }
  $("filename").value = doc.filename;
  $("title").value = doc.title;
  $("notes").value = doc.notes;
  result = compile(doc);
  renderOutline();
  refreshPreview();
}

async function loadDocument(incoming, message, filename = "") {
  if (dirty && !await confirmAction("Replace current draft?", "Your current behaviour has unsaved changes.", "Discard changes")) return;
  doc = incoming;
  behaviourFilename = filename;
  selected = null;
  position = { parent: null, after: null };
  history.length = future.length = 0;
  fieldSession = null;
  refresh();
  storeDraft(false);
  $("code").scrollTop = 0;
  $("status").textContent = message;
}

async function fileAction(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (err) { $("status").textContent = err.message || String(err); }
  finally { busy = false; $("export").disabled = !!result.issues.length; }
}

async function save(script) {
  if (script && result.issues.length) return;
  const snapshot = JSON.stringify(doc);
  const contents = script ? result.source : JSON.stringify(doc, null, 2) + "\n";
  const stem = /^[a-z][a-z0-9_]{0,63}$/i.test(doc.filename) ? doc.filename : "behaviour";
  const name = stem + (script ? ".gsc" : ".wawvs");
  let destination = name;
  if (invoke) {
    const chosen = await pickFile(invoke, {
      action: script ? "Export" : "Save", suggested: script ? name : behaviourFilename || name, stem, contents,
    });
    if (!chosen) return;
    destination = chosen.path;
    if (!script) behaviourFilename = chosen.name;
  } else {
    const url = URL.createObjectURL(new Blob([contents], { type: "text/plain;charset=utf-8" }));
    const a = el("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (!script && JSON.stringify(doc) === snapshot) storeDraft(false);
  $("status").textContent = (script ? "Exported " : "Saved ") + destination;
}

function restore(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(doc));
  doc = JSON.parse(from.pop());
  selected = null;
  position = { parent: null, after: null };
  fieldSession = null;
  refresh();
  storeDraft();
}

$("undo").onclick = () => restore(history, future);
$("redo").onclick = () => restore(future, history);
$("save").onclick = () => fileAction(() => save(false));
$("export").onclick = () => fileAction(() => save(true));
$("starter").onchange = () => {
  const name = $("starter").value;
  const mode = doc.mode;
  $("starter").value = "";
  if (!name) return;
  fileAction(async () => {
    const response = await fetch("./examples/" + name + ".wawvs");
    if (!response.ok) throw Error("Could not open the selected starter.");
    const starter = await response.json();
    await loadDocument(parseDocument(JSON.stringify({ ...starter, mode })), "Opened starter. See Map setup for instructions.");
  });
};
$("new").onclick = () => fileAction(() => loadDocument(newDocument(doc.mode), "Choose a block from the library."));
$("document-mode").onchange = () => edit(() => { doc.mode = $("document-mode").value; });
$("open").onclick = () => fileAction(async () => {
  if (!invoke) { $("file").click(); return; }
  const chosen = await pickFile(invoke, { action: "Open" });
  if (chosen) await loadDocument(chosen.document, "Opened " + chosen.path, chosen.name);
});
$("file").onchange = () => fileAction(async () => {
  const file = $("file").files[0];
  $("file").value = "";
  if (file && file.size > 1_000_000) throw Error("This document exceeds 1 MB.");
  if (file) await loadDocument(parseDocument(await file.text()), "Opened " + file.name, file.name);
});
$("copy").onclick = () => fileAction(async () => {
  await navigator.clipboard.writeText(result.source);
  $("status").textContent = "Copied generated GSC.";
});
$("search").oninput = renderLibrary;
const notes = el("textarea");
notes.id = "notes";
const notesLabel = el("label", "", "Radiant setup notes (included in export)");
notesLabel.append(notes);
for (const id of ["pre", "post"]) { const p = el("p"); p.id = id; $("setup").append(p); }
$("setup").append(notesLabel);
for (const [id, key] of [["title", "title"], ["filename", "filename"], ["notes", "notes"]]) {
  $(id).oninput = () => inputChange(id, () => { doc[key] = $(id).value; });
  $(id).onblur = () => { fieldSession = null; };
}
document.addEventListener("keydown", e => {
  if (e.ctrlKey && !e.altKey && ["o", "s"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    if (document.querySelector("dialog[open]")) return;
    $(e.key.toLowerCase() === "o" ? "open" : "save").click();
  }
});
enablePaneResizing($("split-view"), $("splitter"));
$("open-about").onclick = () => $("about").showModal();
enableReference(starters, () => doc.mode, starter => fileAction(() =>
  loadDocument(parseDocument(JSON.stringify(starter)), "Opened starter from the scripting reference.")));
enableSetupResizing(document.querySelector(".preview"), $("setup-splitter"));
refresh();
if (startupMessage) $("status").textContent = startupMessage;
