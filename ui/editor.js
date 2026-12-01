import { accepts, blocks, chatterStates, groups, makeStep, newDocument, parseDocument, perkIds, referenceKinds, supportsMode, teamNames, valueFormats } from "./blocks.js";
import { compile } from "./compiler.js";
import { confirmAction, pickFile } from "./file-picker.js";
import { highlightGscLine } from "./gsc-highlight.js";
import { enablePaneResizing, enableSetupResizing } from "./splitter.js";
import { enableReference } from "./reference.js";
import { enableStarters } from "./starters.js";
import { enableDialogResizing } from "./browser-ui.js";
import { compileGraph, graphNodes, newGraph, parseEditorDocument } from "./graph.js";
import { graphEditor } from "./graph-editor.js";
import { functionEditor } from "./function-editor.js";
import { functionById, functionsOf } from "./graph-functions.js";

const $ = id => document.getElementById(id);
window.addEventListener("contextmenu", event => event.preventDefault(), {capture:true});
const draftKey = "waw-visual-scripter.draft.v1";
const graphDraftKey = "waw-visual-scripter.graph.v1";
const tabKey = "waw-visual-scripter.workspace";
const sessions = new Map();
const inGraph = () => doc?.kind === "graph";
const invoke = window.__TAURI__?.core.invoke;
let displayedMode;
const history = [], future = [];
let doc, result, selected = null, position = { parent: null, after: null };
let functionId = null;
const currentFunction = () => functionById(doc, functionId);
const activeCanvas = () => currentFunction() ?? doc;
const lineId = id => currentFunction() ? functionId + "/" + id : id;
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
    localStorage.setItem(inGraph() ? graphDraftKey : draftKey, JSON.stringify({ document: doc, dirty, behaviourFilename }));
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
  if (inGraph()) {
    const group = functionUI.library(query);
    if (group) {
      group.open = !!query || !collapsed.has("Functions");
      items.push(group);
    }
  }
  for (const [category, [symbol, colour]] of Object.entries(groups)) {
    const entries = Object.entries(inGraph() ? graphNodes : blocks).filter(([type, b]) => type !== "entry" && (!blocks[type] || supportsMode(type, doc.mode))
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
      const b = button(spec.label, "Add " + spec.label + ". " + spec.tip, () => inGraph() ? canvas.insert(type) : insert(type));
      b.className = "lib-block";
      group.append(b);
    }
    items.push(group);
  }
  nav.replaceChildren(...(items.length ? items : [el("p", "search", "No matches.")]));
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
  result = inGraph() ? compileGraph(doc) : compile(doc);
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
  if (inGraph()) {
    const prefix = currentFunction() ? functionId + "/" : "";
    canvas.mark(result.issues.filter(i => !prefix || i.id?.startsWith(prefix)).map(i => ({id: i.id?.slice(prefix.length)})));
  }
  $("count").textContent = inGraph() ? activeCanvas().nodes.length + " nodes" : countSteps(doc.steps) + " blocks";
  $("status").textContent = result.issues[0]?.message || "Ready to export";
  $("status").classList.toggle("bad", !!result.issues.length);
}

function refresh() {
  const graph = inGraph();
  if (!currentFunction()) functionId = null;
  const layout = (graph ? "graph" : "behaviour") + doc.mode;
  if (displayedMode !== layout) {
    displayedMode = layout;
    $("outline").hidden = graph;
    $("graph-view").hidden = $("graph-controls").hidden = !graph;
    $("undo").parentElement.hidden = graph;
    $("graph-tab").setAttribute("aria-pressed", String(graph));
    $("behaviour-tab").setAttribute("aria-pressed", String(!graph));
    $("workspace-title").textContent = graph ? "Graph" : "Behaviours";
    $("title").setAttribute("aria-label",graph ? "Graph name" : "Behaviour name");
    $("title").title = graph ? "Rename graph" : "Rename behaviour";
    $("document-mode").setAttribute("aria-label",graph ? "Graph game mode" : "Behaviour game mode");
    $("library-title").textContent = graph ? "Node library" : "Block library";
    $("search").placeholder = graph ? "Search nodes…" : "Search blocks…";
    $("search").setAttribute("aria-label", graph ? "Search nodes" : "Search blocks");
    $("catalog").setAttribute("aria-label", graph ? "Nodes" : "Blocks");
    $("splitter").setAttribute("aria-label", graph ? "Graph pane width" : "Behaviours pane width");
    $("document-mode").value = doc.mode;
    if (!graph) renderLibrary();
  }
  $("filename").value = doc.filename;
  $("title").value = doc.title;
  $("notes").value = doc.notes;
  $("graph-page").hidden = !graph;
  $("edit-signature").hidden = !graph || !currentFunction();
  if (graph) {
    $("graph-page").replaceChildren(new Option("Main", ""), ...functionsOf(doc).map(fn => new Option(fn.name, fn.id)));
    $("graph-page").value = functionId || "";
    renderLibrary();
    canvas.render();
  }
  else renderOutline();
  refreshPreview();
}

async function loadDocument(incoming, message, filename = "") {
  const graph = incoming.kind === "graph";
  const previous = inGraph();
  if (graph !== previous) switchWorkspace(graph);
  if (dirty && !await confirmAction("Replace current draft?", "This workspace has unsaved changes.", "Discard changes")) {
    if (graph !== previous) switchWorkspace(previous);
    return;
  }
  doc = incoming;
  functionId = null;
  behaviourFilename = filename;
  selected = null;
  position = { parent: null, after: null };
  history.length = future.length = 0;
  fieldSession = null;
  refresh();
  if (graph) canvas.fit();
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
      action: script ? "Export" : "Save", documentKind: inGraph() ? "graph" : "behaviour",
      suggested: script ? name : behaviourFilename || name, stem, contents,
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
$("new").onclick = () => fileAction(() => loadDocument(inGraph() ? newGraph(doc.mode) : newDocument(doc.mode),
  inGraph() ? "Add a node, then connect Main to its Run input." : "Choose a block from the library."));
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
  if (file) await loadDocument(parseEditorDocument(await file.text()), "Opened " + file.name, file.name);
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
enableReference(() => doc.mode);
enableStarters(() => doc.mode, inGraph, starter => fileAction(() =>
  loadDocument(starter, "Opened starter. See Map setup for instructions.")));
for (const dialog of document.querySelectorAll(".browser-dialog")) enableDialogResizing(dialog);
enableSetupResizing(document.querySelector(".preview"), $("setup-splitter"));
function openFunction(id) {
  functionId = id;
  selected = fieldSession = null;
  refresh();
  canvas.fit();
  if (currentFunction()) {
    const entry = currentFunction().nodes.find(n => n.type === "entry");
    const target = lineId(entry.id);
    [...$("code").querySelectorAll(".code-line")].find(line => line.dataset.id === target)?.scrollIntoView({block: "nearest"});
  }
}
const functionUI = functionEditor({root: () => doc, current: currentFunction, open: openFunction,
  edit, invoke, run: fileAction, status: msg => { $("status").textContent = msg; }, insert: id => canvas.insert("call", id)});
const canvas = graphEditor({getDocument: activeCanvas, getRoot: () => doc, openFunction, edit, fieldChange: inputChange,
  endField: () => { fieldSession = null; }, status: message => { $("status").textContent = message; },
  selectNode: id => {
    id = lineId(id);
    if (id === selected) return;
    selected = id;
    for (const line of $("code").querySelectorAll(".code-line")) line.classList.toggle("mark",line.dataset.id === id);
    $("code").querySelector(".mark")?.scrollIntoView({block:"nearest"});
  },
});

function switchWorkspace(graph) {
  if (inGraph() === graph) return;
  sessions.set(inGraph(), {doc, dirty, behaviourFilename, history: history.splice(0), future: future.splice(0)});
  let session = sessions.get(graph);
  if (!session) {
    session = {doc: newGraph(doc.mode), dirty: false, behaviourFilename: "", history: [], future: []};
    try {
      const draft = JSON.parse(localStorage.getItem(graphDraftKey));
      if (draft) {
        const restored = parseEditorDocument(JSON.stringify(draft.document));
        if (restored.kind !== "graph") throw Error("Expected a graph draft.");
        Object.assign(session, {doc: restored, dirty: !!draft.dirty, behaviourFilename: draft.behaviourFilename || ""});
      }
    } catch { startupMessage = "Graph draft unavailable. Open a saved graph or choose a starter."; }
  }
  ({doc, dirty, behaviourFilename} = session);
  history.push(...session.history);
  future.push(...session.future);
  selected = fieldSession = null;
  position = {parent:null, after:null};
  $("search").value = "";
  refresh();
  if (graph) canvas.fit();
  try { localStorage.setItem(tabKey,graph ? "graph" : "behaviours"); } catch {}
}
$("graph-tab").onclick = () => { if (!busy) switchWorkspace(true); };
$("behaviour-tab").onclick = () => { if (!busy) switchWorkspace(false); };
refresh();
try { if (localStorage.getItem(tabKey) === "graph") switchWorkspace(true); } catch {}
if (startupMessage) $("status").textContent = startupMessage;
