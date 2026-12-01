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
import { importFunction, newFunction } from "../ui/graph-functions.js";

const starter = () =>
  parseEditorDocument(readFileSync(new URL("../ui/graphs/count_group.wawvs", import.meta.url), "utf8"));
const roundTrip = (doc) => parseEditorDocument(JSON.stringify(doc));
const wire = (from, out, to, input) => ({ from, out, to, input });
const flow = (from, to) => wire(from, "next", to, "exec");
const call = (id, fn) => ({ id, type: "call", functionId: fn.id, x: 0, y: 0, values: {} });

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

test("dependency imports carry nested calls, resolve local name conflicts and reject indirect recursion", () => {
  const src = starter(),
    count = src.functions[0];
  const wrapper = newFunction();
  wrapper.name = "announce_count";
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
});

test("a literal argument can control the duration of a reusable wait", () => {
  const doc = newGraph(),
    fn = newFunction();
  fn.name = "delay";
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
