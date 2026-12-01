export const portTypes = new Map([
  ["any", "Any value"],
  ["generic-array", "Array"],
  ["entity", "Entity / player"],
  ["array", "Entity list"],
  ["number", "Number"],
  ["boolean", "Boolean"],
  ["scalar", "Text or number"],
  ["string", "Text"],
  ["weapon-name", "Weapon name"],
  ["weapon-array", "Weapon list"],
  ["path", "Movement path"],
]);
const namePattern = /^[a-z][a-z0-9_]{0,39}$/i;
const validId = (id) => typeof id === "string" && /^[a-z0-9_-]{1,80}$/i.test(id);
export const boundary = (n) => ["entry", "inputs", "return"].includes(n.type);
export const functionsOf = (doc) => doc.functions ?? [];
export const functionById = (doc, id) => functionsOf(doc).find((fn) => fn.id === id);
export const symbolFor = (fn) => "_fn_" + fn.name.toLowerCase();

export function graphInterface(graph) {
  return {
    inputs: graph.nodes.find(n => n.type === "inputs")?.ports ?? (graph.kind === "graph" ? [] : graph.inputs ?? []),
    outputs: graph.nodes.find(n => n.type === "return")?.ports ?? (graph.kind === "graph" ? [] : graph.outputs ?? []),
  };
}

export function validateSignature(fn, others) {
  if (!validId(fn.id) || !namePattern.test(fn.name) || typeof fn.name !== "string")
    throw Error(
      "Give the graph a name starting with a letter (up to 40 letters, digits or underscores).",
    );
  if (others.some((other) => other.id !== fn.id && other.name.toLowerCase() === fn.name.toLowerCase()))
    throw Error("A graph already uses that name.");
  const ids = new Set();
  for (const ports of [fn.inputs, fn.outputs]) {
    if (!Array.isArray(ports) || ports.length > 16) throw Error("Use up to 16 pins per side.");
    const names = new Set();
    for (const p of ports) {
      if (!p || !validId(p.id) || ids.has(p.id) || !portTypes.has(p.kind))
        throw Error("Invalid graph pin.");
      if (typeof p.name !== "string" || !namePattern.test(p.name) || names.has(p.name.toLowerCase()))
        throw Error(
          "Give each pin on this side a unique name starting with a letter (up to 40 characters).",
        );
      names.add(p.name.toLowerCase());
      ids.add(p.id);
    }
  }
}

// References use stable IDs so renaming functions or pins preserves their wires.
export function dependencies(doc, fn) {
  const found = new Set(),
    visiting = new Set();
  function visit(current) {
    if (visiting.has(current.id))
      throw Error("A function cannot call itself, directly or through another function.");
    if (found.has(current.id)) return;
    visiting.add(current.id);
    for (const n of current.nodes) {
      if (n.type !== "call") continue;
      const target = functionById(doc, n.functionId);
      if (!target) throw Error("This call refers to a missing function.");
      visit(target);
    }
    visiting.delete(current.id);
    found.add(current.id);
  }
  visit(fn);
  return found;
}

// A library import is a snapshot. Remap the whole dependency closure together,
// including calls inside other functions. The destination remains portable.
export function importFunction(source, id, destination) {
  const fn = functionById(source, id);
  if (!fn) throw Error("Choose a graph to import.");
  const ids = dependencies(source, fn);
  if (ids.size + functionsOf(destination).length > 64) throw Error("Use up to 64 graph definitions per document.");
  const remap = new Map([...ids].map((old) => [old, crypto.randomUUID()]));
  const names = new Set(functionsOf(destination).map((f) => f.name.toLowerCase()));
  const copies = [...ids].map((old) => {
    const copy = structuredClone(functionById(source, old));
    copy.id = remap.get(old);
    const base = copy.name;
    for (let i = 2; names.has(copy.name.toLowerCase()); i++) {
      const suffix = "_" + i;
      copy.name = base.slice(0, 40 - suffix.length) + suffix;
    }
    names.add(copy.name.toLowerCase());
    for (const n of copy.nodes) if (n.type === "call") n.functionId = remap.get(n.functionId);
    return copy;
  });
  return { copies, id: remap.get(id) };
}

export function importGraph(source, destination) {
  const base = source.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  const id = crypto.randomUUID();
  const graph = {
    id,
    name: namePattern.test(base) ? base : namePattern.test(source.filename.slice(0, 40)) ? source.filename.slice(0, 40) : "graph",
    ...graphInterface(source),
    nodes: source.nodes, wires: source.wires, frames: source.frames, comments: source.comments,
  };
  return importFunction({ functions: [...functionsOf(source), graph] }, id, destination);
}

// Copies already embedded in a document can be opened as ordinary graphs.
export function extractGraph(source, fn) {
  const graph = structuredClone(fn);
  const { inputs, outputs } = graphInterface(graph);
  const main = graph.nodes.find(n => n.type === "entry");
  if (inputs.length && !graph.nodes.some(n => n.type === "inputs")) {
    const id = crypto.randomUUID();
    graph.nodes.push({ id, type: "inputs", x: main.x, y: Math.min(1_000_000, main.y + 100), values: {}, ports: inputs });
    for (const wire of graph.wires) {
      if (wire.from === main.id && wire.out.startsWith("pin_")) wire.from = id;
    }
  }
  const end = graph.nodes.find(n => n.type === "return");
  if (end) end.ports = outputs;
  const used = dependencies(source, fn);
  used.delete(fn.id);
  return {
    version: 1, kind: "graph", mode: source.mode, title: fn.name, filename: fn.name.toLowerCase(), notes: "",
    nodes: graph.nodes, wires: graph.wires, frames: graph.frames ?? [], comments: graph.comments ?? [],
    functions: structuredClone(functionsOf(source).filter(dependency => used.has(dependency.id))),
  };
}
