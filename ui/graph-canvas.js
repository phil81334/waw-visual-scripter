import { copyGroup, deleteGroup, itemsOf, pasteGroup, withChildren } from "./graph-layout.js";
import { newGraph, validateCanvas } from "./graph.js";
import { boundary } from "./graph-functions.js";
import { graphPopup } from "./graph-popup.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const editable = "input,select,textarea,[contenteditable=true]";
const format = "WaW Visual Scripter selection\n";
const byId = (id) => document.getElementById(id);
const gridSize = 16;

function bounds(rects) {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x)),
    y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  };
}
const contains = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
const overlaps = (a, b) => a.x <= b.x + b.w && a.y <= b.y + b.h && a.x + a.w >= b.x && a.y + a.h >= b.y;

export function canvasControls({
  view,
  world,
  cards,
  getDocument,
  edit,
  selectNode,
  status,
  redraw,
  cancelWire,
  nodeOptions,
  itemActions,
  fieldChange,
  endField,
}) {
  let zoom = 1,
    panX = 0,
    panY = 0,
    selection = new Set(),
    highlightedNode = null,
    gesture,
    lastPointer,
    activeDoc;
  const marquee = document.createElement("div");
  marquee.className = "graph-marquee";
  marquee.hidden = true;
  view.append(marquee);
  const focus = () => view.focus({ preventScroll: true });
  const popup = graphPopup(view, focus);
  const snapButton = byId("graph-snap");
  let snapping = false;
  snapButton.onclick = () => {
    snapping = !snapping;
    snapButton.setAttribute("aria-pressed", String(snapping));
  };
  const place = value => snapping ? Math.round(value / gridSize) * gridSize : Math.round(value);
  const moveBy = (origin, delta) => snapping ? place(origin + delta) - origin : Math.round(delta);
  const local = (e) => {
    const b = view.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const scene = (p) => ({ x: (p.x - panX) / zoom, y: (p.y - panY) / zoom });
  const viewCenter = () => ({ x: view.clientWidth / 2, y: view.clientHeight / 2 });
  const center = () => scene(viewCenter());
  const rect = (id) => {
    const el = cards.get(id);
    return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
  };
  function syncSelection(ids = selection, preferred = highlightedNode) {
    selection = new Set([...ids].filter((id) => cards.has(id)));
    for (const [id, el] of cards) el.classList.toggle("selected", selection.has(id));
    const isNode = id => cards.get(id)?.classList.contains("graph-card");
    const next = selection.has(preferred) && isNode(preferred)
      ? preferred : [...selection].findLast(isNode) ?? null;
    if (next !== highlightedNode) {
      highlightedNode = next;
      selectNode(next);
    }
  }
  function camera() {
    world.style.transform = "translate(" + panX + "px," + panY + "px) scale(" + zoom + ")";
    view.style.backgroundSize = gridSize * zoom + "px " + gridSize * zoom + "px";
    view.style.backgroundPosition = panX + "px " + panY + "px";
    redraw();
  }
  function fit(ids) {
    if (view.hidden) return;
    const box = bounds([...(ids?.size ? ids : cards.keys())].map(rect));
    if (!box) return;
    zoom = clamp(
      Math.min((view.clientWidth - 40) / (box.w || 1), (view.clientHeight - 40) / (box.h || 1)),
      0.12,
      1,
    );
    panX = (view.clientWidth - box.w * zoom) / 2 - box.x * zoom;
    panY = (view.clientHeight - box.h * zoom) / 2 - box.y * zoom;
    camera();
  }
  view.addEventListener(
    "wheel",
    (e) => {
      if (e.target.closest(".graph-popup")) return;
      e.preventDefault();
      if (gesture || !e.deltaY) return;
      const p = local(e),
        anchor = scene(p);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.clientHeight : 1);
      zoom = clamp(zoom * Math.exp(-clamp(delta, -400, 400) * 0.0016), 0.12, 2.5);
      panX = p.x - anchor.x * zoom;
      panY = p.y - anchor.y * zoom;
      camera();
    },
    { passive: false },
  );

  // Deepest enclosing frame becomes the parent on drop. During a group drag
  // descendants move exactly once, even if both a parent and a child are selected.
  function parentFor(box, excluded) {
    const doc = getDocument(),
      frames = doc.frames ?? [];
    const depth = (f) => {
      let d = 0;
      while (f.parent) {
        f = frames.find((p) => p.id === f.parent);
        d++;
      }
      return d;
    };
    return frames
      .filter((f) => !excluded.has(f.id) && contains(rect(f.id), box))
      .sort((a, b) => depth(b) - depth(a) || a.width * a.height - b.width * b.height)[0]?.id;
  }
  function begin(e, type, info) {
    gesture = { type, start: local(e), pointerId: e.pointerId, ...info };
    // Keep title-bar clicks targeted at the header so native double-click
    // recognition still works while pointer capture handles long drags.
    const capture = type === "move" ? e.target.closest(".node-head,.annotation-head") ?? view : view;
    capture.setPointerCapture(e.pointerId);
    gesture.capture = capture;
    view.classList.toggle("panning", type === "pan");
    e.preventDefault();
    focus();
  }
  view.addEventListener("pointerdown", (e) => {
    if (gesture || e.target.closest(".graph-popup")) return;
    const doc = getDocument(),
      el = e.target.closest("[data-layout-id]"),
      id = el?.dataset.layoutId;
    if (e.button === 1) {
      cancelWire();
      begin(e, "pan", { panX, panY });
      return;
    }
    if (e.button !== 0) return;
    if (e.target.closest(editable + ",button:not(.frame-grip)")) return;
    if (e.target.closest(".frame-grip")) {
      const item = doc.frames.find((f) => f.id === id);
      const children = itemsOf(doc).filter((c) => c.parent === id);
      const box = bounds(children.map((c) => rect(c.id)));
      syncSelection([id]);
      begin(e, "resize", {
        item,
        w: item.width,
        h: item.height,
        minW: Math.max(160, box ? box.x + box.w - item.x + 12 : 0),
        minH: Math.max(84, box ? box.y + box.h - item.y + 12 : 0),
      });
      return;
    }
    cancelWire();
    if (!id) {
      const base = e.shiftKey || e.ctrlKey ? new Set(selection) : new Set();
      syncSelection(base);
      begin(e, "marquee", { base, toggle: e.ctrlKey });
      return;
    }
    if (e.ctrlKey || e.shiftKey) {
      const ids = new Set(selection);
      if (ids.has(id)) ids.delete(id);
      else ids.add(id);
      syncSelection(ids, ids.has(id) ? id : highlightedNode);
      if (!ids.has(id)) {
        focus();
        e.preventDefault();
        return;
      }
    } else syncSelection(selection.has(id) ? selection : [id], id);
    const moved = withChildren(doc, selection);
    const starts = itemsOf(doc)
      .filter((n) => moved.has(n.id))
      .map((n) => ({ item: n, x: n.x, y: n.y }));
    const anchor = starts.find(({ item }) => item.id === id);
    begin(e, "move", { moved, starts, anchor, collapse: !e.ctrlKey && !e.shiftKey ? id : null });
  });
  view.addEventListener("auxclick", event => {
    if (event.button === 1) event.preventDefault();
  });
  function update(e) {
    const p = local(e);
    lastPointer = p;
    const g = gesture;
    if (!g || g.pointerId !== e.pointerId) return;
    const dx = p.x - g.start.x,
      dy = p.y - g.start.y;
    g.movedPointer ||= Math.abs(dx) + Math.abs(dy) > 3;
    if (!g.movedPointer) return;
    if (g.type === "move") view.classList.add("moving-items");
    if (g.type === "pan") {
      panX = g.panX + dx;
      panY = g.panY + dy;
      camera();
      return;
    }
    if (g.type === "marquee") {
      const box = {
        x: Math.min(g.start.x, p.x),
        y: Math.min(g.start.y, p.y),
        w: Math.abs(dx),
        h: Math.abs(dy),
      };
      Object.assign(marquee.style, {
        left: box.x + "px",
        top: box.y + "px",
        width: box.w + "px",
        height: box.h + "px",
      });
      marquee.hidden = false;
      const area = { ...scene(box), w: box.w / zoom, h: box.h / zoom },
        ids = new Set(g.base);
      for (const [id, el] of cards) {
        const hit = el.classList.contains("graph-frame")
          ? contains(area, rect(id))
          : overlaps(area, rect(id));
        if (hit) {
          if (g.toggle && ids.has(id)) ids.delete(id);
          else ids.add(id);
        }
      }
      syncSelection(ids);
      return;
    }
    if (g.type === "resize") {
      const el = cards.get(g.item.id);
      el.style.width = clamp(g.w + moveBy(g.item.x + g.w, dx / zoom), g.minW, 2_100_000) + "px";
      el.style.height = clamp(g.h + moveBy(g.item.y + g.h, dy / zoom), g.minH, 2_100_000) + "px";
    } else {
      // Snap the grabbed item once so moving a group preserves the children's offsets.
      const shift = (axis, delta) => {
        const starts = g.starts.map(item => item[axis]);
        const pixels = moveBy(g.anchor[axis], delta / zoom);
        return clamp(pixels, -1_000_000 - Math.min(...starts), 1_000_000 - Math.max(...starts));
      };
      const shiftX = shift("x", dx), shiftY = shift("y", dy);
      for (const { item, x, y } of g.starts) {
        const el = cards.get(item.id);
        el.style.left = x + shiftX + "px";
        el.style.top = y + shiftY + "px";
      }
    }
    redraw();
  }
  view.addEventListener("pointermove", update);
  function finish(e, cancel = false) {
    const g = gesture;
    if (!g || e.pointerId !== g.pointerId) return;
    if (!cancel) update(e);
    gesture = null;
    marquee.hidden = true;
    view.classList.remove("panning", "moving-items");
    if (g.capture.hasPointerCapture(e.pointerId)) g.capture.releasePointerCapture(e.pointerId);
    if (cancel) {
      if (g.type === "move")
        for (const s of g.starts) {
          const el = cards.get(s.item.id);
          el.style.left = s.x + "px";
          el.style.top = s.y + "px";
        }
      if (g.type === "resize") {
        const el = cards.get(g.item.id);
        el.style.width = g.w + "px";
        el.style.height = g.h + "px";
      }
      if (g.type === "marquee") syncSelection(g.base);
      redraw();
      return;
    }
    if (!g.movedPointer) {
      if (g.collapse) syncSelection([g.collapse]);
      return;
    }
    if (g.type === "resize")
      edit(() => {
        const box = rect(g.item.id);
        g.item.width = box.w;
        g.item.height = box.h;
        const doc = getDocument();
        g.item.parent = parentFor(box, withChildren(doc, [g.item.id]));
        // Enlarging a frame around a sibling groups it just like dropping it inside.
        for (const item of itemsOf(doc)) {
          if (item !== g.item && item.parent === g.item.parent && contains(box, rect(item.id))) {
            item.parent = g.item.id;
          }
        }
      });
    if (g.type === "move")
      edit(() => {
        for (const { item } of g.starts) {
          const box = rect(item.id);
          item.x = box.x;
          item.y = box.y;
          if (!g.moved.has(item.parent)) item.parent = parentFor(box, g.moved);
        }
      });
  }
  view.onpointerup = (e) => finish(e);
  view.onpointercancel = (e) => finish(e, true);
  view.onlostpointercapture = (e) => {
    if (e.target === gesture?.capture) finish(e, true);
  };
  view.onpointerleave = () => {
    if (!gesture) lastPointer = null;
  };

  function selectAfter(ids) {
    syncSelection(ids);
    focus();
  }
  view.addEventListener("focusin", (e) => {
    const id = e.target.closest("[data-layout-id]")?.dataset.layoutId;
    if (id) syncSelection(selection.has(id) ? selection : [id], id);
  });
  function addFrame(p = center()) {
    const doc = getDocument();
    if ((doc.frames?.length ?? 0) >= 250) {
      status("Graph frame limit reached.");
      return;
    }
    const box = bounds([...selection].map(rect));
    const x = place(box ? box.x - 20 : p.x - 150);
    const y = place(box ? box.y - 44 : p.y - 92);
    const f = {
      id: crypto.randomUUID(),
      title: "Frame",
      x, y,
      width: place(box ? box.x + box.w + 20 : x + 300) - x,
      height: place(box ? box.y + box.h + 20 : y + 184) - y,
    };
    const members = withChildren(doc, selection);
    f.parent = parentFor({ x: f.x, y: f.y, w: f.width, h: f.height }, members);
    edit(() => {
      (doc.frames ??= []).push(f);
      for (const item of itemsOf(doc))
        if (selection.has(item.id) && !members.has(item.parent)) item.parent = f.id;
    });
    selectAfter([f.id]);
    rename(f);
  }
  function addComment(p = center()) {
    const doc = getDocument();
    if ((doc.comments?.length ?? 0) >= 250) {
      status("Graph comment limit reached.");
      return;
    }
    const parent = selection.size === 1 ? (doc.frames ?? []).find((f) => selection.has(f.id)) : null;
    const c = {
      id: crypto.randomUUID(),
      x: place(parent ? parent.x + 16 : p.x - 110),
      y: place(parent ? parent.y + 42 : p.y - 48),
      text: "",
    };
    c.parent = parent?.id ?? parentFor({ x: c.x, y: c.y, w: 220, h: 96 }, new Set());
    edit(() => {
      (doc.comments ??= []).push(c);
    });
    selectAfter([c.id]);
    cards.get(c.id).querySelector("textarea").focus();
  }
  byId("graph-frame").onclick = () => addFrame();
  byId("graph-comment").onclick = () => addComment();
  function rename(f) {
    const title = cards.get(f.id).querySelector(".frame-title");
    title.readOnly = false;
    title.focus();
    title.select();
  }
  function annotation(item, isFrame) {
    const el = document.createElement("section");
    el.className = isFrame ? "graph-frame" : "graph-comment";
    Object.assign(el.style, { left: item.x + "px", top: item.y + "px" });
    const head = document.createElement("header");
    head.className = "annotation-head";
    el.append(head);
    if (isFrame) {
      el.style.width = item.width + "px";
      el.style.height = item.height + "px";
      const title = document.createElement("input");
      title.className = "frame-title";
      title.value = item.title;
      title.readOnly = true;
      title.maxLength = 160;
      title.setAttribute("aria-label", "Frame title");
      head.title = "Drag to move the frame and its contents. Double-click to rename.";
      head.ondblclick = () => rename(item);
      title.oninput = () =>
        fieldChange(item.id + ":title", () => {
          item.title = title.value;
        });
      title.onblur = () => {
        title.readOnly = true;
        endField();
      };
      title.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          focus();
        }
      };
      head.append(title);
      const grip = document.createElement("button");
      grip.className = "frame-grip";
      grip.textContent = "◢";
      grip.title = "Resize frame";
      grip.setAttribute("aria-label", "Resize frame");
      el.append(grip);
    } else {
      head.textContent = "Comment";
      const body = document.createElement("textarea");
      body.value = item.text;
      body.placeholder = "Write a comment…";
      body.maxLength = 8000;
      body.setAttribute("aria-label", "Graph comment");
      body.oninput = () =>
        fieldChange(item.id + ":text", () => {
          item.text = body.value;
        });
      body.onblur = endField;
      el.append(body);
    }
    return el;
  }
  function group() {
    return copyGroup(getDocument(), selection);
  }
  function duplicate() {
    try {
      paste(group(), true);
    } catch (err) {
      status(err.message);
    }
  }
  function canDelete() {
    return [...selection].some(id => !getDocument().nodes.some(node => node.id === id && node.type === "entry"));
  }
  function remove() {
    if (!canDelete()) return;
    edit(() => deleteGroup(getDocument(), selection));
    selectAfter([]);
  }
  function paste(group, duplicate = false) {
    const box = bounds(itemsOf(group).map((n) => ({ x: n.x, y: n.y, w: 0, h: 0 })));
    if (!box) return;
    const anchor = lastPointer ? scene(lastPointer) : center();
    const dx = moveBy(box.x, duplicate ? 32 : anchor.x - box.x),
      dy = moveBy(box.y, duplicate ? 32 : anchor.y - box.y);
    let ids;
    edit(() => {
      const doc = getDocument();
      const originals = itemsOf(group).filter((item) => !item.parent);
      ids = pasteGroup(doc, group, dx, dy);
      const all = new Map(itemsOf(doc).map((item) => [item.id, item]));
      const newIds = withChildren(doc, ids);
      // Keep independent copies in an enclosing frame when they still fit.
      for (const [index, id] of ids.entries()) {
        const item = all.get(id);
        const original = originals[index];
        const size = cards.has(original.id)
          ? rect(original.id)
          : { w: item.width ?? (item.type ? 205 : 220), h: item.height ?? 100 };
        item.parent = parentFor({ x: item.x, y: item.y, w: size.w, h: size.h }, newIds);
      }
    });
    selectAfter(ids);
  }
  function canvasTarget(e) {
    return !view.hidden && !document.querySelector("dialog[open]") &&
      !e.target.closest(editable + ",.graph-popup");
  }
  function openPicker(point) {
    cancelWire();
    popup.picker(point, nodeOptions(scene(point)));
  }
  function openMenu(point, target) {
    cancelWire();
    const doc = getDocument();
    const id = target?.closest("[data-layout-id]")?.dataset.layoutId;
    const node = doc.nodes.find(node => node.id === id);
    const frame = doc.frames?.find(frame => frame.id === id);
    if (id) syncSelection(selection.has(id) ? selection : [id], id);
    const position = scene(point);
    const actions = id ? [
      ...itemActions(node, target),
      { label: selection.size > 1 ? "Fit selection" : node ? "Fit node" : "Fit item", detail: "F", run: () => fit(selection) },
    ] : [
      { label: "Add node…", detail: "Space", run: () => openPicker(point) },
      { label: selection.size ? "Frame selection" : "Add frame", run: () => addFrame(position) },
      { label: "Add comment", run: () => addComment(position) },
      { label: selection.size ? "Fit selection" : "Fit graph", detail: "F", run: () => fit(selection) },
    ];
    if (frame && selection.size === 1) actions.push({ label: "Rename frame", detail: "F2", run: () => rename(frame) });
    if (id && canDelete()) actions.push(
      { label: "Duplicate", detail: "Ctrl+D", run: duplicate },
      { label: "Delete", detail: "Del", run: remove },
    );
    popup.menu(point, actions);
  }
  view.addEventListener("contextmenu", e => {
    e.preventDefault();
    if (!gesture && !e.target.closest(".graph-popup")) openMenu(local(e), e.target);
  });
  for (const event of ["copy", "cut"])
    view.addEventListener(event, (e) => {
      if (!canvasTarget(e)) return;
      const content = group();
      if (!itemsOf(content).length) return;
      e.clipboardData.setData("text/plain", format + JSON.stringify(content));
      e.preventDefault();
      if (event === "cut") {
        const ids = new Set(itemsOf(content).map((n) => n.id));
        edit(() => deleteGroup(getDocument(), ids));
        selectAfter([]);
      }
    });
  view.addEventListener("paste", (e) => {
    if (!canvasTarget(e)) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text.startsWith(format)) return;
    e.preventDefault();
    try {
      if (text.length > 1_000_000) throw Error("Graph selection exceeds 1 MB.");
      const group = JSON.parse(text.slice(format.length)),
        doc = newGraph();
      const entry = { ...doc.nodes[0], id: crypto.randomUUID() };
      if (group.nodes.some(boundary)) throw Error("Interface nodes belong to their original graph.");
      const validated = {
        ...doc,
        functions: getDocument().functions,
        nodes: [entry, ...group.nodes],
        wires: group.wires,
        frames: group.frames,
        comments: group.comments,
      };
      validateCanvas(validated, validated);
      validated.nodes.shift();
      paste(validated);
    } catch (err) {
      status(err.message);
    }
  });
  view.addEventListener("keydown", (e) => {
    if (!canvasTarget(e)) return;
    const key = e.key.toLowerCase(),
      ctrl = e.ctrlKey || e.metaKey;
    if (gesture && key !== "escape") return;
    if (ctrl && key === "a") syncSelection(cards.keys());
    else if (ctrl && key === "d") duplicate();
    else if (ctrl && ["z", "y"].includes(key)) byId(key === "y" || e.shiftKey ? "redo" : "undo").click();
    else if (key === "delete" || key === "backspace") remove();
    else if (key === "escape") {
      if (gesture) finish({ pointerId: gesture.pointerId }, true);
      cancelWire();
      syncSelection([]);
    } else if (key === " " && !ctrl && !e.altKey && !e.target.closest("button")) {
      if (!e.repeat) openPicker(lastPointer ?? viewCenter());
    } else if (key === "contextmenu" || (key === "f10" && e.shiftKey)) {
      const card = e.target.closest("[data-layout-id]") ?? cards.get(selection.values().next().value);
      openMenu(lastPointer ?? viewCenter(), card);
    } else if (key === "f" && !ctrl) fit(selection);
    else if (key === "f2" && selection.size === 1) {
      const f = getDocument().frames?.find((f) => selection.has(f.id));
      if (f) rename(f);
    } else return;
    e.preventDefault();
  });
  return {
    annotation,
    cameraState: () => ({ zoom, panX, panY }),
    setCamera(state) {
      ({ zoom, panX, panY } = state);
      camera();
    },
    closePopup: popup.close,
    focus,
    fit,
    scene,
    center,
    place,
    selectAfter,
    parentFor,
    get zoom() {
      return zoom;
    },
    rendered() {
      popup.close();
      const doc = getDocument();
      if (activeDoc !== doc) {
        selection.clear();
        activeDoc = doc;
      }
      syncSelection();
      camera();
    },
  };
}
