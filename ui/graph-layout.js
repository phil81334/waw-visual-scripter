import { boundary } from "./graph-functions.js";

// Layout objects share graph coordinates. A parent ID records frame membership
// independently of overlap, so a grouped move works after saving and reopening.
export const itemsOf = (doc) => [...(doc.frames ?? []), ...(doc.comments ?? []), ...doc.nodes];
export const validCoordinate = (n) => Number.isFinite(n) && Math.abs(n) <= 1_000_000;

export function validateLayout(doc) {
  doc.frames ??= [];
  doc.comments ??= [];
  if (![doc.frames, doc.comments].every((list) => Array.isArray(list) && list.length <= 250))
    throw Error("Invalid graph annotations.");
  const items = itemsOf(doc),
    ids = new Set();
  for (const item of items) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !item.id ||
      ids.has(item.id) ||
      !validCoordinate(item.x) ||
      !validCoordinate(item.y)
    )
      throw Error("Invalid graph layout item.");
    ids.add(item.id);
  }
  for (const f of doc.frames) {
    if (
      typeof f.title !== "string" ||
      ![f.width, f.height].every((n) => Number.isFinite(n) && n > 0 && n <= 2_100_000)
    )
      throw Error("Invalid graph frame.");
  }
  for (const c of doc.comments) if (typeof c.text !== "string") throw Error("Invalid graph comment.");
  const frames = new Map(doc.frames.map((f) => [f.id, f]));
  for (const item of items) {
    const seen = new Set([item.id]);
    let parent = item.parent;
    while (parent != null) {
      if (!frames.has(parent) || seen.has(parent)) throw Error("Invalid graph frame parent.");
      seen.add(parent);
      parent = frames.get(parent).parent;
    }
  }
}

export function withChildren(doc, selected) {
  const result = new Set(selected),
    children = new Map();
  for (const item of itemsOf(doc)) {
    if (!children.has(item.parent)) children.set(item.parent, []);
    children.get(item.parent).push(item.id);
  }
  for (const id of result) for (const child of children.get(id) ?? []) result.add(child);
  return result;
}

export function copyGroup(doc, selected) {
  const ids = withChildren(doc, selected);
  for (const n of doc.nodes) if (boundary(n)) ids.delete(n.id);
  const take = (list) =>
    (list ?? [])
      .filter((item) => ids.has(item.id))
      .map((item) => {
        const copy = structuredClone(item);
        if (!ids.has(item.parent)) delete copy.parent;
        return copy;
      });
  return {
    nodes: take(doc.nodes),
    frames: take(doc.frames),
    comments: take(doc.comments),
    wires: doc.wires.filter((w) => ids.has(w.from) && ids.has(w.to)).map((w) => ({ ...w })),
  };
}

// Deleting a frame ungroups its surviving contents. Deleting a node removes
// incident wires, including wires to nodes outside the current selection.
export function deleteGroup(doc, selected) {
  const removed = new Set(selected);
  for (const n of doc.nodes) if (n.type === "entry") removed.delete(n.id);
  const parents = new Map((doc.frames ?? []).map((f) => [f.id, f.parent]));
  for (const item of itemsOf(doc)) {
    while (removed.has(item.parent)) {
      const parent = parents.get(item.parent);
      if (parent) item.parent = parent;
      else delete item.parent;
    }
  }
  doc.nodes = doc.nodes.filter((n) => !removed.has(n.id));
  doc.frames = (doc.frames ?? []).filter((f) => !removed.has(f.id));
  doc.comments = (doc.comments ?? []).filter((c) => !removed.has(c.id));
  doc.wires = doc.wires.filter((w) => !removed.has(w.from) && !removed.has(w.to));
}

export function pasteGroup(doc, group, dx, dy, parent) {
  const copy = structuredClone(group);
  if (
    doc.nodes.length + copy.nodes.length > 250 ||
    (doc.frames?.length ?? 0) + copy.frames.length > 250 ||
    (doc.comments?.length ?? 0) + copy.comments.length > 250 ||
    doc.wires.length + copy.wires.length > 1500
  )
    throw Error("This selection exceeds the graph size limit.");
  const items = itemsOf(copy),
    ids = new Map(items.map((n) => [n.id, crypto.randomUUID()]));
  const roots = [];
  for (const item of items) {
    item.id = ids.get(item.id);
    item.x = Math.round(item.x + dx);
    item.y = Math.round(item.y + dy);
    if (!validCoordinate(item.x) || !validCoordinate(item.y))
      throw Error("Outside the graph coordinate range.");
    if (item.parent) item.parent = ids.get(item.parent);
    else {
      roots.push(item.id);
      if (parent) item.parent = parent;
    }
  }
  // Internal bindings use node IDs. Give pasted outputs fresh GSC names too.
  const names = new Set(doc.nodes.map((n) => (n.values.as || n.values.item || "").toLowerCase()));
  for (const n of copy.nodes) {
    const key = n.type === "each" ? "item" : "as",
      base = n.values[key];
    if (!base) continue;
    let name = base,
      i = 2;
    while (names.has(name.toLowerCase())) {
      const suffix = "_" + i++;
      name = base.slice(0, 64 - suffix.length) + suffix;
    }
    n.values[key] = name;
    names.add(name.toLowerCase());
  }
  for (const w of copy.wires) {
    w.from = ids.get(w.from);
    w.to = ids.get(w.to);
  }
  (doc.frames ??= []).push(...copy.frames);
  (doc.comments ??= []).push(...copy.comments);
  doc.nodes.push(...copy.nodes);
  doc.wires.push(...copy.wires);
  return roots;
}
