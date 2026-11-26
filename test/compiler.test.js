import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { makeStep, newDocument, parseDocument } from "../ui/blocks.js";
import { compile } from "../ui/compiler.js";

function starter(name) {
  const file = new URL("../ui/examples/" + name + ".wawvs", import.meta.url);
  return parseDocument(readFileSync(file, "utf8"));
}

test("every starter in the picker is openable and exports one valid document", () => {
  const directory = new URL("../ui/examples/", import.meta.url);
  const picker = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
  const names = Array.from(picker.matchAll(/<option value="([a-z_]+)"[^>]*>/g), m => m[1]);
  assert.deepEqual(names.map(n => n + ".wawvs").sort(), readdirSync(directory).sort());
  for (const name of names) {
    const doc = starter(name);
    assert.equal(doc.filename, name);
    assert.deepEqual(parseDocument(JSON.stringify(doc)), doc);
    assert.deepEqual(compile(doc).issues, [], name);
  }
});

test("mode-specific starters round-trip and generate matching setup and GSC", () => {
  for (const [mode, dir, loader, name] of [
    ["Single player", "maps", "maps\\_load", "sp_supply_cache"],
    ["Multiplayer", "maps\\mp", "maps\\mp\\_load", "mp_supply_pickup"],
  ]) {
    const doc = starter(name);
    assert.equal(doc.mode, mode);
    const {pre, post, source, issues} = compile(doc);
    assert.deepEqual(issues, []);
    for (const [guide, fn] of [[pre, "init"], [post, "main"]]) {
      const call = dir + "\\" + name + "::" + fn + "();";
      assert.ok(guide.includes(call) && source.includes(call));
      assert.ok(guide.includes(loader + "::main()"));
    }
    assert.doesNotMatch(source, /zombie|UGX/i);
    assert.ok(source.includes(mode === "Multiplayer" ? 'precacheItem("colt_mp")' : 'precacheItem("colt")'));
  }
  assert.equal(starter("hinged_door").mode, "Zombies");
  assert.throws(() => parseDocument(JSON.stringify({...newDocument(), mode:"other"})), /game mode/);
  const foreign = starter("grant_perk");
  foreign.mode = "Multiplayer";
  assert.ok(compile(foreign).issues.some(issue => issue.message.includes("Give perk")));
  assert.match(compile(starter("mp_beacon")).source, /map_player\.name/);
  assert.match(compile(starter("mp_team_radio")).source, /maps\\mp\\_utility::printOnTeam/);
  assert.match(compile(starter("sp_patrol_order")).source, /map_guard setGoalPos\(map_destination\.origin\)/);
  const mp = newDocument("Multiplayer");
  mp.steps.push(makeStep("players", mp.mode));
  assert.match(compile(mp).source, /maps\\mp\\_utility::get_players\(\)/);
});

test("every starter's advertised modes give the matching pre-cache and post-startup instructions", () => {
  const html = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
  const picker = html.match(/<select id="starter"[^>]*>([\s\S]*?)<\/select>/)[1];
  const modes = [
    ["Single player", "maps", "maps\\_load"],
    ["Multiplayer", "maps\\mp", "maps\\mp\\_load"],
    ["Zombies", "maps", "maps\\_zombiemode"],
  ];
  for (const [, group, options] of picker.matchAll(/<optgroup([^>]*)>([\s\S]*?)<\/optgroup>/g)) {
    for (const [, name, attrs] of options.matchAll(/<option value="(\w+)"([^>]*)>/g)) {
      for (const [mode, folder, loader] of modes) {
        if (!group.includes("data-shared") && !attrs.includes("data-shared") &&
            (group.match(/data-mode="([^"]+)"/)?.[1] ?? "Zombies") !== mode) continue;
        const { source, pre, post, issues } = compile({ ...starter(name), mode });
        assert.deepEqual(issues, [], name + " in " + mode);
        const header = source.slice(0, source.indexOf("\ninit()\n"));
        const call = folder + "\\" + name + "::";
        assert.ok(header.includes("// Pre-cache") && header.includes("// Post-startup"));
        for (const instructions of [header, post]) {
          assert.ok(instructions.includes(folder + "\\<mapname>.gsc"));
          assert.ok(instructions.includes(loader + "::main()") && instructions.includes(call + "main();"));
        }
        const hasAssets = !source.includes("// Nothing to precache.");
        for (const instructions of [header, pre]) assert.equal(instructions.includes(call + "init();"), hasAssets);
        if (mode !== "Zombies") assert.doesNotMatch([header, pre, post].join("\n"), /zombie|preCacheMyFX|UGX/i);
      }
    }
  }
});

test("campaign and match starters generate the stock calls in gameplay order", () => {
  const examples = {
    sp_village_objective: ['objective_add(0, "active", &"MAK_OBJ_SECURE_VILLAGE", map_marker.origin);', "objective_current(0);", 'waittill("trigger"', 'objective_state(0, "done");'],
    sp_quiet_dialogue: ['maps\\_utility::battlechatter_off("allies");', "wait 5;", 'maps\\_utility::battlechatter_on("allies");'],
    sp_shellshock_zone: ['precacheShellShock("teargas");', 'waittill("trigger"', "isPlayer(map_player)", 'map_player shellshock("teargas", 3);'],
    mp_team_scores: ['map_allies_score = getTeamScore("allies");', 'map_axis_score = getTeamScore("axis");', 'iPrintLn("Allies " + map_allies_score + " - Axis " + map_axis_score);'],
    mp_team_cue: ['waittill("trigger"', 'maps\\mp\\_utility::playSoundOnPlayers("mp_war_objective_taken", "allies");'],
    mp_team_switch: ['map_button setTeamForTrigger("allies");', 'waittill("trigger"', "map_operator_name = map_player.name;"],
  };
  for (const [name, calls] of Object.entries(examples)) {
    const doc = starter(name);
    const { source } = compile(doc);
    let previous = -1;
    for (const call of calls) {
      const index = source.indexOf(call);
      assert.ok(index > previous, name + " should emit " + call);
      previous = index;
    }
    assert.ok(compile({ ...doc, mode: "Zombies" }).issues.some(issue => issue.message.includes("unavailable")));
  }
  const shock = starter("sp_shellshock_zone");
  const repeat = makeStep("shellshock", shock.mode);
  shock.steps.push(repeat);
  assert.equal(compile(shock).source.match(/precacheShellShock\(/g).length, 1);
  const score = starter("mp_team_scores");
  score.steps.find(step => step.type === "teamScore").values.team = "unknown";
  assert.ok(compile(score).issues.some(issue => issue.message.includes("choose a team")));
});

test("one starting player is selected once and receives the weapon after their loadout", () => {
  const { issues, source } = compile(starter("random_player_weapon"));
  assert.deepEqual(issues, []);
  const expected = [
    'precacheItem("zombie_m1carbine")', 'flag_wait("all_players_connected")', "map_players = getPlayers()",
    "if (!map_players.size)", "map_winner = map_players[randomInt(map_players.size)]",
    'map_winner maps\\_utility::player_flag_wait("loadout_given")', 'map_reward = "zombie_m1carbine";',
    'map_winner giveWeapon(map_reward);', 'map_winner hasWeapon(map_reward)', 'map_winner_name = map_winner.playerName;',
    'iPrintLn(map_winner_name + " received " + map_reward + ".");',
  ];
  let previous = -1;
  for (const expression of expected) {
    const index = source.indexOf(expression);
    assert.ok(index > previous, expression);
    previous = index;
  }
  assert.equal(source.match(/giveWeapon\(/g).length, 1);
  assert.doesNotMatch(source, /waittill\("trigger"|for \(/);
});

test("messages capture their variables in workers and catch misspelled placeholders", () => {
  const doc = starter("random_player_weapon");
  const give = doc.steps.find(s => s.type === "give");
  give.values.weapon = "zombie_kar98k";
  const message = doc.steps.pop();
  const worker = makeStep("worker");
  worker.steps.push(message);
  doc.steps.push(worker);
  const { source, issues } = compile(doc);
  assert.deepEqual(issues, []);
  assert.ok(source.includes('map_reward = "zombie_kar98k";'));
  assert.ok(!source.includes("zombie_m1carbine"));
  assert.ok(source.includes("level thread _sequence_1(map_reward, map_winner_name);"));
  for (const invalid of ["{unknown}", "{winner}", "{reward", 'bad"quote']) {
    message.values.message = invalid;
    assert.ok(compile(doc).issues.some(issue => issue.id === message.id));
  }
  const old = starter("give_carbine");
  delete old.steps.find(s => s.type === "give").values.as;
  assert.deepEqual(compile(parseDocument(JSON.stringify(old))).issues, []);
});

test("the stock host lookup provides a player and their display name is reusable text", () => {
  const doc = starter("host_name");
  const { issues, source, scopes } = compile(doc);
  assert.deepEqual(issues, []);
  assert.ok(source.includes("map_host = maps\\_utility::get_host();"));
  assert.ok(source.includes("map_host_name = map_host.playerName;"));
  assert.equal(scopes.get("showValue").get("host_name"), "string");
  assert.ok(source.includes('iPrintLn("" + map_host_name);'));
  doc.steps[2].values.player = "missing";
  assert.ok(compile(doc).issues.some(issue => issue.id === "playerName"));
});

test("a struct field stores typed values and reads them back for display or reuse", () => {
  const doc = starter("struct_message");
  const [, write, read] = doc.steps;
  assert.match(compile(doc).source, /map_settings = spawnStruct\(\);/);
  for (const [format, value, expression] of [["Text", "007", '"007"'], ["Number", "-2.5", "-2.5"]]) {
    Object.assign(write.values, { format, value });
    const { source, issues } = compile(doc);
    assert.deepEqual(issues, []);
    assert.ok(source.includes("map_settings.message = " + expression + ";"));
    assert.match(source, /if \(!isDefined\(map_settings\.message\)\)[\s\S]+?return;[\s\S]+?map_greeting = map_settings.message;/);
    assert.ok(source.includes('iPrintLn("" + map_greeting);'));
  }
  const copy = makeStep("setField");
  Object.assign(copy.values, { member: "backup", format: "Variable", value: "greeting" });
  const worker = makeStep("worker");
  worker.steps.push(copy);
  doc.steps.push(worker);
  const { source, issues } = compile(doc);
  assert.deepEqual(issues, []);
  assert.ok(source.includes("level thread _sequence_1(map_settings, map_greeting);"));
  assert.ok(source.includes("map_settings.backup = map_greeting;"));
  read.values.member = "size";
  assert.ok(compile(doc).issues.some(i => i.id === read.id));
});

test("a string-key list can be iterated or sampled without being mistaken for entities", () => {
  const doc = starter("room_messages");
  const loop = doc.steps.at(-1);
  loop.values.mode = "Together";
  const { source, issues } = compile(doc);
  assert.deepEqual(issues, []);
  assert.ok(source.includes('map_messages["lobby"] = "Welcome to the lobby";'));
  assert.ok(source.includes("map_rooms = getArrayKeys(map_messages);"));
  assert.ok(source.includes("level thread _run_room_1(map_messages, map_room);"));
  assert.ok(source.includes("if (!isDefined(map_messages[map_room]))"));
  assert.ok(source.includes("map_message = map_messages[map_room];"));
  const pick = makeStep("pick");
  pick.values.array = "rooms";
  doc.steps.push(pick);
  const read = makeStep("readEntry");
  read.values.key = "$choice";
  doc.steps.push(read);
  assert.deepEqual(compile(doc).issues, []);
  const remove = makeStep("remove");
  remove.values.entity = "choice";
  doc.steps.push(remove);
  assert.ok(compile(doc).issues.some(i => i.id === remove.id));
});

test("data inputs distinguish literal keys and scope references and reject unsafe source", () => {
  const doc = starter("room_messages");
  const write = doc.steps[1];
  write.values.key = "$$offer";
  assert.ok(compile(doc).source.includes('map_messages["$offer"]'));
  for (const fields of [{ key: "$unknown" }, { key: "" }, { value: 'bad"input' }, { value: "two\nlines" },
    { format: "Variable", value: "messages" }, { format: "Number", value: "0);return" }]) {
    const invalid = structuredClone(doc);
    Object.assign(invalid.steps[1].values, fields);
    assert.ok(compile(invalid).issues.some(i => i.id === write.id));
  }
  doc.steps.at(-1).steps[0].values.key = "$room";
  const outside = makeStep("readEntry");
  outside.values.key = "$room";
  doc.steps.push(outside);
  assert.ok(compile(doc).issues.some(i => i.id === outside.id));
});

test("co-op loadout captures the weapon array and nested worker captures only the name and player", () => {
  const doc = starter("starting_weapon_list");
  doc.steps[0].values.items = "zombie_colt, zombie_colt";
  doc.steps.at(-1).steps.at(-1).values.mode = "Together";
  const r = compile(doc);
  assert.deepEqual(r.issues, []);
  assert.equal((r.source.match(/precacheItem\("zombie_colt"\);/g) || []).length, 1);
  assert.match(r.source, /level thread _run_player_1\(map_kit, map_player\);/);
  assert.match(r.source, /level thread _run_weapon_2\(map_player, map_weapon\);/);
  assert.match(r.source, /map_player giveWeapon\(map_weapon\);/);
});

test("random picks preserve list type, guard empty lists and precache spawned models", () => {
  const doc = starter("random_prop");
  const r = compile(doc);
  assert.deepEqual(r.issues, []);
  assert.match(r.source, /if \(!map_spots.size\)\s+return;\s+map_spot = map_spots\[randomInt\(map_spots.size\)\];/);
  assert.match(r.source, /precacheModel\("zombie_teddybear"\);/);
  doc.steps.find(s => s.type === "pick").values.array = "button";
  assert.ok(compile(doc).issues.length);
  const reward = starter("registry_reward");
  reward.steps.find(s => s.type === "give").values.weapon = "$button";
  assert.ok(compile(reward).issues.length);
});

test("door starters link each leaf to its hinge and start both leaves on the same use", () => {
  for (const name of ["hinged_door", "double_hinged_door", "sliding_door", "double_sliding_door"]) {
    const doc = starter(name);
    const { source, issues } = compile(doc);
    assert.deepEqual(issues, []);
    const [setup, action] = source.split('map_use_trigger waittill("trigger", map_player);');
    assert.ok(action.startsWith("\n"));
    assert.ok(action.includes("map_use_trigger delete();"));
    if (name === "hinged_door") {
      assert.ok(setup.includes("map_leaf linkTo(map_hinge);"));
      assert.ok(action.includes("map_hinge rotateYaw(90, 1);"));
    } else if (name === "double_hinged_door") {
      assert.ok(setup.includes("map_left_leaf linkTo(map_left_hinge);"));
      assert.ok(setup.includes("map_right_leaf linkTo(map_right_hinge);"));
      assert.ok(action.includes("map_left_hinge rotateYaw(90, 1);"));
      assert.ok(action.includes("map_right_hinge rotateYaw(-90, 1);"));
    } else if (name === "double_sliding_door") {
      assert.ok(action.includes("map_left_panel moveTo(map_left_pocket.origin, 1.5);"));
      assert.ok(action.includes("map_right_panel moveTo(map_right_pocket.origin, 1.5);"));
    } else assert.ok(action.includes("map_panel moveTo(map_open_position.origin, 1.5);"));
    assert.ok(!action.includes("waittill("));
  }
});

test("invalid yaw and self-links cannot export", () => {
  const doc = starter("hinged_door");
  doc.steps.find(s => s.type === "link").values.parent = "leaf";
  doc.steps.find(s => s.type === "yaw").values.degrees = "90); other(";
  assert.equal(compile(doc).issues.length, 2);
});

const example = readFileSync(new URL("../ui/examples/escalator.wawvs", import.meta.url), "utf8");
function step(type, values = {}, children = []) {
  const item = makeStep(type);
  Object.assign(item.values, values);
  if (item.steps) item.steps = children;
  return item;
}
function documentWith(...steps) {
  return { ...newDocument(), steps };
}

test("the bundled document round-trips and starts one worker per placed brush", () => {
  const doc = parseDocument(example);
  assert.deepEqual(parseDocument(JSON.stringify(doc)), doc);
  const { source, issues } = compile(doc);
  assert.deepEqual(issues, []);
  assert.match(source, /getEntArray\("escalator_step", "targetname"\)/);
  assert.match(source, /for \(index_1 = 0; index_1 < map_steps\.size; index_1\+\+\)/);
  assert.match(source, /level thread _run_step_1\(map_route, map_step\)/);
  assert.match(source, /_nearest_distance\(path, mover\.origin\)/);
  assert.doesNotMatch(source, /rotateTo|rotateYaw|setAngles/i);
  assert.match(source, /No precache call is needed/);
  doc.steps.at(-1).steps[0].values.speed = "72";
  assert.match(compile(doc).source, /_follow_path\(map_step, map_route, 72\);/);
});

test("actions reference earlier bindings of the correct type and obey branch scope", () => {
  const isolation = documentWith(step("worker", {}, [step("find")]), step("sound"));
  assert.match(compile(isolation).issues[0].message, /earlier entity/);
  const bad = documentWith(step("findAll", { as: "object" }), step("sound"));
  assert.match(compile(bad).issues[0].message, /earlier entity/);
  const doc = parseDocument(example);
  doc.steps.at(-1).values.mode = "In sequence";
  assert.match(compile(doc).issues[0].message, /Together/);
});

test("the power puzzle compiles independent listeners and reads existing flag state", () => {
  const switchWorker = (target, flag) => step("worker", {}, [
    step("find", { target, as: "switch" }), step("trigger", { entity: "switch" }), step("setFlag", { flag }),
  ]);
  const doc = documentWith(step("initFlag", { flag: "switch_a" }), step("initFlag", { flag: "switch_b" }),
    step("waitFlag"), switchWorker("left", "switch_a"), switchWorker("right", "switch_b"),
    step("waitFlag", { flag: "switch_a" }), step("waitFlag", { flag: "switch_b" }), step("wait"));
  const r = compile(doc);
  assert.deepEqual(r.issues, []);
  assert.match(r.source, /common_scripts\\utility::flag_wait\("electricity_on"\);/);
  assert.equal((r.source.match(/level thread _sequence_/g) || []).length, 2);
  assert.ok(r.source.includes('map_switch waittill("trigger", map_activator);'));
  assert.doesNotMatch(r.source, /_make_rounded_path/);
});

test("FX is precached once and documents the two call sites", () => {
  const r = compile(documentWith(step("find"), step("fx"), step("fx")));
  assert.deepEqual(r.issues, []);
  assert.equal((r.source.match(/= loadFX/g) || []).length, 1);
  assert.match(r.pre, /preCacheMyFX.*maps\\my_behaviour::init\(\)/);
  assert.match(r.post, /maps\\my_behaviour::main\(\)/);
});

test("invalid drafts cannot export; imported documents cannot inject script", () => {
  assert.ok(compile(documentWith(step("wait", { seconds: "0; something()" }))).issues.length);
  assert.ok(compile(documentWith(step("find", { target: 'test");' }))).issues.length);
  assert.ok(compile(documentWith(step("initFlag", { flag: "all_players_connected" }))).issues.length);
  assert.throws(() => parseDocument(example.replace('"findAll"', '"unsupported"')));
  assert.throws(() => parseDocument(example.replace('"id": "loop"', '"id": "follow"')));
  const doc = documentWith(step("wait"));
  doc.notes = "A map note\nreturn;";
  assert.match(compile(doc).source, /\/\/ return;/);
});
