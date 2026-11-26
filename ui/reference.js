import { blocks } from "./blocks.js";
import { compile } from "./compiler.js";
import { highlightGscLine } from "./gsc-highlight.js";

const stopWords = new Set("a an the how do does did i we to can my in what of is with and".split(" "));

function words(text) {
  return (text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(word => !stopWords.has(word));
}

function matchScore(entry, query) {
  if (!query.trim()) return 1;
  const terms = words(query);
  const title = entry.title.toLowerCase();
  const exact = query.trim().toLowerCase();
  if (entry.fn?.module && exact === (entry.fn.module + "::" + title).toLowerCase()) return 1100;
  if (exact === title) return 1050;
  const compactTitle = title.replace(/[^a-z0-9]/g, "");
  const compactQuery = query.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (compactTitle === compactQuery) return 1000;
  if (compactQuery && compactTitle.startsWith(compactQuery)) return 50;
  const haystack = entry.search;
  if (!terms.every(term => haystack.includes(term))) return 0;
  return 1 + terms.reduce((score, term) => score + (title.includes(term) ? 5 : 1), 0);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function codeBlock(text) {
  const code = element("pre", undefined, "code-text");
  for (const [i, line] of text.split("\n").entries()) {
    if (i) code.append("\n");
    for (const [kind, word] of highlightGscLine(line)) code.append(kind ? element("span", word, kind) : word);
  }
  return code;
}

async function readAsset(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error("Could not read " + path);
  return response.json();
}

async function loadEntries(starters) {
  const [functions, evidence, utilities, documents] = await Promise.all([
    readAsset("./reference/functions.json"), readAsset("./reference/evidence.json"),
    readAsset("./reference/utilities.json"),
    Promise.all(starters.map(starter => readAsset("./examples/" + starter.filename + ".wawvs"))),
  ]);
  const entries = [...functions, ...utilities].map(fn => {
    const key = (fn.module ? fn.module + "::" + fn.name : fn.name).toLowerCase();
    const modeSources = evidence.modeSources[key];
    return { title: fn.name, kind: fn.module ? "Utility functions" : "Engine functions", fn,
      modes: Object.keys(modeSources), modeSources,
      source: fn.source ?? evidence.sources[fn.name.toLowerCase()],
      search: words([fn.name, fn.module, fn.category, fn.purpose, fn.receiver, ...fn.parameters.map(p => p.name)].join(" ")).join(" ") };
  });
  for (const [i, doc] of documents.entries()) {
    const labels = [];
    function collect(steps) {
      for (const step of steps) {
        labels.push(blocks[step.type].label);
        if (step.steps) collect(step.steps);
      }
    }
    collect(doc.steps);
    const {section, modes} = starters[i];
    entries.push({ title: doc.title, kind: "Starters", doc, section, modes,
      search: words([doc.title, section, doc.notes, ...labels].join(" ")).join(" ") });
  }
  const nameCounts = new Map();
  for (const entry of entries) {
    const name = entry.title.toLowerCase();
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  for (const entry of entries) {
    entry.label = entry.fn?.module && nameCounts.get(entry.title.toLowerCase()) > 1
      ? entry.fn.module + "::" + entry.title : entry.title;
  }
  return entries.sort((a, b) => a.title.localeCompare(b.title) || a.label.localeCompare(b.label));
}

export function enableReference(starters, documentMode, openStarter) {
  const byId = id => document.getElementById(id);
  const dialog = byId("reference");
  const query = byId("reference-query");
  const kind = byId("reference-kind");
  const mode = byId("reference-mode");
  const list = byId("reference-results");
  const detail = byId("reference-detail");
  let pending, entries = [], selected;

  function select(entry, button) {
    selected = entry;
    list.querySelector("[aria-current]")?.removeAttribute("aria-current");
    button.setAttribute("aria-current", "true");
    detail.replaceChildren(element("h3", entry.title));
    if (entry.doc) {
      const preferred = mode.value === "All modes" ? documentMode() : mode.value;
      const target = entry.modes.includes(preferred) ? preferred : entry.modes[0];
      const starter = { ...entry.doc, mode: target };
      detail.append(element("p", target + " starter · " + entry.section), element("p", starter.notes));
      const open = element("button", "Open in Behaviours", "primary");
      open.onclick = () => { dialog.close(); openStarter(starter); };
      detail.append(open, element("h4", "Generated GSC"), codeBlock(compile(starter).source));
    } else {
      const fn = entry.fn;
      const args = fn.parameters.map(p => p.name).join(", ");
      const name = fn.module ? fn.module + "::" + fn.name : fn.name;
      const signature = (fn.receiver ? fn.receiver + " " : "") + name + "(" + args + ")";
      const scope = fn.receiver ? "Call on " + fn.receiver : fn.module ? "Script function" : "Global function";
      detail.append(element("p", fn.category + " · " + scope),
        element("p", entry.modes.length ? "Stock use · " + entry.modes.join(" · ") : "Stock call found in shared scripts"),
        element("p", fn.purpose), element("h4", "Documented call form"), codeBlock(signature),
        element("h4", "Parameters"));
      const params = element("dl");
      for (const p of fn.parameters) params.append(element("dt", p.name), element("dd", p.detail));
      detail.append(fn.parameters.length ? params : element("p", "No arguments."),
        element("h4", "Result"), element("p", fn.returns), element("h4", "Example"), codeBlock(fn.example));
      if (fn.module) detail.append(element("h4", "WaW utility definition"), element("p", fn.definition, "reference-source"));
      detail.append(element("h4", "WaW mod-tools call site"),
        element("p", entry.modeSources[mode.value] ?? entry.source, "reference-source"));
    }
    detail.scrollTop = 0;
  }

  function render() {
    const matches = entries.filter(entry => (kind.value === "All entries" || entry.kind === kind.value)
      && (mode.value === "All modes" || entry.modes.includes(mode.value)))
      .map(entry => ({ entry, score: matchScore(entry, query.value) }))
      .filter(hit => hit.score > 0).sort((a, b) => b.score - a.score);
    byId("reference-count").textContent = matches.length + (matches.length === 1 ? " result" : " results");
    list.replaceChildren();
    detail.replaceChildren();
    const first = matches.find(hit => hit.score === matches[0].score && hit.entry === selected)?.entry || matches[0]?.entry;
    for (const { entry } of matches) {
      const button = element("button", entry.label);
      button.onclick = () => select(entry, button);
      list.append(button);
      if (entry === first) select(entry, button);
    }
    if (!first) detail.append(element("p", "No documented match. Try a function name or a shorter search."));
    list.scrollTop = 0;
  }
  byId("open-reference").onclick = async () => {
    mode.value = documentMode();
    dialog.showModal();
    query.focus();
    byId("reference-count").textContent = "Loading reference…";
    try {
      pending ??= loadEntries(starters);
      entries = await pending;
      render();
    } catch (error) {
      pending = null;
      byId("reference-count").textContent = error.message;
    }
  };
  byId("close-reference").onclick = () => dialog.close();
  dialog.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
  });
  query.oninput = render;
  kind.onchange = render;
  mode.onchange = render;
}
