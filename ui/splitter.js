// Layout preferences belong to the editor, independently of the open document.
export function enablePaneResizing(view, handle) {
  enableDivider(view, handle, {
    key: "waw-visual-scripter.behaviours-width", property: "--outline-width", defaultShare: 0.60,
    bounds() {
      const size = Math.max(1, view.clientWidth - handle.offsetWidth);
      return { size, min: Math.min(260, size * 0.42), max: size - Math.min(230, size * 0.40) };
    },
    position: event => event.clientX - view.getBoundingClientRect().left,
    smaller: "ArrowLeft", larger: "ArrowRight", activeClass: "resizing",
  });
}

export function enableSetupResizing(view, handle) {
  const header = view.querySelector(".pane-head");
  const layout = enableDivider(view, handle, {
    key: "waw-visual-scripter.setup-height", property: "--setup-height", defaultShare: 0.30,
    bounds() {
      const size = Math.max(1, view.clientHeight - header.offsetHeight - handle.offsetHeight);
      return { size, min: Math.min(140, size * 0.40), max: size - Math.min(120, size * 0.30) };
    },
    position: event => view.getBoundingClientRect().bottom - event.clientY,
    smaller: "ArrowDown", larger: "ArrowUp", activeClass: "resizing-setup",
  });
  view.querySelector("details").addEventListener("toggle", layout);
}

function enableDivider(view, handle, { key, property, defaultShare, bounds, position, smaller, larger, activeClass }) {
  let share = defaultShare;
  let dragOffset = 0;
  try {
    const saved = Number(localStorage.getItem(key));
    if (saved > 0 && saved < 1) share = saved;
  } catch { /* The divider also works without persistent storage. */ }

  function layout() {
    const { size, min, max } = bounds();
    const actual = Math.max(min, Math.min(max, size * share));
    view.style.setProperty(property, actual + "px");
    const percent = value => String(Math.round(100 * value / size));
    handle.setAttribute("aria-valuemin", percent(min));
    handle.setAttribute("aria-valuemax", percent(max));
    handle.setAttribute("aria-valuenow", percent(actual));
    handle.setAttribute("aria-valuetext", percent(actual) + "%");
  }

  function setSize(value) {
    const { size, min, max } = bounds();
    share = Math.max(min, Math.min(max, value)) / size;
    layout();
  }

  function save() {
    try { localStorage.setItem(key, String(share)); } catch { /* Session only. */ }
  }

  handle.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    dragOffset = position(event) - parseFloat(view.style.getPropertyValue(property));
    handle.setPointerCapture(event.pointerId);
    handle.focus({ preventScroll: true });
    view.classList.add(activeClass);
    event.preventDefault();
  });
  handle.addEventListener("pointermove", event => {
    if (handle.hasPointerCapture(event.pointerId)) {
      setSize(position(event) - dragOffset);
    }
  });
  handle.addEventListener("lostpointercapture", () => {
    view.classList.remove(activeClass);
    save();
  });
  handle.addEventListener("keydown", event => {
    const { min, max } = bounds();
    const current = parseFloat(view.style.getPropertyValue(property));
    const targets = { [smaller]: current - 24, [larger]: current + 24, Home: min, End: max };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    setSize(targets[event.key]);
    save();
  });
  handle.addEventListener("dblclick", () => {
    share = defaultShare;
    layout();
    save();
  });
  new ResizeObserver(layout).observe(view);
  layout();
  return layout;
}
