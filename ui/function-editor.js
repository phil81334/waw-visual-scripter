import {
  callableFunctions,
  functionById,
  functionsOf,
  importFunction,
  newFunction,
  portTypes,
  validateSignature,
} from "./graph-functions.js";
import { parseEditorDocument, reconcileFunctionWires } from "./graph.js";
import { confirmAction, pickFile } from "./file-picker.js";

const byId = (id) => document.getElementById(id);

function portRow(side, port) {
  const row = document.createElement("div");
  row.className = "signature-pin";
  row.dataset.id = port.id;
  const name = document.createElement("input");
  name.setAttribute("aria-label", side + " name");
  name.value = port.name;
  name.maxLength = 40;
  name.spellcheck = false;
  const kind = document.createElement("select");
  kind.setAttribute("aria-label", side + " type");
  for (const [value, label] of portTypes) kind.add(new Option(label, value));
  kind.value = port.kind;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", "Remove " + side);
  remove.onclick = () => row.remove();
  row.append(name, kind, remove);
  byId("signature-" + side + "s").append(row);
  return name;
}

function readPorts(side) {
  return [...byId("signature-" + side + "s").children].map((row) => ({
    id: row.dataset.id,
    name: row.querySelector("input").value.trim(),
    kind: row.querySelector("select").value,
  }));
}

function copyMain(fn, root) {
  const end = fn.nodes[1];
  for (const key of ["nodes", "wires", "frames", "comments"]) fn[key] = structuredClone(root[key] ?? []);
  let tail = fn.nodes.find((n) => n.type === "entry");
  const seen = new Set();
  while (!seen.has(tail.id)) {
    seen.add(tail.id);
    const wire = fn.wires.find((w) => w.from === tail.id && w.out === "next");
    if (!wire) break;
    tail = fn.nodes.find((n) => n.id === wire.to);
  }
  if (fn.wires.some((w) => w.from === tail.id && w.out === "next"))
    throw Error("Connect Main without a flow cycle before copying it.");
  if (fn.nodes.length >= 250) throw Error("Leave room for the Return node (up to 249 nodes in Main).");
  end.x = Math.min(1000000, tail.x + 300);
  end.y = tail.y;
  fn.nodes.push(end);
  fn.wires.push({ from: tail.id, out: "next", to: end.id, input: "exec" });
}

export function functionEditor({ root, current, open, closedGraphs, edit, invoke, run, status, insert, makeDraggable }) {
  const dialog = byId("function-editor");
  let editing;
  function signature(fn) {
    editing = fn;
    byId("function-heading").textContent = fn ? "Edit graph pins" : "New graph";
    byId("function-name").value = fn?.name ?? "";
    byId("copy-main-row").hidden = !!fn;
    byId("copy-main").checked = false;
    byId("remove-function").hidden = !fn;
    byId("signature-error").textContent = "";
    for (const side of ["input", "output"]) {
      byId("signature-" + side + "s").replaceChildren();
      for (const p of fn?.[side + "s"] ?? []) portRow(side, p);
    }
    dialog.showModal();
    byId("function-name").focus();
  }
  for (const side of ["input", "output"])
    byId("add-" + side).onclick = () => {
      if (readPorts(side).length >= 16) return;
      portRow(side, { id: crypto.randomUUID(), name: "", kind: "entity" }).focus();
    };
  byId("cancel-signature").onclick = () => dialog.close();
  byId("signature-form").onsubmit = async (event) => {
    event.preventDefault();
    const doc = root();
    try {
      if (!editing && functionsOf(doc).length >= 64) throw Error("Use up to 64 reusable graphs per document.");
      const fn = editing ? { ...editing } : newFunction();
      Object.assign(fn, {
        name: byId("function-name").value.trim(),
        inputs: readPorts("input"),
        outputs: readPorts("output"),
      });
      validateSignature(fn, functionsOf(doc));
      if (!editing && byId("copy-main").checked) copyMain(fn, doc);
      if (editing) {
        const trial = structuredClone(doc);
        Object.assign(functionById(trial, fn.id), { inputs: fn.inputs, outputs: fn.outputs });
        const count = (d) => [d, ...functionsOf(d)].reduce((n, g) => n + g.wires.length, 0);
        reconcileFunctionWires(trial);
        const lost = count(doc) - count(trial);
        if (
          lost &&
          !(await confirmAction(
            "Disconnect changed pins?",
            "This change removes " + lost + " incompatible wire(s) across the document.",
            "Apply changes",
          ))
        )
          return;
      }
      edit(() => {
        if (editing) Object.assign(editing, fn);
        else (doc.functions ??= []).push(fn);
        reconcileFunctionWires(doc);
      });
      dialog.close();
      open(fn.id);
    } catch (err) {
      byId("signature-error").textContent = err.message;
    }
  };
  byId("remove-function").onclick = async () => {
    const doc = root();
    const calls = [doc, ...functionsOf(doc)]
      .flatMap((g) => g.nodes)
      .filter((n) => n.functionId === editing.id);
    if (calls.length) {
      byId("signature-error").textContent =
        "Remove the " + calls.length + " node(s) using this graph first.";
      return;
    }
    if (
      !(await confirmAction(
        "Delete graph?",
        "Remove " + editing.name + " from this document?",
        "Delete",
      ))
    )
      return;
    edit(() => {
      doc.functions = doc.functions.filter((f) => f.id !== editing.id);
    });
    dialog.close();
    open(null);
  };

  async function chooseGraph(graphs, title, action) {
    const picker = byId("function-import"),
      select = byId("import-choice");
    byId("import-heading").textContent = title;
    byId("accept-import").textContent = action;
    select.replaceChildren(...graphs.map((fn) => new Option(fn.name, fn.id)));
    picker.returnValue = "";
    const accepted = new Promise((resolve) =>
      picker.addEventListener("close", () => resolve(picker.returnValue === "accept"), { once: true }),
    );
    picker.showModal();
    return await accepted ? select.value : null;
  }

  async function chooseImport(source) {
    if (source.kind !== "graph" || !functionsOf(source).length)
      throw Error("This file has no reusable graphs. Create one in its Graph workspace first.");
    const id = await chooseGraph(functionsOf(source), "Import a reusable graph", "Import");
    if (!id) return;
    const doc = root(),
      imported = importFunction(source, id, doc);
    edit(() => (doc.functions ??= []).push(...imported.copies));
    status(
      "Imported " +
        functionById(doc, imported.id).name +
        ". Find it under Reusable graphs in the node library.",
    );
  }
  byId("cancel-import").onclick = () => byId("function-import").close();
  byId("accept-import").onclick = () => byId("function-import").close("accept");
  function load() {
    if (!invoke) {
      byId("function-file").click();
      return;
    }
    run(async () => {
      const chosen = await pickFile(invoke, { action: "Open" });
      if (chosen) await chooseImport(chosen.document);
    });
  }
  byId("function-file").onchange = () =>
    run(async () => {
      const file = byId("function-file").files[0];
      byId("function-file").value = "";
      if (!file) return;
      if (file.size > 1000000) throw Error("This document exceeds 1 MB.");
      await chooseImport(parseEditorDocument(await file.text()));
    });
  byId("edit-signature").onclick = () => signature(current());
  byId("new-subgraph").onclick = () => signature(null);
  byId("import-subgraph").onclick = load;
  byId("open-subgraph").onclick = () => run(async () => {
    const id = await chooseGraph(closedGraphs(), "Open a reusable graph", "Open");
    if (id) open(id);
  });

  function library(query) {
    const doc = root(),
      owner = current();
    const group = document.createElement("details");
    group.className = "mint";
    group.dataset.category = "Reusable graphs";
    group.open = true;
    const summary = document.createElement("summary");
    summary.textContent = "↗  Reusable graphs";
    group.append(summary);
    function button(label, click) {
      const b = document.createElement("button");
      b.className = "lib-block";
      b.textContent = label;
      b.onclick = click;
      group.append(b);
      return b;
    }
    for (const fn of callableFunctions(doc, owner)) {
      if (!(fn.name + " " + fn.name.replaceAll("_", " ") + " reusable graphs").toLowerCase().includes(query)) continue;
      const b = button(fn.name, () => insert(fn.id));
      b.title = "Click or drag to add the " + fn.name + " graph as a node";
      makeDraggable(b, fn.id);
    }
    return group.children.length > 1 ? group : null;
  }
  return { library };
}
