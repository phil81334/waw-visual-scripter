const byId = id => document.getElementById(id);
const tabId = ({session, graphId}) => "canvas-" + session.id + (graphId ? "-" + graphId : "");

export function documentCanvases(session) {
  return [
    {session, graphId: null, name: session.doc.title.trim() || "Untitled", dirty: session.dirty},
    ...(session.doc.functions ?? []).filter(graph => session.openGraphs.has(graph.id)).map(graph => ({
      session, graphId: graph.id, name: graph.name, dirty: session.dirtyGraphs.has(graph.id),
    })),
  ];
}

export function renderDocumentTabs(sessions, activeSession, activeGraph, {activate, close}) {
  const names = new Set();
  const lists = sessions.map(session => {
    const canvases = documentCanvases(session);
    const root = canvases[0];
    const title = root.name;
    for (let suffix = 2; names.has(root.name); suffix++) root.name = title + " (" + suffix + ")";
    names.add(root.name);
    return canvases;
  });
  const open = lists.flat();
  const active = canvas => canvas.session === activeSession && canvas.graphId === activeGraph;
  const tabs = byId("graph-tabs");

  function canvasButton(canvas) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = canvas.name;
    const file = canvas.session.filePath || canvas.session.doc.filename + ".gsc";
    button.title = canvas.graphId ? canvas.name + " in " + file : file;
    if (canvas.dirty) {
      button.classList.add("unsaved-document");
      button.setAttribute("aria-description", "Unsaved changes");
    }
    return button;
  }

  function dismissButton(label, action, symbol = "×") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "close-graph-tab";
    button.textContent = symbol;
    button.setAttribute("aria-label", label);
    button.title = label;
    button.onclick = action;
    return button;
  }

  const rows = lists.map(([root, ...children]) => {
    const group = document.createElement("div");
    group.className = "graph-list-document";
    for (const canvas of [root, ...children]) {
      const row = document.createElement("div");
      row.className = canvas.graphId ? "graph-list-row child" : "graph-list-row";
      const button = canvasButton(canvas);
      if (active(canvas)) button.setAttribute("aria-current", "true");
      button.onclick = () => activate(canvas.session, canvas.graphId);
      row.append(button);
      row.append(dismissButton("Close " + canvas.name, () => close(canvas)));
      group.append(row);
    }
    return group;
  });
  byId("open-graphs").replaceChildren(...rows);

  const entries = open.map((canvas, index) => {
    const item = document.createElement("div");
    item.className = canvas.graphId ? "canvas-tab subgraph-tab" : "canvas-tab";
    const button = canvasButton(canvas);
    button.id = tabId(canvas);
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", canvas.session.doc.kind === "graph" ? "graph-view" : "outline");
    button.setAttribute("aria-selected", String(active(canvas)));
    button.tabIndex = active(canvas) ? 0 : -1;
    button.onclick = () => activate(canvas.session, canvas.graphId, true);
    button.onkeydown = event => {
      const target = {
        Home: 0, End: open.length - 1,
        ArrowLeft: (index + open.length - 1) % open.length,
        ArrowRight: (index + 1) % open.length,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      const next = open[target];
      activate(next.session, next.graphId, true);
    };
    item.classList.toggle("active", active(canvas));
    item.append(button, dismissButton("Close " + canvas.name + " tab", () => close(canvas)));
    return item;
  });
  tabs.replaceChildren(...entries);
  tabs.hidden = !entries.length;
  const activeTab = tabs.querySelector('[aria-selected="true"]');
  if (activeTab) {
    byId(activeTab.getAttribute("aria-controls")).setAttribute("aria-labelledby", activeTab.id);
    activeTab.parentElement.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  return activeTab;
}
