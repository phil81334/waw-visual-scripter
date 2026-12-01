import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { makeStep, newDocument } from "../ui/blocks.js";
import { compile } from "../ui/compiler.js";
import { compileGraph, connect, createNode, newGraph, parseEditorDocument } from "../ui/graph.js";
import { deleteGroup } from "../ui/graph-layout.js";
import { graphCatalog, starterCatalog } from "../ui/starter-catalog.js";

const entryPoints = new Set(["init", "main", "_main"]);

function definitions(result) {
  return result.lines.flatMap((line, index) => {
    const signature = /^([a-z_]\w*)\([^)]*\)$/.exec(line.text);
    if (!signature || result.lines[index + 1]?.text !== "{") return [];
    return [{ name: signature[1], owners: [line.id, ...(line.owners ?? [])].filter(Boolean) }];
  });
}

function assertFunctionReferences(result, label) {
  const declared = definitions(result);
  const names = declared.map(fn => fn.name);
  assert.equal(new Set(names).size, names.length, label + " emits duplicate definitions");
  // Generated local calls begin with an underscore and have no script namespace.
  const calls = result.lines.flatMap(({text}) => {
    if (text.trimStart().startsWith("//") || /^[a-z_]/.test(text)) return [];
    return [...text.replace(/"[^"]*"/g, '""').matchAll(/(?<![\w:])(_[a-z]\w*)\(/g)].map(match => match[1]);
  });
  for (const name of calls) assert.ok(names.includes(name), label + " calls missing " + name);
  for (const fn of declared.filter(fn => !entryPoints.has(fn.name))) {
    assert.ok(calls.includes(fn.name), label + " emits orphan " + fn.name);
    assert.ok(fn.owners.length, label + " emits unowned " + fn.name);
  }
}

function* behaviourItems(steps, prefix = []) {
  for (const [index, step] of steps.entries()) {
    const path = [...prefix, index];
    yield {id: step.id, path};
    if (step.steps) yield* behaviourItems(step.steps, path);
  }
}

function removeBehaviourBlock(draft, {path}) {
  const parent = path.slice(0, -1).reduce((steps, index) => steps[index].steps, draft.steps);
  const index = path.at(-1);
  const [removed] = parent.splice(index, 1);
  return () => parent.splice(index, 0, removed);
}

function graphItems(doc) {
  return [
    ...doc.nodes.filter(node => node.type !== "entry").map(node => ({id: node.id, node})),
    ...(doc.functions ?? []).flatMap(fn => fn.nodes.filter(node => !["entry", "return"].includes(node.type))
      .map(node => ({id: fn.id + "/" + node.id, node, functionId: fn.id}))),
  ];
}

function removeGraphNode(draft, {node, functionId}) {
  const graph = functionId ? draft.functions.find(fn => fn.id === functionId) : draft;
  const {nodes, wires} = graph;
  deleteGroup(graph, [node.id]);
  return () => Object.assign(graph, {nodes, wires});
}

for (const [directory, catalog, generate, items, remove, clear] of [
  ["examples", starterCatalog, compile, doc => [...behaviourItems(doc.steps)], removeBehaviourBlock,
    doc => { doc.steps = []; }],
  ["graphs", graphCatalog, compileGraph, graphItems, removeGraphNode,
    doc => deleteGroup(doc, doc.nodes.map(node => node.id))],
]) {
  test("every " + directory + " starter in every advertised mode derives its functions from visual items", () => {
    const folder = new URL("../ui/" + directory + "/", import.meta.url);
    assert.deepEqual(catalog.map(entry => entry.filename + ".wawvs").sort(), readdirSync(folder).sort());
    for (const {filename, modes} of catalog) {
      const doc = parseEditorDocument(readFileSync(new URL(filename + ".wawvs", folder), "utf8"));
      for (const mode of modes) {
        doc.mode = mode;
        const tag = filename + " in " + mode;
        const complete = generate(doc);
        assert.deepEqual(complete.issues, [], tag);
        assertFunctionReferences(complete, tag);
        const visible = items(doc);
        for (const fn of definitions(complete).filter(fn => !entryPoints.has(fn.name)))
          assert.ok(visible.some(item => fn.owners.includes(item.id)), tag + " must map " + fn.name + " to an item");

        for (const item of visible) {
          const draft = structuredClone(doc);
          const addBack = remove(draft, item);
          const reduced = generate(draft);
          assertFunctionReferences(reduced, tag + " after deleting " + item.id);
          assert.ok(reduced.lines.every(line => line.id !== item.id && !line.owners?.includes(item.id)), tag + " kept code owned by " + item.id);
          addBack();
          assert.equal(generate(draft).source, complete.source, tag + " after adding back " + item.id);
        }
        const empty = structuredClone(doc);
        clear(empty);
        assert.equal(generate(empty).source, "", tag + " after clearing Main");
      }
    }
  });
}

test("Start sequence generates a worker only while it contains runnable work in either editor", () => {
  const behaviour = newDocument();
  const block = makeStep("worker", behaviour.mode);
  behaviour.steps.push(block);
  assert.equal(compile(behaviour).source, "");
  block.steps.push(makeStep("wait", behaviour.mode));
  assert.match(compile(behaviour).source, /^_sequence_1\(\)$/m);
  block.steps[0].values.seconds = "invalid";
  assert.equal(compile(behaviour).source, "");
  block.steps = [];
  assert.equal(compile(behaviour).source, "");

  const graph = newGraph();
  const worker = createNode("worker", graph, 0, 0);
  const wait = createNode("wait", graph, 100, 0);
  graph.nodes.push(worker, wait);
  graph.wires = connect(graph, {from: "main", out: "next", to: worker.id, input: "exec"});
  assert.equal(compileGraph(graph).source, "");
  graph.wires = connect(graph, {from: worker.id, out: "body", to: wait.id, input: "exec"});
  assert.match(compileGraph(graph).source, /^_sequence_1\(\)$/m);
  deleteGroup(graph, [wait.id]);
  assert.equal(compileGraph(graph).source, "");
});
