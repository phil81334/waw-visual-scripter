import { accepts, valueFormats } from "./blocks.js";

// Field names appear directly after a dot in GSC. Keys and text values are quoted.
const reserved = new Set(("anim animation animtree break case continue default do else endon false for foreach function game " +
  "if in level notify return self size switch thread true undefined wait waittill waittillframeend waittillmatch while").split(" "));
export const safeText = value => value.length <= 255 && !/["\\\x00-\x1f\x7f\u2028\u2029]/.test(value);
const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

// Keep literal text separate from bindings so the exporter only emits validated variables.
export function messageParts(message) {
  return message.split(/(\{[a-z][a-z0-9_]{0,63}\})/i).flatMap((part, index) => {
    if (!part) return [];
    return index % 2 ? [{ name: part.slice(1, -1).toLowerCase() }] : [{ text: part }];
  });
}

export function validateMessage(message, scope) {
  if (!message.trim() || !safeText(message)) return "enter a message of up to 255 characters without double quotes, backslashes or line breaks";
  for (const part of messageParts(message)) {
    if (part.name && !accepts("scalar", scope.get(part.name))) return "choose an earlier text or numeric variable for {" + part.name + "}";
    if (part.text && /[{}]/.test(part.text)) return "use braces around a variable name, such as {display_name}";
  }
}

export const keyVariable = key => key.startsWith("$") && !key.startsWith("$$");
export function dataReference(kind, values) {
  if (kind === "stored-value" && values.format === "Variable") return values.value;
  if (kind === "string-key" && keyVariable(values.key)) return values.key.slice(1);
  return null;
}

export function validateDataField(kind, value, values, scope) {
  const reference = dataReference(kind, values);
  if (reference !== null) {
    if (!accepts("scalar", scope.get(reference.toLowerCase()))) return "choose an earlier text or numeric variable";
  } else if (kind === "value-format") {
    if (!valueFormats.includes(value)) return "choose Text, Number or Variable";
  } else if (kind === "member") {
    if (!/^[a-z_][a-z0-9_]{0,63}$/i.test(value) || reserved.has(value.toLowerCase())) {
      return "use a field name such as message or start_time";
    }
  } else if (kind === "stored-value" && values.format === "Number") {
    if (!number.test(value) || Math.abs(Number(value)) > 2147483647) return "enter a whole number or decimal within ±2147483647";
  } else if (!safeText(value) || (kind === "string-key" && !value.trim())) {
    return "use up to 255 characters on one line without double quotes or backslashes" + (kind === "string-key" ? " and enter a nonempty key" : "");
  }
}

export function emitDataBlock(type, v, { line, comment, result, variable, quoted, scope }) {
  if (type === "createStruct" || type === "createTable") {
    const struct = type === "createStruct";
    comment(struct ? "Create an empty struct. Each field holds one named value." :
      "Create an empty array. Each text key will identify one entry.");
    line(result + " = " + (struct ? "spawnStruct()" : "[]") + ";");
    return;
  }
  if (type === "showValue") {
    comment("Display this value for all players. Adding an empty string also turns a number into text.");
    line('iPrintLn("" + ' + variable(v.value) + ");");
    return;
  }
  if (type === "showMessage") {
    const parts = messageParts(v.message);
    const terms = parts.map(part => part.name ? variable(part.name) : quoted(part.text));
    if (parts[0].name && scope.get(parts[0].name) === "scalar") terms.unshift('""');
    comment("Join the values and text into one message. Calling iPrintLn without a player shows it to everyone.");
    line("iPrintLn(" + terms.join(" + ") + ");");
    return;
  }
  if (type === "arrayKeys") {
    comment("Collect the current keys into a list. Each item is a key that can look up its value.");
    line(result + " = getArrayKeys(" + variable(v.table) + ");");
    return;
  }

  const field = type === "setField" || type === "readField";
  let access;
  if (field) {
    access = variable(v.record) + "." + v.member.toLowerCase();
  } else {
    let key;
    if (keyVariable(v.key)) {
      const name = v.key.slice(1).toLowerCase();
      key = scope.get(name) === "scalar" ? '"" + ' + variable(name) : variable(name);
    } else {
      key = quoted(v.key.startsWith("$$") ? v.key.slice(1) : v.key);
    }
    access = variable(v.table) + "[" + key + "]";
  }
  if (type === "setField" || type === "setEntry") {
    const value = v.format === "Variable" ? variable(v.value) : v.format === "Text" ? quoted(v.value) : v.value;
    comment(field ? "Store this value in the named field. A later read can retrieve it." :
      "Store this value under its key. Using the same key again replaces the previous value.");
    line(access + " = " + value + ";");
  } else {
    comment("Check whether this " + (field ? "field" : "key") + " has a value before reading it. A missing value stops this sequence.");
    line("if (!isDefined(" + access + "))");
    line("{");
    line("println(" + quoted("Missing " + (field ? "struct field " + v.record + "." + v.member : "entry in " + v.table)) + ");", 1);
    line("return;", 1);
    line("}");
    line(result + " = " + access + ";");
  }
}
