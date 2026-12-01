import assert from "node:assert/strict";
import test from "node:test";
import { compileGraph, createNode, newGraph, parseEditorDocument } from "../ui/graph.js";
import { copyGroup, deleteGroup, pasteGroup, withChildren } from "../ui/graph-layout.js";

function example() {
  const doc = newGraph();
  const players = createNode("players", doc, -60, -30);
  const pick = createNode("pick", doc, 160, 10);
  players.parent = "inner";
  pick.parent = "outer";
  doc.nodes.push(players, pick);
  doc.frames = [
    { id: "outer", x: -100, y: -100, width: 520, height: 330, title: "Reward" },
    { id: "inner", parent: "outer", x: -80, y: -70, width: 210, height: 150, title: "Players" },
  ];
  doc.comments = [{ id: "note", parent: "inner", x: -50, y: 30, text: "Wait for the starting group." }];
  doc.wires = [
    { from: "main", out: "next", to: players.id, input: "exec" },
    { from: players.id, out: "next", to: pick.id, input: "exec" },
    { from: players.id, out: "value", to: pick.id, input: "array" },
  ];
  return { doc, players, pick };
}

test("frame contents persist across saves and do not affect the generated script", () => {
  const {doc,players,pick} = example();
  const loaded = parseEditorDocument(JSON.stringify(doc));
  assert.deepEqual(loaded,doc);
  assert.deepEqual(withChildren(loaded, ["outer","inner"]),new Set(["outer","inner","note",players.id,pick.id]));
  const gsc = compileGraph(loaded).source;
  deleteGroup(loaded, new Set(["inner"]));
  assert.equal(loaded.nodes[1].parent,"outer");
  assert.equal(loaded.comments[0].parent,"outer");
  assert.equal(compileGraph(loaded).source,gsc);
  deleteGroup(loaded,new Set(["outer","main"]));
  assert.equal(loaded.nodes.length,3);
  assert.equal(loaded.nodes[1].parent,undefined);
  assert.deepEqual(parseEditorDocument(JSON.stringify(loaded)).wires,doc.wires);
});

test("copying a nested selection remaps internal wires, parents and variable names once", () => {
  const {doc,players}=example();
  const group=copyGroup(doc,new Set(["outer",players.id,"main"]));
  const [root]=pasteGroup(doc,group,80,40);
  assert.deepEqual([doc.nodes.length,doc.frames.length,doc.comments.length,doc.wires.length],[5,4,2,5]);
  const inner=doc.frames.find(f=>f.parent===root);
  const producer=doc.nodes.find(n=>n.parent===inner.id);
  const consumer=doc.nodes.find(n=>n.parent===root);
  assert.equal(producer.values.as,"players_2");
  assert.equal(producer.x,players.x+80);
  assert.ok(doc.wires.some(w=>w.from===producer.id && w.to===consumer.id && w.input==="array"));
  assert.ok(doc.comments.some(c=>c.parent===inner.id));
  assert.doesNotThrow(()=>parseEditorDocument(JSON.stringify(doc)));
  deleteGroup(doc,new Set([producer.id]));
  assert.ok(!doc.wires.some(w=>w.from===producer.id || w.to===producer.id));
});
test("reject invalid frame references, cycles and layout ID collisions",()=>{
  for (const change of [d=>d.frames[0].parent="inner",d=>d.comments[0].parent="missing",
    d=>d.frames[0].id=d.nodes[0].id,d=>d.frames[0].width=-1]) {
    const {doc}=example();change(doc);
    assert.throws(()=>parseEditorDocument(JSON.stringify(doc)));
  }
});
