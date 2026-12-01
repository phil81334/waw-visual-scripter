// Extra control-flow operations used by the graph compiler alongside ordinary steps.
const output = { key: "as", label: "Result", kind: "name", initial: "length" };
export const graphPrimitives = {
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
  size: {
    category: "Collections",
    label: "Array length",
    tip: "Count the items in a list.",
    fields: [{ key: "array", label: "List", kind: "list", initial: "" }, output],
  },
  branch: {
    category: "Logic",
    label: "Branch",
    container: true,
    tip: "Compare two values, run the matching path, then continue at Next.",
    fields: [
      { key: "left", label: "Left", kind: "operand", initial: "0" },
      { key: "operator", label: "Compare", kind: "comparison", initial: ">" },
      { key: "right", label: "Right", kind: "operand", initial: "0" },
    ],
  },
};
export const comparisons = ["==", "!=", ">", ">=", "<", "<="];
export const numericLiteral = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
