// Extra control-flow operations used by the graph compiler alongside ordinary steps.
const output = { key: "as", label: "Result", kind: "name", initial: "length" };
const arrayInput = { key: "array", label: "Array", kind: "generic-array", initial: "" };
const indexInput = { key: "index", label: "Index", kind: "number", initial: "" };
export const graphPrimitives = {
  getVariable: {
    category: "Variables",
    label: "Get variable",
    tip: "Read the current value of a local variable or input by name.",
    fields: [
      { key: "name", label: "Variable", kind: "variable-read", initial: "value" },
      { ...output, initial: "current_value" },
    ],
  },
  setVariable: {
    category: "Variables",
    label: "Set variable",
    tip: "Assign a value to a local variable. The first assignment creates it.",
    fields: [
      { key: "name", label: "Variable", kind: "variable-write", initial: "value" },
      { key: "value", label: "Value", kind: "any", initial: "" },
    ],
  },
  booleanValue: {
    category: "Logic",
    label: "Boolean",
    tip: "Supply true or false.",
    fields: [
      { key: "literal", label: "Value", kind: "boolean-literal", initial: "true" },
      { ...output, initial: "condition" },
    ],
  },
  equalValues: {
    category: "Logic",
    label: "Equal (==)",
    tip: "Check whether two values are equal and output a Boolean.",
    fields: [
      { key: "left", label: "A", kind: "any", initial: "" },
      { key: "right", label: "B", kind: "any", initial: "" },
      { ...output, initial: "equal" },
    ],
  },
  compareNumbers: {
    category: "Logic",
    label: "Compare numbers",
    tip: "Compare two numbers with an operator and output a Boolean.",
    fields: [
      { key: "left", label: "A", kind: "number", initial: "" },
      { key: "operator", label: "Operator", kind: "comparison", initial: ">" },
      { key: "right", label: "B", kind: "number", initial: "" },
      { ...output, initial: "comparison" },
    ],
  },
  numberValue: {
    category: "Logic",
    label: "Number",
    tip: "Supply a numeric value to another node.",
    fields: [
      { key: "literal", label: "Value", kind: "numeric-literal", initial: "1" },
      { ...output, initial: "number" },
    ],
  },
  textValue: {
    category: "Logic",
    label: "Text",
    tip: "Supply a text value to another node.",
    fields: [
      { key: "literal", label: "Value", kind: "text-literal", initial: "Ready" },
      { ...output, initial: "text" },
    ],
  },
  createArray: {
    category: "Collections",
    label: "Create array",
    tip: "Create an empty indexed array.",
    fields: [{ ...output, initial: "items" }],
  },
  readArrayItem: {
    category: "Collections",
    label: "Read array item",
    tip: "Read the value at a whole-number index. The first item is at index 0.",
    fields: [arrayInput, indexInput, { ...output, initial: "item" }],
  },
  setArrayItem: {
    category: "Collections",
    label: "Set array item",
    tip: "Write an item at a whole-number index. Supply the array length as the index to append.",
    fields: [arrayInput, indexInput, { key: "item", label: "Item", kind: "any", initial: "" }],
  },
  size: {
    category: "Collections",
    label: "Array length",
    tip: "Count the items in a list.",
    fields: [{ key: "array", label: "List", kind: "list", initial: "" }, output],
  },
  branch: {
    category: "Logic",
    label: "Compare and branch",
    legacy: true,
    container: true,
    alternate: true,
    tip: "Compare two values, run the matching path, then continue at Next.",
    fields: [
      { key: "left", label: "Left", kind: "operand", initial: "0" },
      { key: "operator", label: "Compare", kind: "comparison", initial: ">" },
      { key: "right", label: "Right", kind: "operand", initial: "0" },
    ],
  },
  branchBoolean: {
    category: "Logic",
    label: "Branch",
    container: true,
    alternate: true,
    tip: "Run the True or False path using a Boolean condition, then continue at Next.",
    fields: [{ key: "condition", label: "Condition", kind: "boolean", initial: "" }],
  },
};
export const comparisons = ["==", "!=", ">", ">=", "<", "<="];
export const numericLiteral = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
