import { accepts, blocks, gameModes, makeStep, parseDocument, referenceKinds, supportsMode } from "./blocks.js";
import { compile } from "./compiler.js";
import { validateLayout, validCoordinate } from "./graph-layout.js";
import { graphPrimitives, numericLiteral } from "./graph-primitives.js";
import { dependencies, functionById, functionsOf, graphInterface, validateSignature } from "./graph-functions.js";

const types = [
  "find",
  "findAll",
  "players",
  "host",
  "playerName",
  "trigger",
  "link",
  "remove",
  "each",
  "worker",
  "ifFlag",
  "wait",
  "move",
  "yaw",
  "movedone",
  "loopPath",
  "follow",
  "initFlag",
  "setFlag",
  "waitFlag",
  "sound",
  "fx",
  "fxTag",
  "weaponList",
  "pick",
  "give",
  "take",
  "equip",
  "waitLoadout",
  "showMessage",
  "showValue",
  "spawnOrigin",
  "spawnModel",
];
export const graphNodes = {
  entry: { label: "Main", category: "Logic", fields: [], tip: "Start executing the graph here." },
  inputs: { label: "Inputs", category: "Graph interface", fields: [], tip: "Expose values received from the caller." },
  return: { label: "Outputs", category: "Graph interface", fields: [], tip: "Return named values to the caller." },
  ...Object.fromEntries(types.map((type) => [type, blocks[type]])),
  ...graphPrimitives,
};
const gscNames = {
  find: "getEnt get entity",
  findAll: "getEntArray get entity array",
  players: "getPlayers get_players",
  trigger: "waittill",
  link: "linkTo",
  remove: "delete",
  move: "moveTo",
  yaw: "rotateYaw",
  sound: "playSound",
  fx: "playFX",
  fxTag: "playFXOnTag",
  give: "giveWeapon",
  take: "takeWeapon",
  equip: "switchToWeapon",
};
export function graphNodeSearch(type) {
  const { label, category, tip } = graphNodes[type];
  return [label, category, tip, gscNames[type]].join(" ").toLowerCase();
}
export function availableGraphNode(type, mode) {
  return type !== "entry" && !graphNodes[type].legacy && (!blocks[type] || supportsMode(type, mode));
}
const outputTypes = {
  find: "entity",
  findAll: "array",
  players: "array",
  host: "entity",
  trigger: "entity",
  playerName: "string",
  loopPath: "path",
  give: "weapon-name",
  weaponList: "weapon-array",
  spawnOrigin: "entity",
  spawnModel: "entity",
  size: "number",
  createArray: "generic-array",
  readArrayItem: "any",
  setArrayItem: "generic-array",
  numberValue: "number",
  textValue: "string",
  getVariable: "item", // The compiler resolves the actual type at the read.
  booleanValue: "boolean",
  equalValues: "boolean",
  compareNumbers: "boolean",
  pick: "item",
  each: "item",
};
export const flowPorts = new Set(["next", "body", "otherwise"]);
export const outputKey = (type) => (type === "each" ? "item" : "as");
export function nodeSpec(node, root, owner) {
  const common = { category: "Logic", fields: [] };
  if (node.type === "call")
    return { ...common, label: functionById(root, node.functionId)?.name ?? "Missing graph" };
  if (node.type === "entry" && owner?.inputs.length && !owner.nodes.some(n => n.type === "inputs"))
    return graphNodes.inputs;
  return graphNodes[node.type];
}
export function pins(node, root, owner) {
  if (["call", "return", "inputs"].includes(node.type) || (node.type === "entry" && owner)) {
    const fn = node.type === "call" ? functionById(root, node.functionId) : owner;
    const ports = (list) => list.map((p) => ({ key: "pin_" + p.id, label: p.name, kind: p.kind }));
    if (node.type === "inputs") return { inputs: [], outputs: ports(node.ports), flows: [] };
    if (node.type === "return") return { inputs: ports(node.ports ?? fn.outputs), outputs: [], flows: [] };
    if (node.type === "entry")
      return { inputs: [], outputs: fn.nodes.some(n => n.type === "inputs") ? [] : ports(fn.inputs), flows: ["next"] };
    return { inputs: ports(fn.inputs), outputs: ports(fn.outputs), flows: ["next"] };
  }
  const spec = graphNodes[node.type];
  const inputs = spec.fields.filter(
    (f) => referenceKinds.has(f.kind) || ["weapon", "operand", "positive", "angle"].includes(f.kind),
  );
  if (node.type === "showMessage") {
    for (const key of ["first", "second"])
      inputs.push({ key, label: key === "first" ? "First value" : "Second value", kind: "scalar" });
  }
  const flows = ["next"];
  if (spec.container) flows.unshift("body");
  if (spec.alternate) flows.splice(1, 0, "otherwise");
  const output = outputTypes[node.type];
  const outputs = output
    ? [{ key: "value", label: node.type === "each" ? "Item" : node.type === "setArrayItem" ? "Updated array" : "Value", kind: output }]
    : [];
  return { inputs, flows, output, outputs };
}
const defaultGraphTitle = "My graph";
const defaultGraphFilename = "my_graph";

export function graphNamesForFirstSave(graph, name) {
  const basename = name.replace(/\.wawvs$/i, "").trim();
  const words = basename.toLowerCase().match(/[a-z0-9]+/g)?.join("_") ?? "";
  const scriptName = words && (/^[a-z]/.test(words) ? words : "graph_" + words);
  return {
    title: !graph.title.trim() || graph.title === defaultGraphTitle ? basename : graph.title,
    filename: graph.filename === defaultGraphFilename && scriptName ? scriptName.slice(0, 64) : graph.filename,
  };
}

export function newGraph(mode = "Zombies") {
  return {
    version: 1,
    mode,
    kind: "graph",
    title: defaultGraphTitle,
    filename: defaultGraphFilename,
    notes: "",
    nodes: [{ id: "main", type: "entry", x: 30, y: 40, values: {} }],
    wires: [],
  };
}
export function createNode(type, graph, x, y) {
  const values = blocks[type]
    ? makeStep(type, graph.mode).values
    : Object.fromEntries(graphNodes[type].fields.map((f) => [f.key, f.initial]));
  const key = outputKey(type);
  if (outputTypes[type] && Object.hasOwn(values, key)) {
    const base = values[key] || "reward";
    const taken = new Set(graph.nodes.map((n) => n.values[outputKey(n.type)]?.toLowerCase()));
    let name = base,
      i = 2;
    while (taken.has(name.toLowerCase())) name = base + "_" + i++;
    values[key] = name;
  }
  if (type === "showMessage") values.message = "Result: {first}";
  return ["inputs", "return"].includes(type)
    ? { id: crypto.randomUUID(), type, x, y, values, ports: [] }
    : { id: crypto.randomUUID(), type, x, y, values };
}

function inspectWire(nodes, wire, root, owner) {
  const source = nodes.get(wire.from),
    dest = nodes.get(wire.to);
  if (!source || !dest || source === dest) return "Choose two different nodes.";
  const a = pins(source, root, owner),
    b = pins(dest, root, owner);
  if (flowPorts.has(wire.out)) {
    if (!a.flows.includes(wire.out) || wire.input !== "exec" || ["entry", "inputs"].includes(dest.type))
      return "Connect a flow output to a Run input.";
  } else {
    const field = b.inputs.find((f) => f.key === wire.input);
    const output = a.outputs.find((p) => p.key === wire.out);
    if (!output || !field) return "Connect a value output to a data input.";
    const kind =
      { operand: "scalar", positive: "number", angle: "number", weapon: "weapon-name" }[field.kind] ||
      field.kind;
    if (output.kind !== "item" && !accepts(kind, output.kind))
      return kind === "generic-array" ? "This input needs an indexed array." : "This input needs a " + kind + " value.";
  }
  return "";
}

export function connect(graph, wire, root = graph) {
  const error = inspectWire(
    new Map(graph.nodes.map((n) => [n.id, n])),
    wire,
    root,
    graph === root ? null : graph,
  );
  if (error) throw Error(error);
  // Inputs have one source. A value output can feed any number of consumers.
  const wires = graph.wires.filter(
    (w) =>
      !(w.to === wire.to && w.input === wire.input) &&
      !(flowPorts.has(wire.out) && w.from === wire.from && w.out === wire.out),
  );
  const todo = [wire.to],
    visited = new Set();
  for (const id of todo) {
    if (id === wire.from) throw Error("This wire would form a cycle. Use For each for a loop.");
    if (visited.has(id)) continue;
    visited.add(id);
    for (const w of wires) {
      if (w.from === id) todo.push(w.to);
    }
  }
  return [...wires, wire];
}

export function parseEditorDocument(input) {
  if (input.length > 1_000_000) throw Error("This document exceeds 1 MB.");
  const doc = JSON.parse(input);
  if (doc?.kind !== "graph") return parseDocument(input);
  if (
    doc.version !== 1 ||
    !gameModes.includes(doc.mode) ||
    !["filename", "title", "notes"].every((k) => typeof doc[k] === "string")
  )
    throw Error("Invalid WaW graph document.");
  if (doc.functions !== undefined && (!Array.isArray(doc.functions) || doc.functions.length > 64))
    throw Error("Invalid graph function library.");
  const funcs = functionsOf(doc);
  if (new Set(funcs.map((f) => f.id)).size !== funcs.length) throw Error("Duplicate function ID.");
  for (const fn of funcs) validateSignature(fn, funcs);
  validateCanvas(doc, doc);
  for (const fn of funcs) validateCanvas(fn, doc);
  for (const fn of funcs) dependencies(doc, fn);
  return doc;
}

export function validateCanvas(doc, root) {
  const owner = root === doc ? null : doc;
  if (
    !Array.isArray(doc.nodes) ||
    doc.nodes.length > 250 ||
    !Array.isArray(doc.wires) ||
    doc.wires.length > 1500
  ) {
    throw Error("Invalid WaW graph document.");
  }
  const nodes = new Map();
  for (const n of doc.nodes) {
    if (
      !n ||
      !(
        Object.hasOwn(graphNodes, n.type) ||
        (n.type === "call" && functionById(root, n.functionId))
      ) ||
      typeof n.id !== "string" ||
      !n.id ||
      nodes.has(n.id) ||
      ![n.x, n.y].every(validCoordinate) ||
      !n.values ||
      !nodeSpec(n, root, owner).fields.every((f) => typeof n.values[f.key] === "string")
    )
      throw Error("Invalid graph node.");
    if ((n.type === "inputs" || (n.type === "return" && (!owner || n.ports !== undefined))) &&
        !Array.isArray(n.ports)) throw Error("Invalid graph interface.");
    nodes.set(n.id, n);
    n.values = Object.fromEntries(nodeSpec(n, root, owner).fields.map((f) => [f.key, n.values[f.key]]));
  }
  if (doc.nodes.filter((n) => n.type === "entry").length !== 1) throw Error("A graph needs one Main node.");
  for (const type of ["inputs", "return"]) {
    if (doc.nodes.filter(n => n.type === type).length > 1) throw Error("Use one Inputs node and one Outputs node per graph.");
  }
  const signature = graphInterface(doc);
  if (owner) {
    validateSignature({ ...owner, ...signature }, []);
    if (signature.outputs.length && !doc.nodes.some(n => n.type === "return"))
      throw Error("A graph with return values needs an Outputs node.");
    if (JSON.stringify(signature.inputs) !== JSON.stringify(owner.inputs) ||
        JSON.stringify(signature.outputs) !== JSON.stringify(owner.outputs))
      throw Error("A copied graph's pins must match its nodes.");
  } else validateSignature({ id: "graph", name: "graph", ...signature }, []);
  const occupied = new Set();
  for (const w of doc.wires) {
    if (!w || inspectWire(nodes, w, root, owner)) throw Error("Invalid graph wire.");
    const slots = [[w.to, w.input, "in"]];
    if (flowPorts.has(w.out)) slots.push([w.from, w.out, "out"]);
    for (const slot of slots) {
      const key = JSON.stringify(slot);
      if (occupied.has(key)) throw Error("A graph pin has conflicting wires.");
      occupied.add(key);
    }
  }
  validateLayout(doc);
}

// Reconcile only wires whose pin disappeared or whose type became incompatible.
export function reconcileFunctionWires(root) {
  for (const graph of [root, ...functionsOf(root)]) {
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
    graph.wires = graph.wires.filter((w) => !inspectWire(nodes, w, root, root === graph ? null : graph));
  }
}

function lowerCanvas(doc, root, issues) {
  const owner = doc === root ? null : doc;
  const signature = owner ?? { name: root.title, ...graphInterface(root) };
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const visited = new Set();
  const scopedId = (n) => (owner ? owner.id + "/" + n.id : n.id);
  const bindingsByNode = new Map();
  const usedNames = new Set(doc.nodes.flatMap((n) => Object.values(n.values)).map((v) => v.toLowerCase()));
  for (const p of signature.inputs) usedNames.add(p.name.toLowerCase());
  function callOutputs(n, fn) {
    const bindings = new Map();
    for (const p of fn.outputs) {
      const base = p.name.toLowerCase();
      let name = base;
      for (let i = 2; usedNames.has(name); i++) name = base + "_" + i;
      usedNames.add(name);
      bindings.set("pin_" + p.id, name);
    }
    bindingsByNode.set(n.id, bindings);
    return [...bindings.values()];
  }
  const inputs = new Map(),
    outputs = new Map();
  for (const w of doc.wires) {
    if (!flowPorts.has(w.out)) {
      if (!inputs.has(w.to)) inputs.set(w.to, new Map());
      inputs.get(w.to).set(w.input, w);
    } else {
      if (!outputs.has(w.from)) outputs.set(w.from, new Map());
      outputs.get(w.from).set(w.out, nodes.get(w.to));
    }
  }
  const next = (n, port) => outputs.get(n.id)?.get(port);
  const error = (n, message) =>
    issues.push({
      id: scopedId(n),
      message: (owner ? owner.name + " · " : "") + nodeSpec(n, root, owner).label + " · " + message,
    });
  function walk(first, inherited, depth) {
    const steps = [],
      available = new Set(inherited);
    for (let n = first; n; n = next(n, "next")) {
      if (visited.has(n.id) || depth > 16) {
        error(n, "Cyclic or excessively nested flow.");
        break;
      }
      visited.add(n.id);
      const firstIssue = issues.length;
      const values = { ...n.values };
      const data = inputs.get(n.id);
      const bindings = new Map();
      const numericInputs = {};
      for (const f of pins(n, root, owner).inputs) {
        const wire = data?.get(f.key);
        const source = wire && nodes.get(wire.from);
        if (!source) {
          if (f.kind === "operand" && !numericLiteral.test(values[f.key]))
            error(n, "Wire " + f.label + " or enter a number.");
          if (
            (referenceKinds.has(f.kind) || n.type === "call" || n.type === "return") &&
            n.type !== "showMessage"
          ) {
            values[f.key] = "";
            error(n, "Connect the " + f.label + " input.");
          }
          continue;
        }
        if (!available.has(source.id))
          error(n, f.label + " must come from an earlier node in this execution path.");
        const name =
          bindingsByNode.get(source.id)?.get(wire.out) ?? source.values[outputKey(source.type)] ?? "";
        if (n.type === "showMessage") bindings.set(f.key, name);
        else if (["positive", "angle"].includes(f.kind)) numericInputs[f.key] = name;
        else values[f.key] = f.kind === "weapon" ? "$" + name : name;
      }
      if (n.type === "showMessage") {
        values.message = values.message.replace(/\{([a-z][a-z0-9_]*)\}/gi, (token, key) => {
          if (bindings.has(key)) return "{" + bindings.get(key) + "}";
          error(n, "Connect a value for " + token + " (use {first} or {second}).");
          return token;
        });
      }
      const step = { id: scopedId(n), type: n.type, values };
      if (n.type === "setArrayItem") bindingsByNode.set(n.id, new Map([["value", values.array]]));
      if (Object.keys(numericInputs).length) step.numericInputs = numericInputs;
      if (n.type === "call" || n.type === "return") {
        const fn = n.type === "return" ? signature : functionById(root, n.functionId);
        step.fn = fn;
        const ports = n.type === "return" ? fn.outputs : fn.inputs;
        step.args = ports.map((p) => values["pin_" + p.id] || "");
        if (n.type === "call") step.results = callOutputs(n, fn);
        else if (depth) error(n, "Connect Outputs to the top-level flow so every path reaches it.");
      }
      if (issues.length > firstIssue) step.hasWiringError = true;
      if (nodeSpec(n, root, owner).container) {
        const inner = new Set(available);
        if (n.type === "each") inner.add(n.id);
        step.steps = walk(next(n, "body"), inner, depth + 1);
        if (nodeSpec(n, root, owner).alternate) step.otherwise = walk(next(n, "otherwise"), inner, depth + 1);
      }
      if (n.type !== "each") available.add(n.id);
      steps.push(step);
    }
    return steps;
  }
  const main = doc.nodes.find((n) => n.type === "entry");
  const inputNode = doc.nodes.find(n => n.type === "inputs") ?? main;
  visited.add(main.id);
  visited.add(inputNode.id);
  bindingsByNode.set(inputNode.id, new Map(signature.inputs.map(p => ["pin_" + p.id, p.name])));
  const steps = walk(next(main, "next"), visited, 0);
  for (const n of doc.nodes)
    if (!visited.has(n.id)) error(n, "Connect this node to the flow from Main or remove it.");
  if (!next(main, "next") && (!owner || doc.nodes.length > 1)) error(main, "Connect Next to a node to begin.");
  return steps;
}

export function compileGraph(doc) {
  const issues = [];
  const steps = lowerCanvas(doc, doc, issues);
  const result = compile({ ...doc, steps }, {
    entryId: doc.nodes.find((n) => n.type === "entry").id,
    inputId: doc.nodes.find(n => n.type === "inputs")?.id,
    rootSignature: graphInterface(doc),
    lowerFunction: (fn) => lowerCanvas(fn, doc, issues),
  });
  if (!steps.length) result.issues = result.issues.filter((i) => i.message !== "Add a block to begin.");
  result.issues.unshift(...issues);
  return result;
}
