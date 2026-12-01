// The popup lives in screen space so it stays readable at every canvas zoom.
export function graphPopup(view, focusCanvas) {
  const popup = document.createElement("div");
  popup.className = "graph-popup";
  popup.tabIndex = -1;
  popup.hidden = true;
  view.append(popup);

  function close(restoreFocus = false) {
    if (popup.hidden) return;
    popup.hidden = true;
    popup.replaceChildren();
    if (restoreFocus) focusCanvas();
  }

  function position(point) {
    const edge = 6;
    popup.style.left = Math.max(edge, Math.min(point.x, view.clientWidth - popup.offsetWidth - edge)) + "px";
    popup.style.top = Math.max(edge, Math.min(point.y, view.clientHeight - popup.offsetHeight - edge)) + "px";
  }

  function actionButton(action, role) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", role);
    button.tabIndex = -1;
    button.textContent = action.label;
    if (action.detail) {
      const detail = document.createElement("span");
      detail.textContent = action.detail;
      button.append(detail);
    }
    button.onclick = () => {
      close(true);
      action.run();
    };
    return button;
  }

  function menu(point, actions) {
    popup.className = "graph-popup graph-context";
    popup.setAttribute("role", "menu");
    popup.setAttribute("aria-label", "Graph actions");
    const buttons = actions.map(action => actionButton(action, "menuitem"));
    popup.replaceChildren(...buttons);
    popup.hidden = false;
    position(point);
    buttons[0].focus({ preventScroll: true });
  }

  function picker(point, entries) {
    popup.className = "graph-popup graph-picker";
    popup.setAttribute("role", "group");
    popup.setAttribute("aria-label", "Add node");
    const input = document.createElement("input");
    input.type = "search";
    input.placeholder = "Search nodes…";
    input.spellcheck = false;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-label", "Search nodes to add");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "graph-node-results");
    const results = document.createElement("div");
    results.id = "graph-node-results";
    results.className = "graph-node-results";
    // WebView2 focuses the nearest focusable element when the native scrollbar is grabbed.
    results.tabIndex = -1;
    results.setAttribute("role", "listbox");
    results.setAttribute("aria-label", "Available nodes");
    results.addEventListener("pointerup", () => {
      if (document.activeElement === results) input.focus({ preventScroll: true });
    });
    let buttons = [];
    let active = 0;

    function select(index) {
      if (!buttons.length) return;
      buttons[active]?.setAttribute("aria-selected", "false");
      active = (index + buttons.length) % buttons.length;
      const button = buttons[active];
      button.setAttribute("aria-selected", "true");
      input.setAttribute("aria-activedescendant", button.id);
      button.scrollIntoView({ block: "nearest" });
    }

    function filter() {
      const query = input.value.toLowerCase().trim();
      const terms = query.split(/\s+/).filter(Boolean);
      const matches = entries.filter(entry => terms.every(term => entry.search.includes(term)));
      // Keep exact and prefix matches above matches in categories and descriptions.
      const rank = entry => entry.label.toLowerCase() === query ? 0 : entry.label.toLowerCase().startsWith(query) ? 1 : 2;
      matches.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
      buttons = matches.map((entry, index) => {
        const button = actionButton(entry, "option");
        button.id = "graph-node-option-" + index;
        button.setAttribute("aria-selected", "false");
        button.onpointerdown = event => event.preventDefault();
        return button;
      });
      results.replaceChildren(...buttons);
      active = 0;
      input.removeAttribute("aria-activedescendant");
      results.scrollTop = 0;
      if (!buttons.length) {
        const empty = document.createElement("p");
        empty.textContent = "No matching nodes.";
        empty.setAttribute("role", "status");
        results.append(empty);
      }
      position(point);
      if (buttons.length) select(0);
    }
    input.oninput = filter;
    input.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === "ArrowDown") select(active + 1);
      else if (event.key === "ArrowUp") select(active - 1);
      else if (event.key === "Enter") buttons[active]?.click();
      else return;
      event.preventDefault();
    };
    popup.replaceChildren(input, results);
    popup.hidden = false;
    filter();
    input.focus({ preventScroll: true });
  }

  popup.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (popup.classList.contains("graph-context")) {
      const buttons = [...popup.querySelectorAll("button")];
      const index = buttons.indexOf(event.target);
      const targets = {
        ArrowDown: (index + 1) % buttons.length,
        ArrowUp: (index + buttons.length - 1) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
      };
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      buttons[targets[event.key]].focus();
    }
  });
  popup.addEventListener("focusout", event => {
    if (event.relatedTarget && !popup.contains(event.relatedTarget)) close();
  });
  document.addEventListener("pointerdown", event => {
    if (!popup.contains(event.target)) close(popup.contains(document.activeElement));
  }, { capture: true });
  window.addEventListener("blur", () => close());
  return { close, menu, picker };
}
