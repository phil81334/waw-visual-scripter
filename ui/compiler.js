import { accepts, blocks, chatterStates, listItemType, perkIds, referenceKinds, supportsMode, teamNames } from "./blocks.js";
import { dataReference, emitDataBlock, messageParts, safeText, validateDataField, validateMessage } from "./data-blocks.js";
import { emitGameAction } from "./game-actions.js";
import { createPath, followPath } from "./path-helpers.js";
import { comparisons, graphPrimitives, numericLiteral } from "./graph-primitives.js";
import { symbolFor } from "./graph-functions.js";

const operations = { ...blocks, ...graphPrimitives };

const identifier = /^[a-z][a-z0-9_]{0,63}$/i;
const literal = /^[a-z0-9_./ -]{1,160}$/i;
const assetId = /^[a-z0-9_]{1,100}$/i;
const weaponIds = value => value.split(",").map(id => id.trim());
const variable = name => "map_" + name.toLowerCase();
const quoted = value => '"' + value + '"';
const utility = String.raw`common_scripts\utility::`;
const lookupTypes = {
  size: "number", numberValue: "number", textValue: "string", createArray: "generic-array", readArrayItem: "any",
  booleanValue: "boolean", equalValues: "boolean", compareNumbers: "boolean",
  teamScore: "scalar",
  find: "entity", findAll: "array", players: "array", host: "entity", playerName: "string", trigger: "entity", loopPath: "path",
  weaponList: "weapon-array", weaponKeys: "weapon-array", spawnModel: "entity", spawnOrigin: "entity",
  createStruct: "record", createTable: "table", arrayKeys: "key-list", readEntry: "scalar", readField: "scalar",
};

// Generate the preview, export text and line-to-block mapping in one pass.
export function compile(doc, { lowerFunction, entryId = null, inputId = null, rootSignature } = {}) {
  const mode = doc.mode ?? "Zombies";
  const multiplayer = mode === "Multiplayer";
  const issues = [];
  const scopes = new Map();
  const helpers = [];
  const effects = new Map();
  const shellshocks = new Map();
  const weapons = new Map();
  const models = new Map();
  const callers = new Map();
  const pathBuilders = new Set();
  const pathFollowers = new Set();
  const targets = new Map();
  const lines = [];
  let serial = 0;
  function recordUse(uses, key, id) {
    if (!uses.has(key)) uses.set(key, new Set());
    uses.get(key).add(id);
  }
  const issue = (id, message) => issues.push({ id, message });
  if (!identifier.test(doc.filename)) issue(null, "Use a script filename starting with a letter, with up to 64 letters, numbers or underscores.");
  if (!doc.steps.length) issue(null, "Add a block to begin.");

  function emitSteps(steps, scope, out, depth) {
    for (const [index, step] of steps.entries()) {
      const { type, id } = step;
      if (step.hasWiringError) continue;
      const v = step.numericInputs ? { ...step.values } : step.values;
      const spec = operations[type];
      scopes.set(id, new Map(scope));
      if (type === "call" || type === "return") {
        const returning = type === "return";
        const ports = returning ? step.fn.outputs : step.fn.inputs;
        const valid = ports.every((p, i) => accepts(p.kind, scope.get(step.args[i].toLowerCase())));
        if (!valid) {
          issue(id, step.fn.name + " · Wire each " + (returning ? "return value" : "argument") + " to an earlier value of its declared type.");
          continue;
        }
        const line = text => out.push({ text: "    ".repeat(depth) + text, id });
        const args = step.args.map(variable);
        if (index) out.push({text: "", id});
        if (returning) {
          if (args.length > 1) {
            line("// GSC returns one value. Pack the named outputs in their pin order.");
            line("function_outputs = [];");
            args.forEach((arg, i) => line("function_outputs[" + i + "] = " + arg + ";"));
            line("return function_outputs;");
          } else line(args.length ? "return " + args[0] + ";" : "return;");
        } else {
          recordUse(callers, step.fn, id);
          const results = step.results.map(variable);
          const call = symbolFor(step.fn) + "(" + args.join(", ") + ");";
          line("// Run " + step.fn.name + " here, then continue with the next node.");
          const result = results.length > 1 ? "function_result" : results[0];
          line(result ? result + " = " + call : call);
          if (result) {
            line("// A guard inside the function can end it early without returning a value.");
            line("if (!isDefined(" + result + "))");
            line("    return;");
          }
          if (results.length > 1) results.forEach((name, i) => line(name + " = function_result[" + i + "];"));
          step.results.forEach((name, i) => scope.set(name.toLowerCase(), step.fn.outputs[i].kind));
        }
        continue;
      }
      const errorCount = issues.length;
      if (blocks[type] && !supportsMode(type, mode)) {
        issue(id, spec.label + " is unavailable in " + mode + ". Remove this block or change the behaviour game mode.");
        continue;
      }
      for (const f of spec.fields) {
        const value = v[f.key];
        let error;
        if (f.kind === "optional-name" && !value) continue;
        if (f.kind === "name" || f.kind === "optional-name") {
          if (!identifier.test(value)) error = "choose a name starting with a letter";
          else if (scope.has(value.toLowerCase())) error = "this name is already in use";
        } else if (f.kind === "variable-read" || f.kind === "variable-write") {
          if (!identifier.test(value)) error = "use a letter followed by up to 63 letters, numbers or underscores";
          else if (f.kind === "variable-read" && !scope.has(value.toLowerCase()))
            error = "assign this variable on every path before reading it";
        } else if (referenceKinds.has(f.kind)) {
          if (!accepts(f.kind, scope.get(value.toLowerCase()))) {
            const kind = { "generic-array": "array", any: "value" }[f.kind] ?? f.kind;
            error = "choose an earlier " + kind + " in this sequence";
          }
        } else if (f.kind === "operand") {
          if (!numericLiteral.test(value) && !accepts("scalar", scope.get(value.toLowerCase())))
            error = "wire a scalar value or enter a number";
        } else if (f.kind === "comparison") {
          if (!comparisons.includes(value)) error = "choose a comparison operator";
        } else if (f.kind === "message") {
          error = validateMessage(value, scope);
        } else if (["value-format", "member", "stored-value", "string-key"].includes(f.kind)) {
          error = validateDataField(f.kind, value, v, scope);
        } else if (f.kind === "weapon" && value.startsWith("$")) {
          if (scope.get(value.slice(1).toLowerCase()) !== "weapon-name") error = "choose a weapon name from a previous list operation";
        } else if (f.kind === "weapon" || f.kind === "asset-id") {
          if (!assetId.test(value)) error = "enter a WaW asset ID";
        } else if (f.kind === "weapon-list") {
          if (!weaponIds(value).every(id => assetId.test(id))) error = "separate weapon IDs with commas";
        } else if (f.kind === "team") {
          if (!teamNames.includes(value)) error = "choose a team";
        } else if (f.kind === "chatter-state") {
          if (!chatterStates.includes(value)) error = "choose On or Off";
        } else if (f.kind === "objective-slot") {
          if (!/^(?:[0-9]|1[0-5])$/.test(value)) error = "choose an objective slot from 0 to 15";
        } else if (f.kind === "count") {
          if (!/^(0|[1-9]\d{0,4})$/.test(value)) error = "enter a whole number from 0 to 99999";
        } else if (f.kind === "perk-id") {
          if (!perkIds.includes(value)) error = "choose a supported stock perk";
        } else if (f.kind === "numeric-literal") {
          if (!numericLiteral.test(value) || !Number.isFinite(Number(value))) error = "enter a finite number";
        } else if (f.kind === "text-literal") {
          if (!safeText(value)) error = "enter up to 255 characters without double quotes, backslashes or line breaks";
        } else if (f.kind === "boolean-literal") {
          if (value !== "true" && value !== "false") error = "choose true or false";
        } else if (["positive", "angle"].includes(f.kind) && step.numericInputs?.[f.key] !== undefined) {
          const name = step.numericInputs[f.key];
          if (scope.get(name.toLowerCase()) !== "number") error = "wire an earlier Number";
          else v[f.key] = variable(name);
        } else if (f.kind === "positive") {
          if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) || !(Number(value) > 0 && Number(value) <= 1000000))
            error = "use a positive number up to 1000000";
        } else if (f.kind === "angle") {
          if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) || Number(value) === 0 || Math.abs(Number(value)) > 360)
            error = "use a nonzero angle between -360 and 360 degrees";
        } else if (f.kind === "mode") {
          if (!["Together", "In sequence"].includes(value)) error = "choose how the items run";
        } else if (!literal.test(value) || !value.trim()) error = "enter a valid WaW asset, flag or target name";
        if (error) issue(id, spec.label + " · " + f.label + " — " + error + ".");
      }
      if (errorCount !== issues.length) continue;
      const line = (s = "", indent = 0) => out.push({ text: s ? "    ".repeat(depth + indent) + s : "", id });
      const comment = s => line("// " + s);
      const entity = v.entity && variable(v.entity);
      const result = v.as && variable(v.as);
      const flagCall = (fn) => utility + fn + "(" + quoted(v.flag) + ")";
      const startOfStep = out.length;
      if (index) line();
      for (const f of spec.fields.filter(f => step.numericInputs?.[f.key] !== undefined && ["positive", "angle"].includes(f.kind))) {
        const value = v[f.key];
        const outside = f.kind === "angle" ? value + " == 0 || " + value + " < -360 || " + value + " > 360"
          : value + " <= 0 || " + value + " > 1000000";
        comment("Check the supplied " + f.label.toLowerCase() + " before running this action.");
        line("if (" + outside + ")");
        line("return;", 1);
      }
      switch (type) {
        case "getVariable":
          line(result + " = " + variable(v.name) + ";");
          scope.set(v.as.toLowerCase(), scope.get(v.name.toLowerCase()));
          break;
        case "setVariable":
          line(variable(v.name) + " = " + variable(v.value) + ";");
          scope.set(v.name.toLowerCase(), scope.get(v.value.toLowerCase()));
          break;
        case "booleanValue":
        case "numberValue":
        case "textValue":
          line(result + " = " + (type === "textValue" ? quoted(v.literal) : v.literal) + ";");
          break;
        case "equalValues":
        case "compareNumbers":
          line(result + " = " + variable(v.left) + " " + (type === "equalValues" ? "==" : v.operator) + " " + variable(v.right) + ";");
          break;
        case "createArray":
          line(result + " = [];");
          break;
        case "readArrayItem":
          line(result + " = " + variable(v.array) + "[" + variable(v.index) + "];");
          break;
        case "setArrayItem":
          line(variable(v.array) + "[" + variable(v.index) + "] = " + variable(v.item) + ";");
          scope.set(v.array.toLowerCase(), "generic-array");
          break;
        case "size":
          comment("Count the items in the array at this point in the sequence.");
          line(result + " = " + variable(v.array) + ".size;");
          break;
        case "branch":
        case "branchBoolean": {
          const operand = value => numericLiteral.test(value) ? value : variable(value);
          const condition = type === "branchBoolean"
            ? variable(v.condition)
            : operand(v.left) + " " + v.operator + " " + operand(v.right);
          const trueScope = new Map(scope);
          const falseScope = new Map(scope);
          comment(type === "branchBoolean"
            ? "Run the matching path, then continue after the branch."
            : "Choose a path using the current values. Continue after the comparison once that path finishes.");
          line("if (" + condition + ")");
          line("{");
          emitSteps(step.steps, trueScope, out, depth + 1);
          line("}");
          if (step.otherwise?.length) {
            line("else");
            line("{");
            emitSteps(step.otherwise, falseScope, out, depth + 1);
            line("}");
          }
          for (const [name, kind] of trueScope) {
            if (falseScope.has(name)) scope.set(name, falseScope.get(name) === kind ? kind : "any");
          }
          break;
        }
        case "find":
          recordUse(targets, v.target, id);
          comment("Find the one Radiant entity named " + quoted(v.target) + ". Its script variable is " + result + ".");
          line(result + " = getEnt(" + quoted(v.target) + ', "targetname");');
          comment("Stop this sequence if the named entity is missing from the map.");
          line("if (!isDefined(" + result + "))");
          line("{");
          line("println(" + quoted("Missing targetname: " + v.target) + ");", 1);
          line("return;", 1);
          line("}");
          break;
        case "findAll":
          recordUse(targets, v.target, id);
          comment("Collect every entity with this Radiant targetname into an array (an ordered list).");
          line(result + " = getEntArray(" + quoted(v.target) + ', "targetname");');
          break;
        case "players":
          comment("Take a snapshot of the players currently in the map. Later joins do not change this array.");
          line(result + (multiplayer ? " = maps\\mp\\_utility::get_players();" : " = getPlayers();"));
          break;
        case "host":
          comment("Find the co-op host. The stock utility checks each player's entity number for slot zero.");
          line(result + " = maps\\_utility::get_host();");
          comment("Stop here if the host is unavailable.");
          line("if (!isDefined(" + result + "))");
          line("return;", 1);
          break;
        case "playerName": {
          const player = variable(v.player);
          const displayName = player + (multiplayer ? ".name" : ".playerName");
          comment("A trigger can return another kind of entity. Check this is still a connected player.");
          line("if (!isDefined(" + player + ") || !isPlayer(" + player + ") || !isDefined(" + displayName + "))");
          line("return;", 1);
          comment("Copy the player's display name into a text variable for the next steps.");
          line(result + " = " + displayName + ";");
          break;
        }
        case "teamMessage": {
          const player = variable(v.player);
          const team = player + '.pers["team"]';
          comment("Send the message to members of this player's team in a team-based match.");
          line("if (!isDefined(" + player + ") || !isPlayer(" + player + ") || !isDefined(" + team + "))");
          line("return;", 1);
          line('if (' + team + ' == "allies" || ' + team + ' == "axis")');
          line("maps\\mp\\_utility::printOnTeam(" + quoted(v.message) + ", " + team + ");", 1);
          break;
        }
        case "missionObjective":
          comment("Create the objective at the marker. The string key supplies its translated HUD text.");
          line("objective_add(" + v.slot + ', "active", &' + quoted(v.textKey) + ", " + entity + ".origin);");
          comment("Make this slot the player's current mission objective.");
          line("objective_current(" + v.slot + ");");
          break;
        case "completeObjective":
          comment("Mark the objective in this slot as completed in the mission HUD.");
          line("objective_state(" + v.slot + ', "done");');
          break;
        case "battleChatter":
          comment(v.state === "Off" ? "Pause incidental dialogue for this team." : "Allow this team to use its incidental dialogue again.");
          line("maps\\_utility::battlechatter_" + v.state.toLowerCase() + "(" + quoted(v.team) + ");");
          break;
        case "shellshock": {
          const player = variable(v.player);
          recordUse(shellshocks, v.preset, id);
          comment("Apply the precached screen and audio effect to this player for the specified number of seconds.");
          line("if (isDefined(" + player + ") && isPlayer(" + player + "))");
          line(player + " shellshock(" + quoted(v.preset) + ", " + v.seconds + ");", 1);
          break;
        }
        case "teamScore":
          comment("Read the match score now. Later score changes do not change this saved value.");
          line(result + " = getTeamScore(" + quoted(v.team) + ");");
          break;
        case "teamSound":
          comment("The stock helper plays the alias locally for members of the selected team in a network match.");
          line("maps\\mp\\_utility::playSoundOnPlayers(" + quoted(v.alias) + ", " + quoted(v.team) + ");");
          break;
        case "teamTrigger":
          comment("Set the team allowed to use this trigger before waiting for someone to activate it.");
          line(entity + " setTeamForTrigger(" + quoted(v.team) + ");");
          break;
        case "aiGoal":
          comment("Only a living AI actor can follow this navigation goal.");
          line("if (!isAI(" + entity + ") || !isAlive(" + entity + "))");
          line("return;", 1);
          line(entity + " setGoalPos(" + variable(v.to) + ".origin);");
          break;
        case "trigger":
          comment("Pause until this entity fires its trigger. The second argument receives whoever activated it.");
          line(entity + ' waittill("trigger", ' + result + ");");
          break;
        case "wait":
          comment("Pause only this sequence for " + v.seconds + " seconds. Other game scripts keep running.");
          line("wait " + v.seconds + ";");
          break;
        case "move":
          comment("Start moving towards the destination's origin (its position in the map). Time is in seconds.");
          line(entity + " moveTo(" + variable(v.to) + ".origin, " + v.seconds + ");");
          break;
        case "link":
          if (v.entity.toLowerCase() === v.parent.toLowerCase()) issue(id, "Choose a different entity as the parent.");
          comment("Attach the first entity to the second. Its current distance and direction from the parent are preserved.");
          comment("When the parent turns, this entity swings around the parent's origin.");
          line(entity + " linkTo(" + variable(v.parent) + ");");
          break;
        case "yaw":
          comment("Start a turn of " + v.degrees + " degrees about this mover's vertical axis over " + v.seconds + " seconds.");
          comment("Changing the sign reverses the turn. The next line can run while this mover turns.");
          line(entity + " rotateYaw(" + v.degrees + ", " + v.seconds + ");");
          break;
        case "remove":
          comment("Remove this entity from the running level. A deleted use trigger stops offering a use prompt.");
          line(entity + " delete();");
          scope.delete(v.entity.toLowerCase());
          break;
        case "movedone":
          comment("Wait for this mover's completion event before starting the next step.");
          line(entity + ' waittill("movedone");');
          break;
        case "loopPath":
          pathBuilders.add(id);
          comment("Build the route once from the two turn centres. The radius sets half the gap between its straight runs.");
          line(result + " = _make_rounded_path(" + variable(v.from) + ".origin, " + variable(v.to) + ".origin, " + v.radius + ");");
          line("if (!isDefined(" + result + "))");
          line("return;", 1);
          break;
        case "follow":
          pathFollowers.add(id);
          comment("Start at the closest place on the route and keep travelling at " + v.speed + " world units per second.");
          comment("Only the origin changes. The brush keeps the angles you gave it in Radiant.");
          line("_follow_path(" + entity + ", " + variable(v.path) + ", " + v.speed + ");");
          if (index !== steps.length - 1) issue(id, "Follow path keeps running. Put later work in a separate sequence.");
          break;
        case "initFlag":
          if ((mode === "Zombies" && v.flag === "electricity_on") || (!multiplayer && v.flag === "all_players_connected"))
            issue(id, "The map initialises this flag. Use Wait for flag to read its state.");
          comment("Create this level-wide on/off value once. It starts off.");
          line(flagCall("flag_init") + ";");
          break;
        case "setFlag":
          comment("Mark this flag as set. Sequences waiting on it can now continue.");
          line(flagCall("flag_set") + ";");
          break;
        case "waitFlag":
          comment("Continue immediately if the flag is already set; otherwise wait until it is set.");
          line(flagCall("flag_wait") + ";");
          break;
        case "sound":
          comment("Play this sound alias at the entity. The alias must be available in your mod.");
          line(entity + " playSound(" + quoted(v.alias) + ");");
          break;
        case "createStruct":
        case "createTable":
        case "setField":
        case "setEntry":
        case "readField":
        case "readEntry":
        case "arrayKeys":
        case "showValue":
        case "showMessage":
          emitDataBlock(type, v, { line, comment, result, variable, quoted, scope });
          break;
        case "weaponList":
          comment("Build an indexed list of weapon IDs. The first entry is at index 0.");
          line(result + " = [];");
          for (const [i, weapon] of weaponIds(v.items).entries()) {
            recordUse(weapons, weapon, id);
            line(result + "[" + i + "] = " + quoted(weapon) + ";");
          }
          break;
        case "weaponKeys":
          comment("The Zombies registry is indexed by weapon name. GetArrayKeys returns a list of those names.");
          line(result + " = [];");
          line("if (isDefined(level.zombie_weapons))");
          line(result + " = getArrayKeys(level.zombie_weapons);", 1);
          break;
        case "pick": {
          const list = variable(v.array);
          comment("RandomInt(size) picks from 0 through size - 1. An empty list has no valid index.");
          line("if (!" + list + ".size)");
          line("return;", 1);
          line(result + " = " + list + "[randomInt(" + list + ".size)];");
          scope.set(v.as.toLowerCase(), listItemType(scope.get(v.array.toLowerCase())));
          break;
        }
        case "spawnOrigin":
        case "spawnModel":
          comment("Spawn at the chosen entity's position and copy its Radiant orientation.");
          line(result + " = spawn(" + quoted(type === "spawnModel" ? "script_model" : "script_origin") + ", " + entity + ".origin);");
          line(result + ".angles = " + entity + ".angles;");
          if (type === "spawnModel") {
            recordUse(models, v.model, id);
            line(result + " setModel(" + quoted(v.model) + ");");
          }
          break;
        case "fxTag":
        case "fx": {
          if (!effects.has(v.asset)) {
            effects.set(v.asset, { key: "vs_" + doc.filename + "_fx_" + (effects.size + 1), owners: new Set() });
          }
          const { key, owners } = effects.get(v.asset);
          owners.add(id);
          const effect = "level._effect[" + quoted(key) + "]";
          if (type === "fxTag") {
            comment("Use the position and orientation of this model tag to place the precached effect.");
            line("playFXOnTag(" + effect + ", " + entity + ", " + quoted(v.tag) + ");");
          } else {
            comment("Play the effect that init() loaded, at this entity's map position.");
            line("playFX(" + effect + ", " + entity + ".origin);");
          }
          break;
        }
        case "ifFlag":
          comment("Run the indented steps only when this level flag is set.");
          line("if (" + flagCall("flag") + ")");
          line("{");
          emitSteps(step.steps, new Map(scope), out, depth + 1);
          line("}");
          break;
        case "worker":
        case "each": {
          const each = type === "each";
          if (!step.steps.length) {
            out.length = startOfStep;
            break;
          }
          const childScope = new Map(scope);
          const n = ++serial;
          let bodyDepth = depth;
          if (each) {
            const iterator = "index_" + n;
            const array = variable(v.array);
            comment("Visit each item in the array. Index 0 is the first item; .size is the number of items.");
            comment("After each pass, ++ adds one to the index. An empty list skips the loop entirely.");
            line("for (" + iterator + " = 0; " + iterator + " < " + array + ".size; " + iterator + "++)");
            line("{");
            bodyDepth++;
            childScope.set(v.item.toLowerCase(), listItemType(scope.get(v.array.toLowerCase())));
            line(variable(v.item) + " = " + array + "[" + iterator + "];", 1);
          }
          if (!each || v.mode === "Together") {
            const helper = each ? "_run_" + v.item.toLowerCase() + "_" + n : "_sequence_" + n;
            const referenced = new Set();
            function collect(nodes) {
              for (const node of nodes) {
                for (const name of Object.values(node.numericInputs ?? {})) referenced.add(name.toLowerCase());
                if (node.type === "call" || node.type === "return") {
                  for (const arg of node.args) referenced.add(arg.toLowerCase());
                  continue;
                }
                for (const f of operations[node.type].fields) {
                  if (f.kind === "operand") referenced.add(node.values[f.key].toLowerCase());
                  if (referenceKinds.has(f.kind) || f.kind === "variable-read")
                    referenced.add(node.values[f.key].toLowerCase());
                  const ref = dataReference(f.kind, node.values);
                  if (ref) referenced.add(ref.toLowerCase());
                  if (f.kind === "message") {
                    for (const part of messageParts(node.values[f.key])) {
                      if (part.name) referenced.add(part.name);
                    }
                  }
                  if (f.kind === "weapon" && node.values[f.key].startsWith("$")) referenced.add(node.values[f.key].slice(1).toLowerCase());
                }
                if (node.steps) collect(node.steps);
                if (node.otherwise) collect(node.otherwise);
              }
            }
            collect(step.steps);
            const args = [...childScope.keys()].filter(k => referenced.has(k)).map(variable).join(", ");
            const body = [];
            emitSteps(step.steps, childScope, body, 1);
            if (!body.length) {
              out.length = startOfStep;
              break;
            }
            const indent = bodyDepth - depth;
            line(each ? "// Give this item its own worker so the next item can start immediately." : "// Run this sequence alongside the caller. A wait here will not hold up later rows.", indent);
            line("level thread " + helper + "(" + args + ");", indent);
            helpers.push({ name: helper + "(" + args + ")", body, id });
          } else {
            if (step.steps.some(s => s.type === "follow")) issue(id, "For each must run Together when each item follows a continuous path.");
            emitSteps(step.steps, childScope, out, bodyDepth);
          }
          if (each) line("}");
          break;
        }
        default: {
          const namedWeapon = v.weapon?.startsWith("$");
          const weapon = namedWeapon ? variable(v.weapon.slice(1)) : quoted(v.weapon);
          if (type === "give" && !namedWeapon) recordUse(weapons, v.weapon, id);
          emitGameAction(type, v, { line, comment, variable, quoted, weapon });
          if (type === "give" && result) scope.set(v.as.toLowerCase(), "weapon-name");
        }
      }
      if (spec.container && !step.steps.length && !step.otherwise?.length) issue(id, "Add a step inside " + spec.label + ".");
      if (lookupTypes[type]) scope.set(v.as.toLowerCase(), lookupTypes[type]);
    }
  }

  const body = [];
  const inputs = rootSignature?.inputs ?? [];
  const outputs = rootSignature?.outputs ?? [];
  const callable = inputs.length > 0 || outputs.length > 0;
  emitSteps(doc.steps, new Map(inputs.map(p => [p.name.toLowerCase(), p.kind])), body, 1);
  // Map iteration also visits functions discovered while emitting another function.
  // Library definitions become code only when a reachable call actually emits.
  for (const [fn, owners] of callers) {
    const definition = [];
    const args = fn.inputs.map(p => variable(p.name)).join(", ");
    helpers.push({
      name: symbolFor(fn) + "(" + args + ")",
      body: definition,
      id: fn.id + "/" + fn.nodes.find(n => n.type === "entry").id,
      owners,
    });
    const scope = new Map(fn.inputs.map(p => [p.name.toLowerCase(), p.kind]));
    const firstIssue = issues.length;
    emitSteps(lowerFunction(fn), scope, definition, 1);
    for (const issue of issues.slice(firstIssue)) issue.message = fn.name + " · " + issue.message;
  }
  if (!body.length) {
    return {
      source: "", lines, issues, scopes, functions: new Set(), targetnames: [],
      pre: "No precache call is needed.",
      post: "There is no runnable code to call after startup.",
    };
  }
  const add = (s = "", id = null, owners = []) => lines.push({ text: s, id, owners: [...owners] });
  const folder = multiplayer ? "maps\\mp" : "maps";
  const mapCall = folder + "\\" + doc.filename + "::";
  const needsPrecache = effects.size + weapons.size + models.size + shellshocks.size > 0;
  const loader = multiplayer ? "maps\\mp\\_load" : mode === "Single player" ? "maps\\_load" : "maps\\_zombiemode";
  const mapScript = folder + "\\<mapname>.gsc";
  const preLocation = mode === "Zombies"
    ? "In your map's precache callback (preCacheMyFX in the UGX template)"
    : "With your map's other precaches, before " + loader + "::main()";
  const postLocation = mode === "Single player"
    ? "After " + loader + "::main(), once the mission entities this behaviour uses are ready"
    : "After the existing " + loader + "::main() call";
  const setup = (location, fn) => location + ", call " + mapCall + fn + "();";
  const pre = "Pre-cache (" + mapScript + "). " + (needsPrecache ? setup(preLocation, "init") : "No precache call is needed for this behaviour.");
  const mainCall = mapCall + "main(" + inputs.map(p => p.name).join(", ") + ");";
  const exampleCall = outputs.length ? "result = " + mainCall : mainCall;
  const post = callable
    ? "When this graph should run, call " + exampleCall + (inputs.length ? " Supply the values from your script." : "")
    : "Post-startup (" + mapScript + "). " + setup(postLocation, "main");
  for (const title of doc.title.split(/[\r\n\u2028\u2029]+/)) add("// " + title, entryId);
  add("// " + mode + " · Put this file in your mod's " + folder + " folder and include it in the mod build.");
  add("// Edit " + mapScript + " (replace <mapname> with your map's name).");
  add("//");
  add("// Pre-cache", entryId);
  if (needsPrecache) {
    add("// " + preLocation + ", add:");
    add("//     " + mapCall + "init();");
  } else add("// No precache call is needed for this script.", entryId);
  add("//");
  if (callable) {
    add("// Call this graph when you need it:", entryId);
    add("//     " + exampleCall, entryId, inputId ? [inputId] : []);
    if (inputs.length) add("// Supply your own values for the arguments.", inputId);
  } else {
    add("// Post-startup", entryId);
    add("// " + postLocation + ", add:", entryId);
    add("//     " + mainCall, entryId);
  }
  if (targets.size) {
    add("//");
    add("// Radiant targetnames looked up by this script");
    for (const [target, owners] of targets) add("//     " + target, null, owners);
  }
  add();
  add("init()");
  add("{");
  if (effects.size) {
    add("    // Load each effect during map precaching. Keep the handles for PlayFX.");
    for (const [asset, {key, owners}] of effects)
      add("    level._effect[" + quoted(key) + "] = loadFX(" + quoted(asset) + ");", null, owners);
  }
  if (shellshocks.size) add("    // Load the shellshock presets before gameplay so they can be applied to a player.");
  for (const [preset, owners] of shellshocks) add("    precacheShellShock(" + quoted(preset) + ");", null, owners);
  if (weapons.size) add("    // Register these inventory items before they can be given to players.");
  for (const [asset, owners] of weapons) add("    precacheItem(" + quoted(asset) + ");", null, owners);
  if (models.size) add("    // Register each xmodel before spawning it during gameplay.");
  for (const [asset, owners] of models) add("    precacheModel(" + quoted(asset) + ");", null, owners);
  if (!needsPrecache) add("    // Nothing to precache.");
  add("}");
  add();
  if (callable) {
    add("main(" + inputs.map(p => variable(p.name)).join(", ") + ")", entryId, inputId ? [inputId] : []);
  } else {
    add("main()", entryId);
    add("{", entryId);
    add("    // Start on a separate thread so the map can continue initialising.", entryId);
    add("    // A thread can wait for time or an event without pausing the script that started it.", entryId);
    add("    level thread _main();", entryId);
    add("}", entryId);
    add();
    add("_main()", entryId);
  }
  add("{", entryId);
  lines.push(...body);
  add("}", entryId);
  for (const helper of helpers) {
    add();
    add(helper.name, helper.id, helper.owners);
    add("{", helper.id, helper.owners);
    for (const line of helper.body) add(line.text, line.id, helper.owners);
    add("}", helper.id, helper.owners);
  }
  for (const [source, owners] of [[createPath, pathBuilders], [followPath, pathFollowers]]) {
    if (owners.size) { add(); source.split("\n").forEach(l => add(l, null, owners)); }
  }
  return {
    source: lines.map(l => l.text).join("\n") + "\n",
    lines, issues, scopes, pre, post,
    targetnames: [...targets.keys()],
    functions: new Set([...callers.keys()].map(fn => fn.id)),
  };
}
