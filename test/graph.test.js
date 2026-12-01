import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compileGraph,
  connect,
  createNode,
  graphNodes,
  newGraph,
  parseEditorDocument,
} from "../ui/graph.js";
import { compile } from "../ui/compiler.js";
import { gameModes } from "../ui/blocks.js";

function open(name, directory = "graphs") {
  const file = new URL("../ui/" + directory + "/" + name + ".wawvs", import.meta.url);
  return parseEditorDocument(readFileSync(file, "utf8"));
}

test("random reward picks once and shares the winner and the actual weapon", () => {
  const graph = open("random_player_weapon");
  const { issues, source } = compileGraph(graph);
  assert.deepEqual(issues, []);
  assert.equal(source.replace(/^\s*\/\/.*$/gm, "").match(/randomInt\(/gi).length, 1);
  assert.match(source, /if \(map_player_count > 0\)/);
  assert.match(source, /map_winner giveWeapon\(map_reward\)/);
  assert.match(source, /iPrintLn\(map_winner_name \+ " received " \+ map_reward/);
  const old = graph.wires;
  graph.wires = connect(graph, { from: "reward", out: "value", to: "announce", input: "first" });
  assert.match(compileGraph(graph).source, /iPrintLn\(map_reward \+ " received "/);
  assert.notEqual(graph.wires, old);
});

test("escalator exports the same workers, path and integration calls in both editors", () => {
  const graph = open("escalator"),
    behaviour = open("escalator", "examples");
  for (const mode of gameModes) {
    graph.mode = behaviour.mode = mode;
    const before = compileGraph(graph);
    assert.deepEqual(before.issues, []);
    assert.equal(before.source, compile(behaviour).source);
    graph.nodes.reverse();
    graph.nodes[0].x += 100;
    assert.equal(compileGraph(graph).source, before.source);
    assert.equal(compileGraph(parseEditorDocument(JSON.stringify(graph))).source, before.source);
  }
});

test("broken graphs remain editable and report missing, incompatible and out-of-scope data", () => {
  const graph = open("escalator");
  graph.wires = graph.wires.filter((w) => w.input !== "path");
  assert.ok(compileGraph(graph).issues.some((i) => i.id === "follow" && i.message.includes("Connect")));
  assert.doesNotThrow(() => parseEditorDocument(JSON.stringify(graph)));
  assert.throws(
    () => connect(graph, { from: "steps", out: "value", to: "follow", input: "path" }),
    /path value/,
  );
  assert.throws(() => connect(graph, { from: "follow", out: "next", to: "steps", input: "exec" }), /cycle/);
  graph.nodes.push(createNode("movedone", graph, 0, 0));
  const end = graph.nodes.at(-1);
  graph.wires = connect(graph, { from: "loop", out: "next", to: end.id, input: "exec" });
  graph.wires = connect(graph, { from: "loop", out: "value", to: end.id, input: "entity" });
  assert.ok(
    compileGraph(graph).issues.some((i) => i.id === end.id && i.message.includes("execution path")),
  );
});

test("branches have a separate false body and a continuation; disconnected work blocks export", () => {
  const graph = open("random_player_weapon");
  const node = createNode("wait", graph, 0, 0);
  graph.nodes.push(node);
  assert.ok(compileGraph(graph).issues.some((i) => i.id === node.id));
  graph.wires = connect(graph, { from: "branch", out: "otherwise", to: node.id, input: "exec" });
  const later = createNode("wait", graph, 0, 0);
  later.values.seconds = "3";
  graph.nodes.push(later);
  graph.wires = connect(graph, { from: "branch", out: "next", to: later.id, input: "exec" });
  const result = compileGraph(graph);
  assert.deepEqual(result.issues, []);
  assert.match(result.source, /else\s*\{[^}]*wait 0\.5;\s*\}[^}]*wait 3;/);
});

test("graph file schema rejects ambiguous connections and unknown nodes", () => {
  const graph = open("random_player_weapon");
  graph.wires.push(graph.wires[0]);
  assert.throws(() => parseEditorDocument(JSON.stringify(graph)), /conflicting/);
  const empty = newGraph();
  for (const [type, spec] of Object.entries(graphNodes)) {
    assert.ok(spec.label && spec.fields);
    if (type !== "entry") empty.nodes.push(createNode(type, empty, 5, 5));
  }
  assert.doesNotThrow(() => parseEditorDocument(JSON.stringify(empty)));
  empty.nodes[1].type = "not_a_node";
  assert.throws(() => parseEditorDocument(JSON.stringify(empty)));
});
