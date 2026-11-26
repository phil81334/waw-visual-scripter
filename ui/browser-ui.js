import { highlightGscLine } from "./gsc-highlight.js";

const stopWords = new Set("a an the how do does did i we to can my in what of is with and".split(" "));

export function words(text) {
  return (text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(word => !stopWords.has(word));
}

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function codeBlock(text) {
  const code = element("pre", undefined, "code-text");
  for (const [i, line] of text.split("\n").entries()) {
    if (i) code.append("\n");
    for (const [kind, word] of highlightGscLine(line)) code.append(kind ? element("span", word, kind) : word);
  }
  return code;
}

export async function readAsset(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error("Could not read " + path);
  return response.json();
}

export function enableDialogResizing(dialog) {
  const grip = dialog.querySelector(".dialog-grip");
  const key = "waw-visual-scripter.dialog-size." + dialog.id;
  let drag;

  function size(width, height) {
    dialog.style.width = Math.round(Math.min(innerWidth - 16, Math.max(460, width))) + "px";
    dialog.style.height = Math.round(Math.min(innerHeight - 16, Math.max(280, height))) + "px";
  }
  function remember() {
    const { width, height } = dialog.getBoundingClientRect();
    try { localStorage.setItem(key, JSON.stringify([width, height])); } catch { /* Storage is optional. */ }
  }
  function reset() {
    dialog.style.removeProperty("width");
    dialog.style.removeProperty("height");
    try { localStorage.removeItem(key); } catch { /* Storage is optional. */ }
  }
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(saved) && saved.length === 2 && saved.every(Number.isFinite)) size(...saved);
  } catch { /* Use the default size for an invalid saved preference. */ }
  grip.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    const { width, height } = dialog.getBoundingClientRect();
    drag = { x: event.clientX, y: event.clientY, width, height };
    grip.setPointerCapture(event.pointerId);
  };
  grip.onpointermove = event => {
    if (!drag || !grip.hasPointerCapture(event.pointerId)) return;
    // The dialog stays centred, so each edge moves by half the dimension change.
    size(drag.width + 2 * (event.clientX - drag.x), drag.height + 2 * (event.clientY - drag.y));
  };
  grip.onlostpointercapture = () => {
    if (drag && dialog.open) remember();
    drag = null;
  };
  grip.ondblclick = reset;
  grip.onkeydown = event => {
    if (event.key === "Home") { event.preventDefault(); reset(); return; }
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!direction) return;
    event.preventDefault();
    const { width, height } = dialog.getBoundingClientRect();
    size(width + direction[0] * 24, height + direction[1] * 24);
    remember();
  };
}
