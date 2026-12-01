import { graphInterface, portTypes, validateSignature } from "./graph-functions.js";
import { reconcileFunctionWires } from "./graph.js";
import { confirmAction } from "./file-picker.js";

const byId = id => document.getElementById(id);

export function graphPorts({ currentGraph, edit }) {
  const dialog = byId("graph-ports");
  const list = byId("signature-ports");
  const add = byId("signature-add");
  const error = byId("signature-error");
  let graph, node, side;

  function addRow(port) {
    const row = document.createElement("div");
    row.className = "signature-pin";
    row.dataset.id = port.id;
    const name = document.createElement("input");
    name.setAttribute("aria-label", side + " name");
    name.value = port.name;
    name.maxLength = 40;
    name.spellcheck = false;
    const kind = document.createElement("select");
    kind.setAttribute("aria-label", side + " type");
    for (const [value, label] of portTypes) kind.add(new Option(label, value));
    kind.value = port.kind;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Remove " + side);
    remove.onclick = () => {
      row.remove();
      add.disabled = false;
      add.focus();
    };
    row.append(name, kind, remove);
    list.append(row);
    add.disabled = list.children.length >= 16;
    return name;
  }

  add.onclick = () => addRow({ id: crypto.randomUUID(), name: "", kind: "any" }).focus();
  byId("cancel-signature").onclick = () => dialog.close();
  let applying = false;
  byId("signature-form").onsubmit = async event => {
    event.preventDefault();
    if (applying) return;
    const ports = [...list.children].map(row => ({
      id: row.dataset.id,
      name: row.querySelector("input").value.trim(),
      kind: row.querySelector("select").value,
    }));
    const signature = { id: "graph", name: "graph", ...graphInterface(graph), [side + "s"]: ports };
    applying = true;
    try {
      validateSignature(signature, []);
      const trial = structuredClone(graph);
      trial.nodes.find(candidate => candidate.id === node.id).ports = ports;
      reconcileFunctionWires(trial);
      const lost = graph.wires.length - trial.wires.length;
      if (lost && !await confirmAction("Disconnect changed pins?",
        "This change removes " + lost + " wire(s).", "Apply changes")) return;
      if (!dialog.open || graph !== currentGraph()) return;
      if (JSON.stringify(ports) !== JSON.stringify(node.ports)) {
        edit(() => {
          node.ports = ports;
          graph.wires = trial.wires;
        });
      }
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
    } finally {
      applying = false;
    }
  };

  return function open(target) {
    graph = currentGraph();
    node = target;
    side = node.type === "inputs" ? "input" : "output";
    byId("signature-heading").textContent = side === "input" ? "Graph inputs" : "Graph outputs";
    error.textContent = "";
    list.replaceChildren();
    add.textContent = side === "input" ? "+ Input" : "+ Output";
    add.disabled = false;
    for (const port of node.ports) addRow(port);
    dialog.showModal();
    (list.querySelector("input") ?? add).focus();
  };
}
