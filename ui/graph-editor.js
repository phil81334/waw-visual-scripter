import { canvasControls } from "./graph-canvas.js";
import { groups, referenceKinds } from "./blocks.js";
import { functionsOf } from "./graph-functions.js";
import { comparisons } from "./graph-primitives.js";
import { availableGraphNode, connect, createNode, flowPorts, graphNodes, graphNodeSearch, nodeSpec, pins } from "./graph.js";
import { validCoordinate } from "./graph-layout.js";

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

export function graphEditor({ getDocument, openFunction, editPorts, edit, fieldChange, endField, status, selectNode }) {
  const view = $("graph-view"),
    world = $("graph-world"),
    wires = $("graph-wires");
  let pending = null,
    pointer = null,
    frame = 0;
  let libraryDrag;
  const dropMarker = element("div", "node-drop-marker");
  dropMarker.hidden = true;
  dropMarker.setAttribute("aria-hidden", "true");
  view.append(dropMarker);
  const cards = new Map(),
    sockets = new Map();
  const key = (id, port, direction) => JSON.stringify([id, port, direction]);
  const navigation = canvasControls({
    view,
    world,
    cards,
    getDocument,
    edit,
    selectNode,
    status,
    redraw,
    cancelWire: cancel,
    nodeOptions,
    itemActions,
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
      const next = connect(getDocument(), { from: a.id, out: a.port, to: b.id, input: b.port });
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
  function nodeOptions(point) {
    const root = getDocument();
    const builtIn = Object.entries(graphNodes)
      .filter(([type]) => availableGraphNode(type, root.mode))
      .map(([type, spec]) => ({
        label: spec.label,
        detail: spec.category,
        search: graphNodeSearch(type),
        run: () => insert(type, undefined, point),
      }));
    const functions = functionsOf(root).map(fn => ({
      label: fn.name,
        detail: "Graph call",
        search: (fn.name + " " + fn.name.replaceAll("_", " ") + " graph call").toLowerCase(),
      run: () => insert("call", fn.id, point),
    }));
    return [...builtIn, ...functions];
  }
  function itemActions(node, target) {
    if (!node) return [];
    const actions = [];
    if (node.type === "call") actions.push({ label: "Open graph", run: () => openFunction(node.functionId) });
    if (node.type === "inputs" || node.type === "return")
      actions.push({ label: "Edit pins…", run: () => editPorts(node) });
    const socket = target?.closest(".socket-row")?.querySelector(".socket.connected");
    if (socket) {
      const { port, dir } = socket.dataset;
      actions.push({ label: "Disconnect pin", detail: "Alt+click", run: () => disconnect(node, port, dir) });
    }
    return actions;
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
    const choices = {
      comparison: comparisons, mode: ["Together", "In sequence"], "boolean-literal": ["true", "false"],
    }[f.kind];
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
  const specFor = n => nodeSpec(n, getDocument());
  function cardFor(n) {
    const spec = specFor(n),
      [symbol, color] = groups[spec.category],
      ports = pins(n, getDocument());
    const card = element("section", "graph-card " + color);
    card.dataset.id = n.id;
    card.style.left = n.x + "px";
    card.style.top = n.y + "px";
    const head = element("header", "node-head");
    head.append(element("span", "node-icon", symbol), element("strong", "", spec.label));
    if (n.type === "call") {
      card.classList.add("subgraph-node");
      head.title = "Double-click to open the graph used by this call";
      head.ondblclick = () => openFunction(n.functionId);
      const open = element("button", "open-node-graph", "Open graph ↗");
      open.type = "button";
      open.setAttribute("aria-label", "Open " + spec.label + " graph");
      open.onclick = () => openFunction(n.functionId);
      const kind = element("div", "subgraph-kind", "Graph call");
      kind.append(open);
      card.append(head, kind);
    }
    const grid = element("div", "pin-grid");
    const left = element("div"),
      right = element("div");
    if (n.type !== "entry" && n.type !== "inputs") left.append(pin(n, "exec", "in", "Run", true));
    for (const f of ports.inputs) left.append(pin(n, f.key, "in", f.label, false));
    for (const port of ports.flows) {
      const label =
        port === "body" ? (spec.alternate ? "True" : "Body") : port === "otherwise" ? "False" : "Next";
      right.append(pin(n, port, "out", label, true));
    }
    for (const p of ports.outputs) right.append(pin(n, p.key, "out", p.label, false));
    grid.append(left, right);
    if (n.type !== "call") card.append(head);
    card.append(grid);
    if (n.type === "inputs" || n.type === "return") {
      const controls = element("div", "graph-port-controls");
      const button = element("button", "", n.type === "inputs" ? "Edit inputs…" : "Edit outputs…");
      button.type = "button";
      button.onclick = () => editPorts(n);
      controls.append(button);
      card.append(controls);
    }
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
  function insert(type, functionId, point, { exact = false, copies } = {}) {
    const doc = getDocument();
    if (doc.nodes.length >= 250) {
      status("Graph limit reached (250 nodes).");
      return;
    }
    if ((type === "inputs" || type === "return") && doc.nodes.some(n => n.type === type)) {
      status("This graph already has an " + graphNodes[type].label + " node. Edit its pins on the canvas.");
      return;
    }
    const p = point ?? navigation.center();
    let x = navigation.place(p.x - width / 2),
      y = navigation.place(p.y - 48);
    while (!exact && doc.nodes.some((n) => Math.abs(n.x - x) < width / 2 && Math.abs(n.y - y) < 40)) {
      x += 32;
      y += 48;
    }
    if (!validCoordinate(x) || !validCoordinate(y)) {
      status("This placement is outside the graph coordinate range.");
      return;
    }
    const n = type === "call" ? {id: crypto.randomUUID(), type, functionId, x, y, values: {}}
      : createNode(type, doc, x, y);
    edit(() => {
      if (copies?.length) (doc.functions ??= []).push(...copies);
      const box = { x, y, w: width, h: 90 };
      if (exact && doc.frames?.length) {
        // Match the frame's containment check to the actual node, including its fields.
        const preview = cardFor(n);
        preview.style.visibility = "hidden";
        world.append(preview);
        box.w = preview.offsetWidth;
        box.h = preview.offsetHeight;
        preview.remove();
      }
      n.parent = navigation.parentFor(box, new Set());
      doc.nodes.push(n);
    });
    navigation.selectAfter([n.id]);
    return n.id;
  }

  function makeDraggable(button, type, functionId, onDrop) {
    button.classList.add("graph-library-node");
    let suppressClick = false;
    // Pointer capture keeps the drag inside the editor instead of asking WebView2
    // to hand a native Windows drag back to the same window.
    button.addEventListener("pointerdown", event => {
      if (event.button !== 0 || !event.isPrimary || libraryDrag) return;
      suppressClick = false;
      libraryDrag = {
        button, type, functionId, graph: getDocument(), pointerId: event.pointerId,
        startX: event.clientX, startY: event.clientY, moved: false,
      };
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener("pointermove", event => {
      const drag = libraryDrag;
      if (drag?.button !== button || drag.pointerId !== event.pointerId) return;
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
        drag.moved = suppressClick = true;
        cancel();
        button.classList.add("dragging");
        dropMarker.textContent = button.textContent;
      }
      const point = libraryDropPoint(event, drag.graph);
      dropMarker.hidden = !point;
      if (point) {
        dropMarker.style.left = point.x + "px";
        dropMarker.style.top = point.y + "px";
      }
    });
    button.addEventListener("pointerup", event => {
      const drag = libraryDrag;
      if (drag?.button !== button || drag.pointerId !== event.pointerId) return;
      const point = drag.moved && libraryDropPoint(event, drag.graph);
      endLibraryDrag();
      if (!point) return;
      const scene = navigation.scene(point);
      if (onDrop) onDrop(scene);
      else insert(drag.type, drag.functionId, scene, { exact: true });
    });
    for (const name of ["pointercancel", "lostpointercapture"]) {
      button.addEventListener(name, event => {
        if (libraryDrag?.button === button && event.pointerId === libraryDrag.pointerId) endLibraryDrag();
      });
    }
    button.addEventListener("click", event => {
      if (suppressClick && event.detail) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, {capture: true});
  }

  function libraryDropPoint(event, graph) {
    if (view.hidden || graph !== getDocument() || document.querySelector("dialog[open]")) return null;
    const {left, top, right, bottom} = view.getBoundingClientRect();
    const {clientX, clientY} = event;
    if (clientX < left || clientX >= right || clientY < top || clientY >= bottom) return null;
    return {x: clientX - left, y: clientY - top};
  }

  function endLibraryDrag() {
    libraryDrag?.button.classList.remove("dragging");
    libraryDrag = null;
    dropMarker.hidden = true;
  }

  window.addEventListener("blur", endLibraryDrag);
  document.addEventListener("keydown", event => {
    if (libraryDrag?.moved && event.key === "Escape") {
      endLibraryDrag();
      event.preventDefault();
      event.stopPropagation();
    }
  }, {capture: true});
  function mark(issues) {
    const ids = new Set(issues.map((i) => i.id));
    for (const [id, card] of cards) card.classList.toggle("invalid", ids.has(id));
  }
  return {
    render, insert, makeDraggable, mark,
    makeGraphDraggable: (button, onDrop) => makeDraggable(button, null, null, onDrop),
    fit: navigation.fit, closePopup: navigation.closePopup, focus: navigation.focus,
    cameraState: navigation.cameraState, setCamera: navigation.setCamera,
  };
}
