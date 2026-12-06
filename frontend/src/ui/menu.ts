// A button that opens a small menu: arrow keys move, Esc and outside clicks close it.

const ITEMS = '[role^="menuitem"]:not([disabled])';

export function mountMenu(button: HTMLElement, menu: HTMLElement): { close(): void } {
  const items = () => [...menu.querySelectorAll<HTMLElement>(ITEMS)];
  function open(focusFirst: boolean) {
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    if (focusFirst) items()[0]?.focus();
  }
  function close(returnFocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (returnFocus) button.focus();
  }
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  menu.hidden = true;
  button.addEventListener("click", () => (menu.hidden ? open(false) : close()));
  button.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open(true);
    }
  });
  // Choosing an item closes the menu; the item's own action decides where focus goes.
  menu.addEventListener("click", event => {
    if ((event.target as Element).closest('[role^="menuitem"]')) close();
  });
  menu.addEventListener("keydown", event => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (event.key === "ArrowDown") { event.preventDefault(); list[(index + 1) % list.length]?.focus(); }
    else if (event.key === "ArrowUp") { event.preventDefault(); list[(index - 1 + list.length) % list.length]?.focus(); }
    else if (event.key === "Tab") close();
  });
  document.addEventListener("pointerdown", event => {
    if (!menu.contains(event.target as Node) && !button.contains(event.target as Node)) close();
  }, true);
  return { close: () => close() };
}
