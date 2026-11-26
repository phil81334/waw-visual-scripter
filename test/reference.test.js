import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => JSON.parse(readFileSync(new URL("../ui/reference/" + file, import.meta.url), "utf8"));

test("mode evidence keeps shared calls and identically named module helpers distinct", () => {
  const {modeSources} = read("evidence.json");
  const entries = [...read("functions.json"), ...read("utilities.json")];
  const keys = entries.map(fn => ((fn.module ? fn.module + "::" : "") + fn.name).toLowerCase());
  assert.deepEqual(new Set(Object.keys(modeSources)), new Set(keys));
  for (const sources of Object.values(modeSources)) {
    for (const [mode, location] of Object.entries(sources)) {
      assert.ok(["Single player", "Multiplayer", "Zombies"].includes(mode));
      assert.match(location, /^raw\/maps\/.+\.gsc:\d+$/);
    }
  }
  assert.deepEqual(Object.keys(modeSources["maps\\mp\\_utility::get_players"]), ["Multiplayer"]);
  assert.ok(modeSources["maps\\_utility::get_players"].Zombies);
  assert.ok(modeSources["maps\\_utility::get_players"]["Single player"]);
  assert.equal(modeSources["maps\\_utility::get_players"].Multiplayer, undefined);
  assert.deepEqual(modeSources["maps\\_utility_code::wait_for_trigger"], {});
});

test("utility entries have qualified examples and separate definition and caller citations", () => {
  const utilities = read("utilities.json");
  const names = new Set();
  for (const fn of utilities) {
    const qualified = fn.module + "::" + fn.name;
    assert.ok(!names.has(qualified.toLowerCase()), qualified);
    names.add(qualified.toLowerCase());
    assert.ok(fn.example.includes(qualified + "("), qualified);
    assert.ok(fn.category && fn.purpose && fn.returns);
    for (const param of fn.parameters) assert.ok(param.name && param.detail);
    assert.equal(fn.definition.split(":")[0], "raw/" + fn.module.replaceAll("\\", "/") + ".gsc");
    for (const location of [fn.definition, fn.source]) assert.match(location, /^raw\/.+\.gsc:[1-9]\d*$/);
    assert.notEqual(fn.definition, fn.source);
  }
});

test("every published function has a stock World at War call site", () => {
  const functions = read("functions.json");
  const { sources } = read("evidence.json");
  const names = functions.map(fn => fn.name.toLowerCase());
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(new Set(names), new Set(Object.keys(sources)));
  for (const fn of functions) {
    assert.ok(fn.category && fn.purpose && fn.returns);
    assert.ok(fn.example.toLowerCase().includes(fn.name.toLowerCase() + "("), fn.name);
    assert.equal(fn.parameters.length, fn.arity);
    for (const p of fn.parameters) assert.ok(p.name && p.detail);
  }
  for (const path of Object.values(sources)) assert.match(path, /^raw\/.+\.gsc:[1-9]\d*$/i);
});
