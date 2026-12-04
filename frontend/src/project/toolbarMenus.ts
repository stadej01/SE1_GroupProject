// Dropdown panels in the graph toolbar: only one stays open at a time.

const MENU_MARGIN = 8;

const compactIcons: Record<string, string> = {
  "new-graph-node": "M12 5v14M5 12h14",
  "starting-node-summary": "M5 21V3l14 6-14 6",
  "end-node-summary": "M4 21V4m0 1c5-4 11 4 16 0v10c-5 4-11-4-16 0",
  "connections-summary": "M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm0 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM6 8v8m0 0c0-5 12-1 12-8m2-2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  "check-continuity-button": "m3 6 2 2 4-5m2 4h10M3 16l2 2 4-5m2 4h10",
  "view-summary": "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
};

// Positions are relative to the graph column.
export function panelShift(left: number, width: number, columnWidth: number, margin = MENU_MARGIN): number {
  const overflow = left + width - (columnWidth - margin);
  return overflow > 0 ? Math.min(overflow, Math.max(0, left - margin)) : 0;
}

export function mountToolbarMenus(toolbar: HTMLElement) {
  const menus = [...toolbar.querySelectorAll<HTMLDetailsElement>("details.toolbar-menu")];

  for (const [id, path] of Object.entries(compactIcons)) {
    const control = toolbar.querySelector<HTMLElement>(`#${id}`)!;
    const caption = document.createElement("span");
    caption.id = `${id}-caption`;
    caption.className = "toolbar-caption";
    caption.textContent = control.textContent;
    control.setAttribute("aria-labelledby", caption.id);
    if (!control.title) control.title = caption.textContent ?? "";
    control.replaceChildren(caption);
    control.insertAdjacentHTML("afterbegin", `<svg class="toolbar-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`);
  }

  const column = toolbar.closest<HTMLElement>(".graph-panel")!;
  const lastButton = toolbar.querySelector<HTMLButtonElement>("#delete-graph-selection")!;
  function fitLabels() {
    const row = toolbar.getBoundingClientRect();
    for (const mode of ["full", "short", "icons"] as const) {
      if (mode === "full" && row.width <= 865) continue;
      if (mode === "short" && row.width <= 544) continue;
      toolbar.dataset.labels = mode;
      if (mode === "icons" || lastButton.getBoundingClientRect().right <= row.right) break;
    }
  }

  function positionMenu(menu: HTMLDetailsElement) {
    const panel = menu.querySelector<HTMLElement>(".toolbar-panel")!;
    panel.style.removeProperty("left");
    const box = panel.getBoundingClientRect();
    const bounds = column.getBoundingClientRect();
    panel.style.left = `${-panelShift(box.left - bounds.left, box.width, bounds.width)}px`;
  }

  // The toggle event fires a task later; until then a panel near the right
  // edge sits off screen, and focusing a field inside it scrolls the page.
  const opened = new MutationObserver(records => {
    for (const { target } of records) {
      const menu = target as HTMLDetailsElement;
      if (!menu.open) continue;
      for (const other of menus) if (other !== menu) other.open = false;
      positionMenu(menu);
    }
  });
  for (const menu of menus) opened.observe(menu, { attributes: true, attributeFilter: ["open"] });
  // Capture runs first because the graph canvas can stop pointer events.
  document.addEventListener("pointerdown", event => {
    for (const menu of menus) if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const menu = menus.find(item => item.open);
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")!.focus();
  });
  function layoutToolbar() {
    fitLabels();
    const menu = menus.find(item => item.open);
    if (menu) positionMenu(menu);
  }
  new ResizeObserver(layoutToolbar).observe(toolbar);
  return layoutToolbar;
}
