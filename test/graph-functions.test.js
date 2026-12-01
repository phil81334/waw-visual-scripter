import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compileGraph,
  connect,
  createNode,
  newGraph,
  parseEditorDocument,
  reconcileFunctionWires,
} from "../ui/graph.js";
import { extractGraph, importFunction, importGraph } from "../ui/graph-functions.js";
import { deleteGroup } from "../ui/graph-layout.js";

const starter = () =>
  parseEditorDocument(readFileSync(new URL("../ui/graphs/count_group.wawvs", import.meta.url), "utf8"));
const roundTrip = (doc) => parseEditorDocument(JSON.stringify(doc));
const wire = (from, out, to, input) => ({ from, out, to, input });
const flow = (from, to) => wire(from, "next", to, "exec");
const call = (id, fn) => ({ id, type: "call", functionId: fn.id, x: 0, y: 0, values: {} });

function legacyFunction(name) {
  const entry = { id: "start", type: "entry", x: 20, y: 40, values: {} };
  const end = { id: "end", type: "return", x: 350, y: 40, values: {} };
  return { id: name, name, inputs: [], outputs: [], nodes: [entry, end], wires: [flow(entry.id, end.id)] };
}

test("two caller instances share one definition and keep independent typed outputs", () => {
  const doc = starter(),
    fn = doc.functions[0];
  for (const mode of ["Single player", "Multiplayer", "Zombies"]) {
    doc.mode = mode;
    assert.deepEqual(compileGraph(doc).issues, []);
  }
  doc.nodes.push(call("again", fn));
  doc.wires = doc.wires.filter((w) => !(w.from === "count" && w.out === "next"));
  doc.wires.push(
    flow("count", "again"),
    flow("again", "message"),
    wire("group", "value", "again", "pin_items"),
    wire("again", "pin_count", "message", "second"),
  );
  doc.nodes.find((n) => n.id === "message").values.message = "{first} and {second}";
  const { issues, source } = compileGraph(roundTrip(doc));
  assert.deepEqual(issues, []);
  assert.match(source, /map_count = _fn_count_group\(map_members\);/);
  assert.match(source, /map_count_2 = _fn_count_group\(map_members\);/);
  assert.equal(source.match(/^_fn_count_group\(/gm).length, 1);
  assert.match(source, /return map_length;/);
  deleteGroup(doc, ["again", "message"]);
  assert.match(compileGraph(doc).source, /^_fn_count_group\(/m);
  deleteGroup(doc, ["count"]);
  assert.doesNotMatch(compileGraph(doc).source, /_fn_count_group/);
});

test("multiple outputs pack and unpack once; pin and function renames preserve all wires", () => {
  const doc = starter(),
    fn = doc.functions[0];
  fn.outputs.push({ id: "original", name: "original", kind: "array" });
  fn.wires.push(wire("start", "pin_items", "end", "pin_original"));
  fn.name = "measure";
  fn.inputs[0].name = "objects";
  fn.outputs[0].name = "total";
  const before = JSON.stringify([doc.wires, fn.wires]);
  reconcileFunctionWires(doc);
  assert.equal(JSON.stringify([doc.wires, fn.wires]), before);
  const { issues, source } = compileGraph(roundTrip(doc));
  assert.deepEqual(issues, []);
  assert.match(source, /function_result = _fn_measure\(map_members\);/);
  assert.match(source, /map_total = function_result\[0\];/);
  assert.match(source, /function_outputs\[1\] = map_objects;/);
  fn.inputs[0].kind = "string";
  reconcileFunctionWires(doc);
  assert.ok(!doc.wires.some((w) => w.input === "pin_items"));
  assert.ok(compileGraph(doc).issues.length);
});

test("Count a group generates only reachable nodes and identifies the owners of the function code", () => {
  const doc = starter();
  const fn = doc.functions[0];
  const initial = compileGraph(doc);
  const signature = initial.lines.find(line => line.text.startsWith("_fn_count_group("));
  const implementation = initial.lines.find(line => line.text.includes("map_items.size"));
  assert.equal(signature.id, fn.id + "/start");
  assert.equal(implementation.id, fn.id + "/length");
  assert.deepEqual(signature.owners, ["count"]);
  assert.deepEqual(implementation.owners, ["count"]);
  assert.deepEqual(initial.targetnames, ["group_member"]);

  // An unattached call can stay in the draft without keeping its definition in the output.
  doc.wires = doc.wires.filter(w => !(w.to === "count" && w.input === "exec"));
  const detached = compileGraph(doc);
  assert.doesNotMatch(detached.source, /_fn_count_group|Group size/);
  assert.deepEqual(detached.targetnames, ["group_member"]);

  doc.nodes = doc.nodes.filter(n => n.type === "entry");
  doc.wires = [];
  const empty = compileGraph(roundTrip(doc));
  assert.equal(empty.source, "");
  assert.deepEqual(empty.targetnames, []);
  assert.equal(doc.functions.length, 1);
});

test("dependency imports carry nested calls, resolve local name conflicts and reject indirect recursion", () => {
  const src = starter(),
    count = src.functions[0];
  const wrapper = legacyFunction("announce_count");
  wrapper.nodes = structuredClone(src.nodes);
  wrapper.nodes.push({ id: "done", type: "return", values: {}, x: 0, y: 0 });
  wrapper.wires = [...structuredClone(src.wires), flow("message", "done")];
  src.functions.push(wrapper);
  const dest = newGraph();
  dest.functions = [structuredClone(count)];
  const { copies, id } = importFunction(src, wrapper.id, dest);
  dest.functions.push(...copies);
  dest.nodes.push(call("run", { id }));
  dest.wires.push(flow("main", "run"));
  const { source, issues } = compileGraph(roundTrip(dest));
  assert.deepEqual(issues, []);
  assert.match(source, /_fn_announce_count\(\);/);
  assert.match(source, /= _fn_count_group_2\(map_members\);/);
  assert.ok(!source.includes(" = _fn_announce_count("));
  count.nodes.push(call("recurse", wrapper));
  assert.throws(() => roundTrip(src), /cannot call itself/);
  src.functions.pop();
  assert.throws(() => roundTrip(src), /Invalid graph node/);
});

test("function calls in workers capture arguments; function assets enter the shared precache", () => {
  const doc = starter(),
    fn = doc.functions[0];
  doc.nodes.push({ id: "worker", type: "worker", values: {}, x: 0, y: 0 });
  doc.wires = doc.wires.filter((w) => !(w.from === "group" && w.out === "next"));
  doc.wires.push(flow("group", "worker"), wire("worker", "body", "count", "exec"));
  fn.nodes.push({
    id: "inventory",
    type: "give",
    values: { player: "", weapon: "zombie_colt", as: "granted" },
    x: 0,
    y: 0,
  });
  fn.inputs.push({ id: "player", kind: "entity", name: "recipient" });
  doc.nodes.push({
    id: "person",
    type: "find",
    values: { target: "recipient", as: "recipient" },
    x: 0,
    y: 0,
  });
  doc.wires = doc.wires.filter((w) => !(w.from === "main" && w.out === "next"));
  doc.wires.push(
    flow("main", "person"),
    flow("person", "group"),
    wire("person", "value", "count", "pin_player"),
  );
  fn.wires = fn.wires.filter((w) => !(w.from === "length" && w.out === "next"));
  fn.wires.push(
    flow("length", "inventory"),
    flow("inventory", "end"),
    wire("start", "pin_player", "inventory", "player"),
  );
  const { source, issues } = compileGraph(roundTrip(doc));
  assert.deepEqual(issues, []);
  assert.match(source, /thread _sequence_1\(map_recipient, map_members\);/);
  assert.match(source, /precacheItem\("zombie_colt"\);/);
  doc.nodes = doc.nodes.filter(n => n.id !== "count" && n.id !== "message");
  doc.wires = doc.wires.filter(w => !["count", "message"].includes(w.from) && !["count", "message"].includes(w.to));
  const unused = compileGraph(doc);
  assert.doesNotMatch(unused.source, /_fn_count_group|precacheItem/);
  assert.match(unused.pre, /No precache call/);
});

test("a literal argument can control the duration of a reusable wait", () => {
  const doc = newGraph(),
    fn = legacyFunction("delay");
  fn.inputs.push({ id: "duration", name: "duration", kind: "number" });
  const [entry, end] = fn.nodes;
  const wait = createNode("wait", doc, 0, 0);
  fn.nodes.push(wait);
  fn.wires = [
    flow(entry.id, wait.id),
    flow(wait.id, end.id),
    wire(entry.id, "pin_duration", wait.id, "seconds"),
  ];
  doc.functions = [fn];
  const number = createNode("numberValue", doc, 0, 0);
  number.values.literal = "0.25";
  doc.nodes.push(number, call("delay", fn));
  doc.wires = [
    flow("main", number.id),
    flow(number.id, "delay"),
    wire(number.id, "value", "delay", "pin_duration"),
  ];
  const result = compileGraph(roundTrip(doc));
  assert.deepEqual(result.issues, []);
  assert.match(result.source, /map_number = 0\.25;/);
  assert.match(result.source, /_fn_delay\(map_number\);/);
  assert.match(result.source, /wait map_duration;/);
  const text = createNode("textValue", doc, 0, 0);
  doc.nodes.push(text);
  assert.throws(() => connect(doc, wire(text.id, "value", "delay", "pin_duration")), /needs a number/);
});

test("indexed array primitives compose into a reusable append and return", () => {
  const append = newGraph();
  append.title = "Append";
  append.filename = "append";
  const input = createNode("inputs", append, 0, 0);
  input.ports = [
    { id: "items", name: "items", kind: "generic-array" },
    { id: "item", name: "item", kind: "any" },
  ];
  const end = createNode("return", append, 0, 0);
  end.ports = [{ id: "updated", name: "updated", kind: "generic-array" }];
  const length = createNode("size", append, 0, 0);
  const write = createNode("setArrayItem", append, 0, 0);
  append.nodes.push(input, end, length, write);
  for (const connection of [
    flow("main", length.id),
    flow(length.id, write.id),
    flow(write.id, end.id),
    wire(input.id, "pin_items", length.id, "array"),
    wire(input.id, "pin_items", write.id, "array"),
    wire(input.id, "pin_item", write.id, "item"),
    wire(length.id, "value", write.id, "index"),
    wire(write.id, "value", end.id, "pin_updated"),
  ]) append.wires = connect(append, connection);

  const saved = roundTrip(append);
  const standalone = compileGraph(saved);
  assert.deepEqual(standalone.issues, []);
  assert.match(standalone.source, /^main\(map_items, map_item\)$/m);
  assert.match(standalone.source, /return map_items;/);
  assert.match(standalone.post, /result = maps\\append::main\(items, item\);/);
  assert.throws(() => connect(append, flow("main", input.id)), /Run input/);

  const doc = newGraph();
  const { id, copies } = importGraph(saved, doc);
  doc.functions = copies;

  const array = createNode("createArray", doc, 0, 0);
  const text = createNode("textValue", doc, 0, 0);
  const use = call("append_here", { id });
  const index = createNode("numberValue", doc, 0, 0);
  index.values.literal = "0";
  const read = createNode("readArrayItem", doc, 0, 0);
  doc.nodes.push(array, text, use, index, read);
  for (const connection of [
    flow("main", array.id),
    flow(array.id, text.id),
    flow(text.id, use.id),
    flow(use.id, index.id),
    flow(index.id, read.id),
    wire(array.id, "value", use.id, "pin_items"),
    wire(text.id, "value", use.id, "pin_item"),
    wire(use.id, "pin_updated", read.id, "array"),
    wire(index.id, "value", read.id, "index"),
  ]) doc.wires = connect(doc, connection);

  const { source, issues } = compileGraph(roundTrip(doc));
  assert.deepEqual(issues, []);
  assert.match(source, /map_items = \[\];/);
  assert.match(source, /map_updated = _fn_append\(map_items, map_text\);/);
  assert.match(source, /map_length = map_items\.size;[\s\S]*map_items\[map_length\] = map_item;[\s\S]*return map_items;/);
  assert.match(source, /map_item = map_updated\[map_number\];/);
  assert.throws(() => connect(doc, wire(text.id, "value", use.id, "pin_items")), /needs an indexed array/);
  assert.throws(() => connect(doc, wire(text.id, "value", read.id, "index")), /needs a number/);

  deleteGroup(append, [input.id, end.id]);
  assert.ok(append.nodes.every(n => !["inputs", "return"].includes(n.type)));
  assert.doesNotThrow(() => roundTrip(append));
  assert.ok(compileGraph(append).issues.some(issue => issue.message.includes("Connect the Array input")));
});

test("an ordinary graph can be called with no data pins and brings along its dependencies", () => {
  const graph = starter();
  const standalone = extractGraph(graph, graph.functions[0]);
  assert.match(compileGraph(roundTrip(standalone)).source, /^main\(map_items\)$/m);
  assert.deepEqual(compileGraph(standalone).issues, []);

  const target = newGraph();
  const { id, copies } = importGraph(graph, target);
  target.functions = copies;
  target.nodes.push(call("run", { id }));
  target.wires.push(flow("main", "run"));
  const { source, issues } = compileGraph(roundTrip(target));
  assert.deepEqual(issues, []);
  assert.match(source, /_fn_count_a_group\(\);/);
  assert.match(source, /_fn_count_group\(map_members\);/);
  assert.equal(copies.length, 2);
  assert.ok(copies.every(fn => fn.id !== graph.functions[0].id));

  const empty = newGraph();
  empty.title = "Empty";
  const imported = importGraph(empty, target);
  target.functions.push(...imported.copies);
  target.nodes.push(call("noop", imported));
  target.wires.push(flow("run", "noop"));
  assert.deepEqual(compileGraph(roundTrip(target)).issues, []);
});
