import { accepts, blocks, chatterStates, groups, makeStep, newDocument, perkIds, referenceKinds, supportsMode, teamNames, valueFormats } from "./blocks.js";
import { compile } from "./compiler.js";
import { confirmAction, pickFile } from "./file-picker.js";
import { highlightGscLine } from "./gsc-highlight.js";
import { enablePaneResizing, enableSetupResizing } from "./splitter.js";
import { enableReference } from "./reference.js";
import { enableStarters } from "./starters.js";
import { enableDialogResizing } from "./browser-ui.js";
import { availableGraphNode, compileGraph, graphNamesForFirstSave, graphNodes, graphNodeSearch, newGraph, parseEditorDocument } from "./graph.js";
import { graphEditor } from "./graph-editor.js";
import { documentTitle, renderDocumentTabs } from "./graph-tabs.js";
import { graphPorts } from "./graph-ports.js";
import { extractGraph, functionById, functionsOf, importGraph } from "./graph-functions.js";

const $ = id => document.getElementById(id);
window.addEventListener("contextmenu", event => event.preventDefault(), {capture:true});
const sessions = [];
const lastCanvas = new Map();
let graphWorkspace = true;
let session = null;
const inGraph = () => graphWorkspace;
const activeMode = () => doc?.mode ?? "Zombies";
const belongsToWorkspace = (entry, graph = inGraph()) => (entry.doc.kind === "graph") === graph;
const invoke = window.__TAURI__?.core.invoke;
let displayedMode;
let history = [], future = [];
let doc, result, selected = null, position = { parent: null, after: null };
let busy = false, fieldSession = null;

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

function updateDirtyState() {
  const dirty = JSON.stringify(doc) !== session.savedSnapshot;
  const changed = dirty !== session.dirty;
  session.dirty = dirty;
  if (changed) renderTabs();
}

function edit(action) {
  checkpoint();
  action();
  fieldSession = null;
  refresh();
  updateDirtyState();
}

function renderLibrary() {
  const query = $("search").value.trim().toLowerCase();
  const nav = $("catalog");
  if (!doc) {
    nav.replaceChildren();
    return;
  }
  const collapsed = new Set([...nav.querySelectorAll("details:not([open])")].map(d => d.dataset.category));
  const items = [];
  if (inGraph()) {
    const group = graphCallLibrary(query);
    if (group) {
      group.open = !!query || !collapsed.has(group.dataset.category);
      items.push(group);
    }
  }
  for (const [category, [symbol, colour]] of Object.entries(groups)) {
    const entries = Object.entries(inGraph() ? graphNodes : blocks).filter(([type, spec]) => {
      if (spec.category !== category) return false;
      return inGraph()
        ? availableGraphNode(type, doc.mode) && graphNodeSearch(type).includes(query)
        : supportsMode(type, doc.mode) && (spec.label + " " + category).toLowerCase().includes(query);
    });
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
      if (inGraph()) {
        canvas.makeDraggable(b, type);
        b.title += " Drag onto the canvas to place it.";
      }
      group.append(b);
    }
    items.push(group);
  }
  nav.replaceChildren(...(items.length ? items : [el("p", "search", "No matches.")]));
}

function graphCallLibrary(query) {
  const graphs = functionsOf(doc).filter(fn => (fn.name + " " + fn.name.replaceAll("_", " ") + " graph call")
    .toLowerCase().includes(query));
  if (!graphs.length) return null;
  const group = el("details", "mint");
  group.dataset.category = "Graph calls";
  group.append(el("summary", "", "↗  Graph calls"));
  for (const fn of graphs) {
    const entry = button(fn.name, "Add a call to " + fn.name, () => canvas.insert("call", fn.id));
    entry.className = "lib-block";
    canvas.makeDraggable(entry, "call", fn.id);
    group.append(entry);
  }
  return group;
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
  markCode(scrollCode);
}

function markCode(scroll = false) {
  const rows = [...$("code").querySelectorAll(".code-line")];
  let primary;
  let related;
  for (const [index, row] of rows.entries()) {
    const line = result.lines[index];
    const direct = selected != null && line.id === selected;
    const match = direct || (selected != null && line.owners?.includes(selected));
    row.classList.toggle("mark", Boolean(match));
    if (direct) primary ??= row;
    if (match) related ??= row;
  }
  if (scroll) (primary ?? related)?.scrollIntoView({block: "nearest", inline: "nearest"});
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
  updateDirtyState();
  if (id === "title") renderTabs();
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
  if (!doc) {
    result = null;
    $("code").replaceChildren();
    $("count").textContent = $("status").textContent = "";
    $("status").classList.remove("bad");
    $("pre").textContent = $("post").textContent = "";
    $("targetnames").hidden = true;
    $("export").disabled = $("copy").disabled = $("undo").disabled = $("redo").disabled = true;
    return;
  }
  result = inGraph() ? compileGraph(doc) : compile(doc);
  const frag = document.createDocumentFragment();
  if (result.issues.length) {
    const issues = el("div", "issues");
    for (const issue of result.issues) issues.append(el("div", "", issue.message));
    frag.append(issues);
  }
  result.lines.forEach(({ text, id }, i) => {
    const line = el("div", "code-line");
    if (id) line.dataset.id = id;
    line.append(el("span", "line-no", String(i + 1)));
    const content = el("span", "code-text");
    highlight(text, content);
    line.append(content);
    frag.append(line);
  });
  $("code").replaceChildren(frag);
  markCode();
  for (const row of $("outline").querySelectorAll(".row")) row.classList.toggle("invalid", result.issues.some(i => i.id === row.dataset.id));
  $("pre").textContent = result.pre;
  $("post").textContent = result.post;
  $("targetnames").hidden = !result.targetnames.length;
  $("targetnames").textContent = "Radiant targetnames used by this script: " + result.targetnames.join(", ");
  $("export").disabled = busy || !!result.issues.length;
  $("copy").disabled = !!result.issues.length;
  $("undo").disabled = !history.length;
  $("redo").disabled = !future.length;
  if (inGraph()) canvas.mark(result.issues);
  $("count").textContent = inGraph() ? doc.nodes.length + " nodes" : countSteps(doc.steps) + " blocks";
  $("status").textContent = result.issues[0]?.message || "Ready to export";
  $("status").classList.toggle("bad", !!result.issues.length);
}

function refresh() {
  const graph = inGraph();
  const layout = graph ? "graph" : "behaviour";
  if (displayedMode !== layout) {
    displayedMode = layout;
    $("graph-tab").setAttribute("aria-pressed", String(graph));
    $("behaviour-tab").setAttribute("aria-pressed", String(!graph));
    $("workspace-title").textContent = graph ? "Graph" : "Behaviours";
    $("document-list-heading").textContent = graph ? "Graphs" : "Behaviours";
    $("new").textContent = graph ? "New graph" : "New";
    $("new-canvas").parentElement.hidden = graph;
    $("graph-tabs").setAttribute("aria-label", graph ? "Graph canvases" : "Behaviour documents");
    $("title").setAttribute("aria-label",graph ? "Graph name" : "Behaviour name");
    $("title").title = graph ? "Rename graph" : "Rename behaviour";
    $("document-mode").title = graph ? "Game mode for this graph and its calls" : "Game mode for this behaviour";
    $("library-title").textContent = graph ? "Node library" : "Block library";
    $("search").placeholder = graph ? "Search nodes…" : "Search blocks…";
    $("search").setAttribute("aria-label", graph ? "Search nodes" : "Search blocks");
    $("catalog").setAttribute("aria-label", graph ? "Nodes" : "Blocks");
    $("splitter").setAttribute("aria-label", graph ? "Graph pane width" : "Behaviours pane width");
  }
  $("document-mode").value = activeMode();
  $("graph-snap").hidden = !graph;
  $("outline").hidden = graph || !doc;
  $("graph-view").hidden = $("graph-controls").hidden = !graph || !doc;
  $("graph-browser").hidden = false;
  $("undo").parentElement.hidden = graph || !doc;
  $("title").closest(".document-head").hidden = !doc;
  $("empty-workspace").hidden = !!doc;
  $("empty-workspace").textContent = graph ? "Create a graph, open a file, or choose a starter." : "Create a behaviour, open a file, or choose a starter.";
  $("filename").value = doc?.filename ?? "";
  $("title").value = doc?.title ?? "";
  $("notes").value = doc?.notes ?? "";
  $("save").disabled = $("save-as").disabled = $("filename").disabled = $("notes").disabled = !doc;
  renderTabs();
  renderLibrary();
  if (graph && doc) {
    canvas.render();
  }
  else {
    canvas.closePopup();
    if (doc) renderOutline();
    else $("outline").replaceChildren();
  }
  refreshPreview();
}

function loadDocument(incoming, message, fileName = "", filePath = "", copyOf = null) {
  const existing = filePath && sessions.find(item => item.filePath?.toLowerCase() === filePath.toLowerCase());
  if (existing) {
    activateCanvas(existing);
    $("status").textContent = "Already open. Switched to " + existing.doc.title + ".";
    return;
  }
  const draft = {
    id: crypto.randomUUID(), doc: incoming, fileName, filePath, dirty: false,
    savedSnapshot: JSON.stringify(incoming), history: [], future: [], camera: null,
    importedGraphs: new Map(), copyOf,
  };
  sessions.push(draft);
  activateCanvas(draft);
  $("status").textContent = message;
}

async function fileAction(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (err) { $("status").textContent = err.message || String(err); }
  finally { busy = false; $("export").disabled = !result || !!result.issues.length; }
}

async function save(script, choosePath = false) {
  if (!doc || (script && result.issues.length)) return;
  const snapshot = JSON.stringify(doc);
  const firstGraphSave = !script && inGraph() && !session.fileName;
  let savedNames;
  const contentsForName = (name, path) => {
    if (script) return result.source;
    if (path && sessions.some(entry => entry !== session && entry.filePath?.toLowerCase() === path.toLowerCase()))
      throw Error("This file is open in another tab. Choose a different filename.");
    savedNames = firstGraphSave ? graphNamesForFirstSave(doc, name) : undefined;
    return JSON.stringify({ ...doc, ...savedNames }, null, 2) + "\n";
  };
  const stem = /^[a-z][a-z0-9_]{0,63}$/i.test(doc.filename) ? doc.filename : "behaviour";
  const name = stem + (script ? ".gsc" : ".wawvs");
  let destination = name;
  if (invoke && !script && !choosePath && session.filePath) {
    const { filePath, fileName } = session;
    // Keep the separator when the document lives at a drive root.
    const folder = filePath.slice(0, -fileName.length);
    await invoke("save_file", {
      folder, name: fileName, script: false, stem, contents: contentsForName(fileName), overwrite: true,
    });
    destination = filePath;
  } else if (invoke) {
    const chosen = await pickFile(invoke, {
      action: script ? "Export" : "Save", documentKind: inGraph() ? "graph" : "behaviour",
      suggested: script ? name : session.fileName || name, stem, contentsForName,
    });
    if (!chosen) return;
    destination = chosen.path;
    if (!script) {
      session.fileName = chosen.name;
      session.filePath = chosen.path;
    }
  } else {
    const download = script ? name : session.fileName || name;
    const url = URL.createObjectURL(new Blob([contentsForName(download)], { type: "text/plain;charset=utf-8" }));
    const a = el("a");
    a.href = url;
    a.download = download;
    a.click();
    if (!script) session.fileName = download;
    destination = download;
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (!script && JSON.stringify(doc) === snapshot) {
    if (savedNames) applySavedGraphNames(savedNames);
    session.savedSnapshot = JSON.stringify(doc);
    updateDirtyState();
    renderTabs();
  }
  $("status").textContent = (script ? "Exported " : "Saved ") + destination;
}

function applySavedGraphNames(names) {
  const changed = Object.keys(names).filter(key => names[key] !== doc[key]);
  if (!changed.length) return;
  // Undoing node edits should keep the name that was chosen when the file was saved.
  for (const stack of [history, future]) {
    for (const [i, snapshot] of stack.entries()) {
      const previous = JSON.parse(snapshot);
      for (const key of changed) {
        if (previous[key] === doc[key]) previous[key] = names[key];
      }
      stack[i] = JSON.stringify(previous);
    }
  }
  Object.assign(doc, names);
  $("title").value = doc.title;
  $("filename").value = doc.filename;
  refreshPreview();
}

function restore(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(doc));
  session.doc = doc = JSON.parse(from.pop());
  selected = null;
  position = { parent: null, after: null };
  fieldSession = null;
  refresh();
  updateDirtyState();
}

$("undo").onclick = () => restore(history, future);
$("redo").onclick = () => restore(future, history);
$("save").onclick = () => fileAction(() => save(false));
$("save-as").onclick = () => fileAction(() => save(false, true));
$("export").onclick = () => fileAction(() => save(true));
$("new").onclick = $("new-canvas").onclick = () => fileAction(() => loadDocument(
  inGraph() ? newGraph(activeMode()) : newDocument(activeMode()),
  inGraph() ? "Add a node, then connect Main to its Run input." : "Choose a block from the library.",
));
$("document-mode").onchange = () => {
  const mode = $("document-mode").value;
  if (doc) edit(() => { doc.mode = mode; });
};
$("open").onclick = () => fileAction(async () => {
  if (!invoke) { $("file").click(); return; }
  const chosen = await pickFile(invoke, { action: "Open" });
  if (chosen) loadDocument(chosen.document, "Opened " + chosen.path, chosen.name, chosen.path);
});
$("file").onchange = () => fileAction(async () => {
  const file = $("file").files[0];
  $("file").value = "";
  if (file && file.size > 1_000_000) throw Error("This document exceeds 1 MB.");
  if (file) loadDocument(parseEditorDocument(await file.text()), "Opened " + file.name, file.name);
});
$("copy").onclick = () => fileAction(async () => {
  if (!result) return;
  await navigator.clipboard.writeText(result.source);
  $("status").textContent = "Copied generated GSC.";
});
$("search").oninput = renderLibrary;
function setPreviewHidden(hidden) {
  $("gsc-preview").hidden = $("splitter").hidden = hidden;
  $("split-view").classList.toggle("preview-hidden", hidden);
  $("toggle-preview").textContent = hidden ? "Show GSC" : "Hide GSC";
  $("toggle-preview").setAttribute("aria-expanded", String(!hidden));
}
$("toggle-preview").onclick = () => {
  setPreviewHidden(!$("gsc-preview").hidden);
};
const notes = el("textarea");
notes.id = "notes";
const notesLabel = el("label", "", "Designer notes (saved in the document)");
notesLabel.append(notes);
for (const id of ["pre", "post", "targetnames"]) { const p = el("p"); p.id = id; $("setup").append(p); }
$("setup").append(notesLabel);
for (const [id, key] of [["title", "title"], ["filename", "filename"], ["notes", "notes"]]) {
  $(id).oninput = () => inputChange(id, () => { doc[key] = $(id).value; });
  $(id).onblur = () => { fieldSession = null; };
}
document.addEventListener("keydown", e => {
  if (e.ctrlKey && !e.altKey && ["o", "s"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    if (document.querySelector("dialog[open]")) return;
    $(e.key.toLowerCase() === "o" ? "open" : e.shiftKey ? "save-as" : "save").click();
  }
});
enablePaneResizing($("split-view"), $("splitter"));
$("open-about").onclick = () => $("about").showModal();
enableReference(activeMode);
enableStarters(activeMode, inGraph, starter => fileAction(() =>
  loadDocument(starter, "Opened starter. See Map setup for instructions.")));
for (const dialog of document.querySelectorAll(".browser-dialog")) enableDialogResizing(dialog);
enableSetupResizing(document.querySelector(".preview"), $("setup-splitter"));
function showCanvasCamera() {
  if (session.camera) canvas.setCamera(session.camera);
  else canvas.fit();
}

function renderTabs() {
  return renderDocumentTabs(sessions.filter(entry => belongsToWorkspace(entry)), session, {
    activate: activateCanvas, close: closeCanvas,
    dragGraph: (button, entry) => canvas.makeGraphDraggable(button, point => dropGraph(entry, point)),
  });
}

function activateCanvas(entry, focusTab = false) {
  if (session && inGraph()) session.camera = canvas.cameraState();
  if (entry) graphWorkspace = entry.doc.kind === "graph";
  session = entry;
  doc = entry?.doc;
  history = entry?.history ?? [];
  future = entry?.future ?? [];
  lastCanvas.set(inGraph(), session);
  position = { parent: null, after: null };
  selected = fieldSession = null;
  $("search").value = "";
  refresh();
  if (doc && inGraph()) showCanvasCamera();
  if (focusTab) $("graph-tabs").querySelector('[aria-selected="true"]')?.focus({preventScroll: true});
  else if (doc && inGraph()) canvas.focus();
  $("code").scrollTop = 0;
}

function openFunction(id) {
  const fn = functionById(doc, id);
  if (!fn) return;
  const existing = sessions.find(entry => entry.copyOf?.session === session.id && entry.copyOf.graph === id);
  if (existing) {
    activateCanvas(existing);
    return;
  }
  loadDocument(extractGraph(doc, fn), "Opened the graph used by this call.", "", "", { session: session.id, graph: id });
}

function dropGraph(source, point) {
  if (busy || !inGraph() || !doc || session === source) return;
  try {
    const snapshot = JSON.stringify(source.doc);
    const previous = session.importedGraphs.get(source.id);
    const imported = previous?.snapshot === snapshot && functionById(doc, previous.id)
      ? previous : importGraph(source.doc, doc);
    if (canvas.insert("call", imported.id, point, { exact: true, copies: imported.copies })) {
      session.importedGraphs.set(source.id, { id: imported.id, snapshot });
    }
  } catch (err) {
    $("status").textContent = err.message;
  }
}

function fallbackDocument() {
  return sessions.findLast(entry => belongsToWorkspace(entry)) ?? null;
}

function closeCanvas(closed) {
  return fileAction(async () => {
    const {session: entry, name} = closed;
    if (entry.dirty) {
      const workspace = entry.doc.kind === "graph" ? "Graphs" : "Behaviours";
      if (!await confirmAction("Close " + name + "?", name + " in " + workspace + " has unsaved changes.", "Discard and close")) return;
    }
    sessions.splice(sessions.indexOf(entry), 1);
    if (entry === session) {
      const next = fallbackDocument();
      activateCanvas(next, true);
      if (!next) $("new").focus();
    } else renderTabs()?.focus({preventScroll: true});
  });
}

function switchWorkspace(graph) {
  if (inGraph() === graph) return;
  if (session && inGraph()) session.camera = canvas.cameraState();
  session = null;
  graphWorkspace = graph;
  const previous = lastCanvas.get(graph);
  activateCanvas(sessions.includes(previous) ? previous : fallbackDocument());
}
const editPorts = graphPorts({ currentGraph: () => doc, edit });
const canvas = graphEditor({getDocument: () => doc, openFunction, editPorts, edit, fieldChange: inputChange,
  endField: () => { fieldSession = null; }, status: message => { $("status").textContent = message; },
  selectNode: id => {
    if (id === selected) return;
    selected = id;
    markCode(id !== null);
  },
});

$("graph-tab").onclick = () => {
  if (busy) return;
  switchWorkspace(true);
  if (doc) canvas.focus();
};
$("behaviour-tab").onclick = () => { if (!busy) switchWorkspace(false); };

function unsavedDocumentsMessage(entries) {
  const message = document.createDocumentFragment();
  message.append(el("p", "", "The following documents have unsaved changes."));
  for (const [graph, label] of [[false, "Behaviours"], [true, "Graphs"]]) {
    const documents = entries.filter(entry => belongsToWorkspace(entry, graph));
    if (!documents.length) continue;
    const list = el("ul");
    for (const entry of documents) list.append(el("li", "", documentTitle(entry)));
    message.append(el("h3", "", label), list);
  }
  return message;
}

let closingWindow = false;
const mainWindow = window.__TAURI__?.window.getCurrentWindow();
await mainWindow?.onCloseRequested(async event => {
  if (closingWindow || busy || $("confirmation").open) {
    event.preventDefault();
    return;
  }
  const unsaved = sessions.filter(entry => entry.dirty);
  if (!unsaved.length) return;
  closingWindow = true;
  try {
    const confirmed = await confirmAction("Close WaW Visual Scripter?", unsavedDocumentsMessage(unsaved), "Discard and close");
    if (!confirmed) event.preventDefault();
  } catch {
    event.preventDefault();
  } finally {
    closingWindow = false;
  }
});
refresh();
