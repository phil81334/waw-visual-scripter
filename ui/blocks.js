// Field types drive both the inline editor and compiler validation.
const field = (key, label, kind, initial) => ({ key, label, kind, initial });
const name = (key, label, initial) => field(key, label, "name", initial);
const ref = (key, label, kind, initial) => field(key, label, kind, initial);
const text = (key, label, initial) => field(key, label, "text", initial);
const number = (key, label, initial) => field(key, label, "positive", initial);
const flag = () => field("flag", "Flag", "flag", "electricity_on");
const entity = () => ref("entity", "Entity", "entity", "object");
const team = () => field("team", "Team", "team", "allies");
const objectiveSlot = () => field("slot", "Objective slot", "objective-slot", "0");
const player = () => ref("player", "Player", "player", "player");
const weapon = () => field("weapon", "Weapon", "weapon", "zombie_colt");
const itemList = () => ref("array", "In", "list", "items");
const record = () => ref("record", "Struct", "record", "settings");
const member = () => field("member", "Field", "member", "message");
const table = () => ref("table", "Array", "table", "messages");
const key = () => field("key", "Key", "string-key", "lobby");
const storedValue = () => [
  field("format", "Type", "value-format", "Text"),
  field("value", "Value", "stored-value", "Ready"),
];
export const valueFormats = ["Text", "Number", "Variable"];
export const teamNames = ["allies", "axis"];
export const chatterStates = ["Off", "On"];
const listItems = new Map([
  ["array", "entity"], ["weapon-array", "weapon-name"], ["key-list", "string"], ["generic-array", "any"],
]);
export const listItemType = type => listItems.get(type);
export const perkIds = ["specialty_fastreload", "specialty_rof", "specialty_quickrevive", "specialty_armorvest"];

// The same compatibility rules drive validation, worker captures and suggestions.
export const referenceKinds = new Set([
  "entity", "player", "array", "list", "generic-array", "path", "record", "table", "scalar", "number", "any", "boolean",
]);
export function accepts(kind, type) {
  if (kind === "list" || kind === "generic-array") return listItems.has(type);
  if (kind === "any") return type !== undefined;
  if (kind === "scalar") return ["scalar", "number", "string", "weapon-name"].includes(type);
  if (kind === "player") return type === "entity"; // Trigger activators are checked in GSC.
  return type === kind;
}
const block = (category, label, fields, tip, container = false) => ({ category, label, fields, tip, container });

export const groups = {
  "Graph interface": ["↔", "mint"],
  Entities: ["◇", "sand"], Events: ["ϟ", "gold"], Logic: ["⑂", "blue"],
  Timing: ["◷", "aqua"], Movement: ["↗", "mint"], Flags: ["⚑", "clay"],
  Audio: ["♪", "rose"], FX: ["✧", "lilac"],
  Collections: ["▤", "blue"], Inventory: ["▦", "sand"], Zombies: ["ϟ", "clay"],
  Variables: ["=", "aqua"],
};

export const blocks = {
  find: block("Entities", "Find entity", [text("target", "Targetname", "object"), name("as", "As", "object")], "Find one Radiant entity by targetname."),
  findAll: block("Entities", "Find entities", [text("target", "Targetname", "group"), name("as", "As", "items")], "Get every entity with this targetname as an array."),
  players: block("Entities", "Get players", [name("as", "As", "players")], "Collect the players currently in the map."),
  host: block("Entities", "Get host player", [name("as", "As", "host")], "Find the co-op host using the WaW mod tools host lookup."),
  playerName: block("Entities", "Read player name", [player(), name("as", "As", "display_name")], "Read this player's display name as text."),
  link: block("Entities", "Link to", [entity(), ref("parent", "Parent", "entity", "pivot")], "Attach an entity to a parent, preserving its offset. It follows the parent's movement and rotation."),
  remove: block("Entities", "Delete entity", [entity()], "Remove this entity from the running level. Use on a dedicated one-use trigger to remove its interaction prompt."),
  trigger: block("Events", "Wait for trigger", [entity(), name("as", "Activator", "activator")], "Wait for the entity’s trigger notification and keep the activator."),
  each: block("Logic", "For each", [itemList(), name("item", "Item", "item"), field("mode", "Run", "mode", "Together")], "Run the nested steps for each list item. Together starts a worker per item.", true),
  worker: block("Logic", "Start sequence", [], "Run the nested steps independently and continue with the next row.", true),
  ifFlag: block("Logic", "If flag is set", [flag()], "Run the nested steps only when the level flag is set.", true),
  wait: block("Timing", "Wait", [number("seconds", "Seconds", "0.5")], "Pause the current sequence."),
  move: block("Movement", "Move to", [entity(), ref("to", "Destination", "entity", "destination"), number("seconds", "Seconds", "2")], "Move to the destination entity’s origin."),
  yaw: block("Movement", "Rotate yaw", [entity(), field("degrees", "Degrees", "angle", "90"), number("seconds", "Seconds", "1")], "Turn a mover about its vertical axis. Change the sign to turn the opposite way."),
  movedone: block("Movement", "Wait for movement", [entity()], "Continue when this mover sends movedone. Place directly after Move to."),
  aiGoal: block("Movement", "Set AI goal position", [entity(), ref("to", "Destination", "entity", "destination")], "Order a live campaign actor to move to a reachable point."),
  missionObjective: block("Logic", "Start mission objective", [objectiveSlot(), entity(), field("textKey", "Localised string", "asset-id", "MAK_OBJ_SECURE_VILLAGE")], "Show an objective at this marker and make it the current mission objective. Use a free slot and a string included in your map."),
  completeObjective: block("Logic", "Complete mission objective", [objectiveSlot()], "Mark the objective in this slot as done."),
  battleChatter: block("Audio", "Set battle chatter", [team(), field("state", "Chatter", "chatter-state", "Off")], "Control incidental combat dialogue for one campaign AI team."),
  shellshock: block("FX", "Apply shellshock", [player(), field("preset", "Preset", "asset-id", "teargas"), number("seconds", "Seconds", "3")], "Precache a shellshock preset and apply it to the selected player for this duration."),
  teamScore: block("Logic", "Read team score", [team(), name("as", "As", "score")], "Read the team's current match score into a variable."),
  teamSound: block("Audio", "Play team sound", [team(), text("alias", "Alias", "mp_war_objective_taken")], "Play a sound alias for players on the selected team using the stock multiplayer helper."),
  teamTrigger: block("Events", "Restrict use trigger to team", [entity(), team()], "Choose which team can activate this trigger_use in a team-based match."),
  loopPath: block("Movement", "Create rounded path", [ref("from", "From", "entity", "lower"), ref("to", "To", "entity", "upper"), number("radius", "Turn radius", "24"), name("as", "As", "route")], "Create a closed vertical loop with two straight runs and semicircular ends. The markers are the turn centres."),
  follow: block("Movement", "Follow path", [entity(), ref("path", "Path", "path", "route"), number("speed", "Units/s", "48")], "Loop from the nearest point on the path at constant route speed. Keeps the entity’s angles. Runs until the entity is deleted."),
  initFlag: block("Flags", "Create flag", [field("flag", "Flag", "flag", "my_flag")], "Initialise a new level flag once. Use Wait for flag for existing flags."),
  setFlag: block("Flags", "Set flag", [field("flag", "Flag", "flag", "my_flag")], "Set an initialised level flag and wake its listeners."),
  waitFlag: block("Flags", "Wait for flag", [flag()], "Use the stock utility to wait. An already-set flag passes immediately."),
  sound: block("Audio", "Play sound", [entity(), text("alias", "Alias", "sound_alias")], "Play a sound alias on the selected entity."),
  fx: block("FX", "Play FX", [entity(), text("asset", "Effect", "impacts/large_woodhit")], "Precache the effect in init and play it at the entity’s origin."),
  fxTag: block("FX", "Play FX on tag", [entity(), text("asset", "Effect", "env/electrical/fx_elec_wire_spark_burst"), text("tag", "Tag", "J_SpineLower")], "Play a cached effect on a named tag of a model or player."),
  weaponList: block("Collections", "Create weapon list", [field("items", "Weapon IDs", "weapon-list", "zombie_colt, zombie_kar98k"), name("as", "As", "weapons")], "Enter comma-separated weapon IDs. The exporter precaches each item."),
  weaponKeys: block("Collections", "Get registered weapon names", [name("as", "As", "weapons")], "Read the string keys of the stock Zombies weapon table with GetArrayKeys."),
  createStruct: block("Collections", "Create struct", [name("as", "As", "settings")], "Create an empty record that groups related values under field names."),
  setField: block("Collections", "Set struct field", [record(), member(), ...storedValue()], "Store text, a number or an earlier value in a named field. Setting it again replaces its value."),
  readField: block("Collections", "Read struct field", [record(), member(), name("as", "As", "message")], "Copy a field into a variable for later steps."),
  createTable: block("Collections", "Create keyed array", [name("as", "As", "messages")], "Create an empty array that looks up values by text keys."),
  setEntry: block("Collections", "Set keyed entry", [table(), key(), ...storedValue()], "Store a value under a text key. Choose $name to use a variable as the key."),
  readEntry: block("Collections", "Read keyed entry", [table(), key(), name("as", "As", "message")], "Read the value at a text key. Choose $name to use a variable as the key."),
  arrayKeys: block("Collections", "Get array keys", [table(), name("as", "As", "keys")], "Get a list of the current keys. Use it with For each or Pick random item."),
  showValue: block("Logic", "Show value", [ref("value", "Variable", "scalar", "message")], "Display a text or numeric value on screen for all players."),
  showMessage: block("Logic", "Show message", [field("message", "Message", "message", "Welcome, {display_name}!")], "Display a message to everyone. Put an earlier text or numeric variable in braces, such as {display_name}."),
  teamMessage: block("Logic", "Message player's team", [player(), text("message", "Message", "Route secured")], "Send a message to the activating player's team in a team-based multiplayer match."),
  pick: block("Collections", "Pick random item", [itemList(), name("as", "As", "choice")], "Choose one list item with RandomInt. An empty list stops this sequence."),
  spawnOrigin: block("Entities", "Spawn origin", [entity(), name("as", "As", "anchor")], "Spawn a script_origin at the source position and copy its angles."),
  spawnModel: block("Entities", "Spawn model", [entity(), field("model", "XModel", "asset-id", "zombie_teddybear"), name("as", "As", "prop")], "Precache an xmodel and spawn a script_model at the source position and angles."),
  give: block("Inventory", "Give weapon", [player(), weapon(), field("as", "Save ID as", "optional-name", "")], "Give a WaW inventory item. Optionally name its ID for later blocks, such as an announcement."),
  take: block("Inventory", "Take weapon", [player(), weapon()], "Remove the specified weapon or equipment if the player has it."),
  equip: block("Inventory", "Switch weapon", [player(), weapon()], "Switch to the weapon if the player owns it."),
  clip: block("Inventory", "Set clip ammo", [player(), weapon(), field("amount", "Count", "count", "2")], "Set the clip count of an owned item. WaW stores stick grenades in the clip."),
  waitLoadout: block("Inventory", "Wait for player loadout", [player()], "Wait for the loadout_given player flag set by the mod tools loadout script."),
  perk: block("Zombies", "Give perk", [player(), field("perk", "Perk", "perk-id", perkIds[0])], "Grant a stock perk, add its HUD icon and run the stock downed-player cleanup."),
  maxAmmo: block("Zombies", "Activate Max Ammo", [], "Apply the registered Max Ammo power-up to the team immediately."),
  boxLimit: block("Zombies", "Limit box weapon", [weapon(), field("amount", "Copies", "count", "1")], "Set the stock mystery box limit for a registered weapon. Zero excludes it from future rolls."),
  wallBuy: block("Zombies", "Start wall purchase", [entity(), ref("display", "Display model", "entity", "display"), weapon()], "Run the stock weapon and ammo purchase handler on a dedicated trigger_use with a named display model."),
};

export const gameModes = ["Single player", "Multiplayer", "Zombies"];
const modeLimits = {
  missionObjective: ["Single player"], completeObjective: ["Single player"], battleChatter: ["Single player"], shellshock: ["Single player"],
  teamScore: ["Multiplayer"], teamSound: ["Multiplayer"], teamTrigger: ["Multiplayer"],
  aiGoal: ["Single player"], teamMessage: ["Multiplayer"],
  host: ["Single player", "Zombies"], waitLoadout: ["Zombies"], weaponKeys: ["Zombies"],
};

export function supportsMode(type, mode) {
  if (blocks[type].category === "Zombies") return mode === "Zombies";
  return !modeLimits[type] || modeLimits[type].includes(mode);
}

export function makeStep(type, mode = "Zombies") {
  const spec = blocks[type];
  const step = { id: crypto.randomUUID(), type, values: Object.fromEntries(spec.fields.map(f => [f.key, f.initial])) };
  if (mode !== "Zombies") {
    const sidearm = mode === "Multiplayer" ? "colt_mp" : "colt";
    if ("weapon" in step.values) step.values.weapon = sidearm;
    if (type === "weaponList") step.values.items = sidearm;
    if (type === "spawnModel") step.values.model = "";
    if (step.values.flag === "electricity_on") step.values.flag = "my_flag";
  }
  if (spec.container) step.steps = [];
  return step;
}

export function newDocument(mode = "Zombies") {
  return { version: 1, mode, filename: "my_behaviour", title: "My behaviour", notes: "", steps: [] };
}

export function parseDocument(input) {
  if (input.length > 1_000_000) throw Error("This document exceeds 1 MB.");
  const doc = JSON.parse(input);
  if (doc?.version !== 1 || !["filename", "title", "notes"].every(k => typeof doc[k] === "string")) {
    throw Error("Open a version 1 WaW behaviour document.");
  }
  const ids = new Set();
  const mode = Object.hasOwn(doc, "mode") ? doc.mode : "Zombies";
  if (!gameModes.includes(mode)) throw Error("Unknown WaW game mode.");
  function read(steps, depth) {
    if (!Array.isArray(steps) || depth > 16) throw Error("Invalid or excessively nested steps.");
    return steps.map(step => {
      if (!step || !Object.hasOwn(blocks, step.type) || typeof step.id !== "string" || !step.id || ids.has(step.id) || ids.size >= 500) {
        throw Error("Invalid, duplicate or unsupported block in document.");
      }
      ids.add(step.id);
      const spec = blocks[step.type];
      const values = {};
      for (const f of spec.fields) {
        if (f.kind === "optional-name" && !Object.hasOwn(step.values ?? {}, f.key)) {
          values[f.key] = "";
          continue;
        }
        if (typeof step.values?.[f.key] !== "string") throw Error("Missing field in " + spec.label + ".");
        values[f.key] = step.values[f.key];
      }
      const node = { id: step.id, type: step.type, values };
      if (spec.container) node.steps = read(step.steps, depth + 1);
      return node;
    });
  }
  return { version: 1, mode, filename: doc.filename, title: doc.title, notes: doc.notes, steps: read(doc.steps, 0) };
}
