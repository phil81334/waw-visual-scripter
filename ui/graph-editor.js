import { canvasControls } from "./graph-canvas.js";
import { groups, referenceKinds } from "./blocks.js";
import { comparisons } from "./graph-primitives.js";
import { connect, createNode, flowPorts, nodeSpec, pins } from "./graph.js";

const $ = (id) => document.getElementById(id);
const svgNS = "http://www.w3.org/2000/svg";
const width = 205;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

export function graphEditor({ getDocument, getRoot, openFunction, edit, fieldChange, endField, status, selectNode }) {
  const view = $("graph-view"),
    world = $("graph-world"),
    wires = $("graph-wires");
  let pending = null,
    pointer = null,
    frame = 0;
  const cards = new Map(),
    sockets = new Map();
  const key = (id, port, direction) => JSON.stringify([id, port, direction]);
  const navigation = canvasControls({
    view,
    world,
    cards,
    getDocument,
    getRoot,
    edit,
    selectNode,
    status,
    redraw,
    cancelWire: cancel,
    fieldChange,
    endField,
  });
  function position(socket) {
    const zoom = navigation.zoom;
    const r = socket.getBoundingClientRect(),
      origin = world.getBoundingClientRect();
    return [(r.left + r.width / 2 - origin.left) / zoom, (r.top + r.height / 2 - origin.top) / zoom];
  }
  function curve(a, b) {
    // Fold a returning wire through the gap between rows, outside the card edges.
    if (b[0] < a[0] && Math.abs(b[1] - a[1]) > 60) {
      const middle = (a[1] + b[1]) / 2,
        turn = 18;
      return (
        "M " +
        a +
        " C " +
        [a[0] + turn, a[1]] +
        " " +
        [a[0] + turn, middle] +
        " " +
        [a[0], middle] +
        " L " +
        [b[0], middle] +
        " C " +
        [b[0] - turn, middle] +
        " " +
        [b[0] - turn, b[1]] +
        " " +
        b
      );
    }
    const bend = clamp(Math.abs(b[0] - a[0]) * 0.48, 32, 145);
    return "M " + a + " C " + [a[0] + bend, a[1]] + " " + [b[0] - bend, b[1]] + " " + b;
  }
  function draw() {
    frame = 0;
    if (view.hidden) return;
    const zoom = navigation.zoom;
    const fragment = document.createDocumentFragment();
    for (const wire of getDocument().wires) {
      const from = sockets.get(key(wire.from, wire.out, "out")),
        to = sockets.get(key(wire.to, wire.input, "in"));
      if (!from || !to) continue;
      const line = document.createElementNS(svgNS, "path");
      line.setAttribute("d", curve(position(from), position(to)));
      line.setAttribute("class", flowPorts.has(wire.out) ? "flow" : "data");
      fragment.append(line);
    }
    if (pending && pointer) {
      const start = position(pending.element);
      const bounds = world.getBoundingClientRect();
      const end = [(pointer.x - bounds.left) / zoom, (pointer.y - bounds.top) / zoom];
      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", pending.dir === "out" ? curve(start, end) : curve(end, start));
      path.setAttribute("class", pending.element.classList.contains("flow") ? "flow" : "data");
      path.setAttribute("stroke-dasharray", "5 4");
      fragment.append(path);
    }
    wires.replaceChildren(fragment);
  }
  function redraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  new ResizeObserver(redraw).observe(view);
  function cancel() {
    pending = null;
    pointer = null;
    for (const s of sockets.values()) s.classList.remove("pending");
    redraw();
  }
  view.addEventListener("pointermove", (e) => {
    if (!pending) return;
    pointer = { x: e.clientX, y: e.clientY };
    redraw();
  });
  function pickPin(target) {
    const { id, port, dir } = target.dataset;
    if (!pending || pending.dir === dir) {
      const same = pending?.element === target;
      cancel();
      if (!same) {
        pending = { id, port, dir, element: target };
        target.classList.add("pending");
        status("Choose a matching " + (dir === "out" ? "input" : "output") + ". Escape cancels.");
      }
      return;
    }
    const a = dir === "out" ? { id, port } : pending,
      b = dir === "in" ? { id, port } : pending;
    try {
      const next = connect(getDocument(), { from: a.id, out: a.port, to: b.id, input: b.port }, getRoot());
      cancel();
      edit(() => {
        getDocument().wires = next;
      });
    } catch (err) {
      status(err.message);
    }
  }
  function disconnect(n, port, dir) {
    cancel();
    const doc = getDocument();
    const rest = doc.wires.filter((w) =>
      dir === "in" ? !(w.to === n.id && w.input === port) : !(w.from === n.id && w.out === port),
    );
    if (rest.length !== doc.wires.length)
      edit(() => {
        doc.wires = rest;
      });
  }
  function pin(n, port, dir, label, flow) {
    const row = element("div", "socket-row " + dir);
    const socket = element("button", "socket " + (flow ? "flow" : "data"));
    Object.assign(socket.dataset, { id: n.id, port, dir });
    const description = specFor(n).label + " " + label + " " + (dir === "out" ? "output" : "input");
    socket.setAttribute("aria-label", description);
    socket.title = description + " · Click two pins or drag between them. Alt-click to disconnect.";
    const connected = getDocument().wires.some((w) =>
      dir === "out" ? w.from === n.id && w.out === port : w.to === n.id && w.input === port,
    );
    socket.classList.toggle("connected", connected);
    socket.onclick = (e) => {
      if (e.altKey) disconnect(n, port, dir);
      else pickPin(socket);
    };
    socket.onpointerdown = (e) => {
      if (e.button !== 0 || e.altKey) return;
      const x = e.clientX,
        y = e.clientY;
      socket.setPointerCapture(e.pointerId);
      socket.onpointermove = (move) => {
        if (Math.abs(move.clientX - x) + Math.abs(move.clientY - y) > 4 && pending?.element !== socket) {
          cancel();
          pickPin(socket);
        }
      };
      socket.onpointerup = (up) => {
        socket.onpointermove = null;
        const other = document.elementFromPoint(up.clientX, up.clientY)?.closest(".socket");
        if (other && other !== socket) {
          cancel();
          pickPin(socket);
          pickPin(other);
          // A captured pointer also dispatches a click on its original socket.
          socket.addEventListener("click", (ev) => ev.stopImmediatePropagation(), {
            once: true,
            capture: true,
          });
        }
      };
    };
    sockets.set(key(n.id, port, dir), socket);
    row.append(socket, element("span", "", label));
    return row;
  }
  function field(n, f) {
    const label = element("label", "graph-field", f.label);
    const choices =
      f.kind === "comparison" ? comparisons : f.kind === "mode" ? ["Together", "In sequence"] : null;
    const input = element(choices ? "select" : "input");
    if (choices) for (const choice of choices) input.add(new Option(choice, choice));
    input.value = n.values[f.key];
    input.setAttribute("aria-label", specFor(n).label + " " + f.label);
    input.spellcheck = false;
    input.oninput = () =>
      fieldChange(n.id + ":" + f.key, () => {
        n.values[f.key] = input.value;
      });
    input.onblur = endField;
    label.append(input);
    return label;
  }
  const owner = () => getRoot() === getDocument() ? null : getDocument();
  const specFor = n => nodeSpec(n, getRoot(), owner());
  function cardFor(n) {
    const spec = specFor(n),
      [symbol, color] = groups[spec.category],
      ports = pins(n, getRoot(), owner());
    const card = element("section", "graph-card " + color);
    card.dataset.id = n.id;
    card.addEventListener("focusin", () => selectNode(n.id));
    card.style.left = n.x + "px";
    card.style.top = n.y + "px";
    const head = element("header", "node-head");
    head.append(element("span", "node-icon", symbol), element("strong", "", spec.label));
    if (n.type === "call") {
      head.title = "Double-click to edit this function";
      head.ondblclick = () => openFunction(n.functionId);
    }
    const grid = element("div", "pin-grid");
    const left = element("div"),
      right = element("div");
    if (n.type !== "entry") left.append(pin(n, "exec", "in", "Run", true));
    for (const f of ports.inputs) left.append(pin(n, f.key, "in", f.label, false));
    for (const port of ports.flows) {
      const label =
        port === "body" ? (n.type === "branch" ? "True" : "Body") : port === "otherwise" ? "False" : "Next";
      right.append(pin(n, port, "out", label, true));
    }
    for (const p of ports.outputs) right.append(pin(n, p.key, "out", p.label, false));
    grid.append(left, right);
    card.append(head, grid);
    for (const f of spec.fields) {
      if (referenceKinds.has(f.kind)) continue;
      if (
        ["weapon", "operand", "positive", "angle"].includes(f.kind) &&
        getDocument().wires.some((w) => w.to === n.id && w.input === f.key)
      )
        continue;
      card.append(field(n, f));
    }
    return card;
  }
  function render() {
    cancel();
    cards.clear();
    sockets.clear();
    for (const c of world.querySelectorAll("[data-layout-id]")) c.remove();
    const frag = document.createDocumentFragment();
    const doc = getDocument();
    const frames = doc.frames ?? [];
    const sorted = new Set();
    const addFrame = (item) => {
      if (sorted.has(item.id)) return;
      if (item.parent) addFrame(frames.find((f) => f.id === item.parent));
      sorted.add(item.id);
      const el = navigation.annotation(item, true);
      cards.set(item.id, el);
      frag.append(el);
    };
    frames.forEach(addFrame);
    for (const item of doc.comments ?? []) {
      const el = navigation.annotation(item, false);
      cards.set(item.id, el);
      frag.append(el);
    }
    for (const n of doc.nodes) {
      const c = cardFor(n);
      cards.set(n.id, c);
      frag.append(c);
    }
    for (const [id, el] of cards) el.dataset.layoutId = id;
    world.append(frag);
    navigation.rendered();
    draw();
  }
  function insert(type, functionId, point) {
    const doc = getDocument();
    if (doc.nodes.length >= 250) {
      status("Graph limit reached (250 nodes).");
      return;
    }
    const p = point ?? navigation.center();
    let x = Math.round(p.x - width / 2),
      y = Math.round(p.y - 48);
    while (doc.nodes.some((n) => Math.abs(n.x - x) < width / 2 && Math.abs(n.y - y) < 40)) {
      x += 32;
      y += 48;
    }
    const n = type === "call" ? {id: crypto.randomUUID(), type, functionId, x, y, values: {}}
      : createNode(type, { nodes: doc.nodes, mode: getRoot().mode }, x, y);
    n.parent = navigation.parentFor({ x, y, w: width, h: 90 }, new Set());
    edit(() => doc.nodes.push(n));
    navigation.selectAfter([n.id]);
  }
  view.ondragover = e => {
    if (e.dataTransfer.types.includes("application/x-waw-function")) e.preventDefault();
  };
  view.ondrop = e => {
    const id = e.dataTransfer.getData("application/x-waw-function");
    if (!id) return;
    e.preventDefault();
    if (![...document.querySelectorAll("[data-call-function]")].some(b => b.dataset.callFunction === id)) return;
    const bounds = view.getBoundingClientRect();
    insert("call", id, navigation.scene({x: e.clientX - bounds.left, y: e.clientY - bounds.top}));
  };
  function mark(issues) {
    const ids = new Set(issues.map((i) => i.id));
    for (const [id, card] of cards) card.classList.toggle("invalid", ids.has(id));
  }
  return { render, insert, fit: navigation.fit, mark };
}
