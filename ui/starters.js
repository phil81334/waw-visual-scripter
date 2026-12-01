import { blocks, gameModes, parseDocument } from "./blocks.js";
import { codeBlock, element, readAsset, words } from "./browser-ui.js";
import { compile } from "./compiler.js";
import { starterCatalog } from "./starter-catalog.js";
import { compileGraph, nodeSpec, parseEditorDocument } from "./graph.js";

const graphCatalog = [
  {filename:"random_player_weapon", section:"Players", modes:["Zombies"]},
  {filename:"escalator", section:"Movement", modes:gameModes},
  {filename:"count_group", section:"Functions", modes:gameModes},
];

async function loadGraphs() {
  return Promise.all(graphCatalog.map(async entry => {
    const data = await readAsset("./graphs/" + entry.filename + ".wawvs");
    const doc = parseEditorDocument(JSON.stringify(data));
    const search = words([doc.title, doc.filename, entry.section, doc.notes, ...doc.nodes.map(n=>nodeSpec(n,doc).label)].join(" ")).join(" ");
    return {...entry,doc,search};
  }));
}

async function loadStarters() {
  return Promise.all(starterCatalog.map(async entry => {
    const data = await readAsset("./examples/" + entry.filename + ".wawvs");
    const doc = parseDocument(JSON.stringify(data));
    const labels = [];
    function collect(steps) {
      for (const step of steps) {
        labels.push(blocks[step.type].label);
        if (step.steps) collect(step.steps);
      }
    }
    collect(doc.steps);
    const search = words([doc.title, doc.filename, entry.section, doc.notes, ...labels].join(" ")).join(" ");
    return { ...entry, doc, search };
  }));
}

export function enableStarters(documentMode, inGraph, openStarter) {
  const byId = id => document.getElementById(id);
  const dialog = byId("starters");
  const mode = byId("starter-mode");
  const query = byId("starter-query");
  const list = byId("starter-results");
  const detail = byId("starter-detail");
  const open = byId("use-starter");
  const catalogs = new Map();
  let entries = [], selected, preview;

  function select(entry, button) {
    selected = entry;
    list.querySelector("[aria-current]")?.removeAttribute("aria-current");
    button.setAttribute("aria-current", "true");
    preview = { ...entry.doc, mode: mode.value };
    const result = preview.kind === "graph" ? compileGraph(preview) : compile(preview);
    detail.replaceChildren(element("h3", entry.doc.title), codeBlock(result.source));
    detail.scrollTop = 0;
    open.disabled = false;
  }

  function render() {
    const terms = words(query.value);
    const matches = entries.filter(entry => entry.modes.includes(mode.value) &&
      terms.every(term => entry.search.includes(term)));
    const first = matches.includes(selected) ? selected : matches[0];
    list.replaceChildren();
    detail.replaceChildren();
    preview = null;
    open.disabled = true;
    byId("starter-count").textContent = matches.length + (matches.length === 1 ? " starter" : " starters");
    let section;
    for (const entry of matches) {
      if (entry.section !== section) {
        section = entry.section;
        list.append(element("h3", section, "starter-group"));
      }
      const button = element("button", entry.doc.title);
      button.dataset.filename = entry.filename;
      button.onclick = () => select(entry, button);
      list.append(button);
      if (entry === first) select(entry, button);
    }
    if (!first) detail.append(element("p", "No matching starters. Try another search or game mode."));
  }

  byId("open-starters").onclick = async () => {
    const graph = inGraph();
    byId("starters-title").textContent = graph ? "Starter graphs" : "Starter behaviours";
    open.textContent = graph ? "Open in Graph" : "Open in Behaviours";
    open.disabled = true;
    preview = null;
    entries = [];
    list.replaceChildren();
    detail.replaceChildren();
    mode.value = documentMode();
    dialog.showModal();
    query.focus();
    byId("starter-count").textContent = "Loading starters…";
    try {
      if (!catalogs.has(graph)) catalogs.set(graph,graph ? loadGraphs() : loadStarters());
      const loaded = await catalogs.get(graph);
      if (!dialog.open || graph !== inGraph()) return;
      entries = loaded;
      render();
    } catch (error) {
      catalogs.delete(graph);
      byId("starter-count").textContent = error.message;
    }
  };
  query.oninput = render;
  mode.onchange = render;
  byId("close-starters").onclick = () => dialog.close();
  open.onclick = () => {
    if (!preview) return;
    dialog.close();
    openStarter(structuredClone(preview));
  };
}
