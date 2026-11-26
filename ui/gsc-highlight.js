// The preview reads compiler output one line at a time. Leave whitespace and
// punctuation in the stream so copying the preview preserves the source exactly.
const tokens = /\/\/.*|"(?:\\.|[^"\\])*"?|[a-z_]\w*(?:\\[a-z_]\w*)*(?=::)|[a-z_]\w*|(?:\d+\.\d*|\.\d+|\d+)(?:e[+-]?\d+)?|::|\.|\s+|./gi;
const keywords = new Set(["if", "else", "for", "while", "return", "thread", "wait", "waittill"]);
const builtins = new Set(["self", "level", "game", "true", "false", "undefined"]);
const engineCalls = new Set([
  "acos", "cos", "delete", "distance", "getent", "getentarray", "getplayers",
  "gettime", "int", "isdefined", "linkto", "loadfx", "moveto", "playfx",
  "playsound", "println", "rotateyaw", "sin", "spawnstruct", "vectordot", "vectornormalize",
  "getarraykeys", "giveweapon", "hasperk", "hasweapon", "hide", "isalive", "isplayer",
  "playfxontag", "precacheitem", "precachemodel", "randomint", "setcursorhint",
  "sethintstring", "setmodel", "setperk", "setweaponammoclip", "spawn", "switchtoweapon",
  "takeweapon", "usetriggerrequirelookat", "iprintln",
  "getteamscore", "objective_add", "objective_current", "objective_state",
  "precacheshellshock", "setteamfortrigger", "shellshock",
]);

export function* highlightGscLine(line) {
  let previous = "";
  for (const match of line.matchAll(tokens)) {
    const word = match[0];
    let kind = "";
    if (word.startsWith("//")) kind = "comment";
    else if (word.startsWith('"')) kind = "string";
    else if (/^(?:\d|\.\d)/.test(word)) kind = /[.e]/i.test(word) ? "float" : "integer";
    else if (/^[a-z_]/i.test(word)) {
      const lower = word.toLowerCase();
      const after = match.index + word.length;
      if (previous === ".") kind = "member";
      else if (previous === "::") kind = "module-call";
      else if (line.startsWith("::", after)) kind = "namespace";
      else if (keywords.has(lower)) kind = "keyword";
      else if (builtins.has(lower)) kind = "builtin";
      else if (/^\s*\(/.test(line.slice(after))) kind = engineCalls.has(lower) ? "engine-call" : "script-call";
      else kind = "variable";
    }
    yield [kind, word];
    if (word.trim()) previous = word;
  }
}
