const byId = id => document.getElementById(id);
const tabId = ({session}) => "canvas-" + session.id;

export const documentTitle = session => session.doc.title.trim() || "Untitled";

export function renderDocumentTabs(sessions, activeSession, {activate, close, dragGraph}) {
  const names = new Set();
  const open = sessions.map(session => {
    const title = documentTitle(session);
    let name = title;
    for (let suffix = 2; names.has(name); suffix++) name = title + " (" + suffix + ")";
    names.add(name);
    return { session, name, dirty: session.dirty };
  });
  const active = canvas => canvas.session === activeSession;
  const tabs = byId("graph-tabs");

  function canvasButton(canvas) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = canvas.name;
    const file = canvas.session.filePath || canvas.session.doc.filename + ".gsc";
    button.title = file;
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

  const rows = open.map(canvas => {
    const row = document.createElement("div");
    row.className = "graph-list-row";
    const button = canvasButton(canvas);
    if (active(canvas)) button.setAttribute("aria-current", "true");
    if (!active(canvas) && activeSession && canvas.session.doc.kind === "graph") {
      button.title += " · Drag onto the current canvas to call this graph";
      dragGraph(button, canvas.session);
    }
    button.onclick = () => activate(canvas.session);
    row.append(button);
    return row;
  });
  byId("open-graphs").replaceChildren(...rows);

  const entries = open.map((canvas, index) => {
    const item = document.createElement("div");
    item.className = "canvas-tab";
    const button = canvasButton(canvas);
    button.id = tabId(canvas);
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", canvas.session.doc.kind === "graph" ? "graph-view" : "outline");
    button.setAttribute("aria-selected", String(active(canvas)));
    button.tabIndex = active(canvas) ? 0 : -1;
    button.onclick = () => activate(canvas.session, true);
    button.onkeydown = event => {
      const target = {
        Home: 0, End: open.length - 1,
        ArrowLeft: (index + open.length - 1) % open.length,
        ArrowRight: (index + 1) % open.length,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      const next = open[target];
      activate(next.session, true);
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
