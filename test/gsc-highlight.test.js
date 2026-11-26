import test from "node:test";
import assert from "node:assert/strict";
import { highlightGscLine } from "../ui/gsc-highlight.js";

function styled(line) {
  const tokens = [...highlightGscLine(line)];
  assert.equal(tokens.map(([, word]) => word).join(""), line);
  return tokens.filter(([kind]) => kind);
}

test("movement calls distinguish the receiver, engine method, integer and float", () => {
  assert.deepEqual(styled("    map_hinge rotateYaw(-90, 1.0);"), [
    ["variable", "map_hinge"], ["engine-call", "rotateYaw"], ["integer", "90"], ["float", "1.0"],
  ]);
});

test("strings and trailing comments take precedence over code-like text", () => {
  assert.deepEqual(styled(String.raw`trig waittill("a\"//42", player); // moveTo(3, .5)`), [
    ["variable", "trig"], ["keyword", "waittill"], ["string", '"a\\"//42"'],
    ["variable", "player"], ["comment", "// moveTo(3, .5)"],
  ]);
});

test("qualified calls, generated helpers, properties and engine names have distinct roles", () => {
  assert.deepEqual(styled("level thread _main();"), [
    ["builtin", "level"], ["keyword", "thread"], ["script-call", "_main"],
  ]);
  assert.deepEqual(styled("common_scripts\\utility::vectorScale(path.forward, .5);"), [
    ["namespace", "common_scripts\\utility"], ["module-call", "vectorScale"],
    ["variable", "path"], ["member", "forward"], ["float", ".5"],
  ]);
  assert.deepEqual(styled("if (IsDefined(moveTo)) return;"), [
    ["keyword", "if"], ["engine-call", "IsDefined"], ["variable", "moveTo"], ["keyword", "return"],
  ]);
});
