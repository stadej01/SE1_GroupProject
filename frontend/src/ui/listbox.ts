// The app's own dropdowns. The browser draws a native <select> or <datalist> popup itself:
// on macOS it covers its own field and ignores the app's look. These keep the native element
// in the page (hidden) for forms and existing code, and draw the list as an app menu instead.

export interface Choice { value: string; label: string; disabled?: boolean; selected?: boolean }

/** The index a key moves to among enabled choices, or `current` when the key does not move. */
export function moveActive(choices: Choice[], current: number, key: string): number {
  const enabled = choices.flatMap((choice, index) => (choice.disabled ? [] : [index]));
  if (!enabled.length) return -1;
  if (key === "Home") return enabled[0];
  if (key === "End") return enabled[enabled.length - 1];
  if (key !== "ArrowDown" && key !== "ArrowUp") return current;
  if (current < 0) return key === "ArrowDown" ? enabled[0] : enabled[enabled.length - 1];
  const step = key === "ArrowDown" ? 1 : -1;
  for (let index = current + step; index >= 0 && index < choices.length; index += step) {
    if (!choices[index].disabled) return index;
  }
  return current;
}

/** The next enabled choice after `from` whose label starts with the typed text, or -1. */
export function typeahead(choices: Choice[], text: string, from: number): number {
  const wanted = text.toLocaleLowerCase();
  if (!wanted) return -1;
  for (let step = 1; step <= choices.length; step++) {
    const index = (from + step + choices.length) % choices.length;
    const choice = choices[index];
    if (!choice.disabled && choice.label.toLocaleLowerCase().startsWith(wanted)) return index;
  }
  return -1;
}

/** Choices whose label contains every typed word, ignoring case. */
export function filterChoices(choices: Choice[], query: string): Choice[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return choices.filter(choice => words.every(word => choice.label.toLocaleLowerCase().includes(word)));
}

let uid = 0;
const canPopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;
const GAP = 4;
const EDGE = 8;

/** A list of choices drawn above everything else, under (or over) the field it belongs to. */
class ListPopup {
  readonly list = document.createElement("ul");
  choices: Choice[] = [];
  active = -1;
  private readonly follow = () => this.place();

  constructor(
    private readonly anchor: HTMLElement,
    private readonly onPick: (choice: Choice) => void,
    private readonly emptyText: string,
  ) {
    this.list.id = `listbox-${++uid}`;
    this.list.className = "menu listbox";
    this.list.setAttribute("role", "listbox");
    this.list.hidden = true;
    // The top layer keeps the list above dialogs and outside panels that scroll.
    if (canPopover) this.list.setAttribute("popover", "manual");
    // Focus stays in the field while the pointer chooses.
    this.list.addEventListener("pointerdown", event => event.preventDefault());
    this.list.addEventListener("click", event => {
      const item = (event.target as Element).closest<HTMLElement>("[role=option]");
      if (item && item.getAttribute("aria-disabled") !== "true") this.onPick(this.choices[Number(item.dataset.index)]);
    });
    this.list.addEventListener("pointermove", event => {
      const item = (event.target as Element).closest<HTMLElement>("[role=option]");
      if (item && item.getAttribute("aria-disabled") !== "true") this.setActive(Number(item.dataset.index), false);
    });
  }

  get isOpen(): boolean { return !this.list.hidden; }

  open(choices: Choice[], active: number): void {
    this.choices = choices;
    this.render();
    this.list.hidden = false;
    if (canPopover && !this.list.matches(":popover-open")) this.list.showPopover();
    this.anchor.setAttribute("aria-expanded", "true");
    this.place();
    this.setActive(active, true);
    window.addEventListener("resize", this.follow);
    document.addEventListener("scroll", this.follow, true);
  }

  close(): void {
    if (!this.isOpen) return;
    if (canPopover && this.list.matches(":popover-open")) this.list.hidePopover();
    this.list.hidden = true;
    this.anchor.setAttribute("aria-expanded", "false");
    this.anchor.removeAttribute("aria-activedescendant");
    this.active = -1;
    window.removeEventListener("resize", this.follow);
    document.removeEventListener("scroll", this.follow, true);
  }

  move(key: string): void {
    this.setActive(moveActive(this.choices, this.active, key), true);
  }

  setActive(index: number, scroll: boolean): void {
    this.active = index;
    const items = this.list.querySelectorAll<HTMLElement>("[role=option]");
    items.forEach((item, position) => item.classList.toggle("is-active", position === index));
    const item = items[index];
    if (item) {
      this.anchor.setAttribute("aria-activedescendant", item.id);
      if (scroll) item.scrollIntoView({ block: "nearest" });
    } else {
      this.anchor.removeAttribute("aria-activedescendant");
    }
  }

  private render(): void {
    const items = this.choices.map((choice, index) => {
      const item = document.createElement("li");
      item.id = `${this.list.id}-${index}`;
      item.className = "listbox-option";
      item.dataset.index = String(index);
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", choice.selected ? "true" : "false");
      if (choice.disabled) item.setAttribute("aria-disabled", "true");
      item.title = choice.label;
      const text = document.createElement("span");
      text.textContent = choice.label;
      item.append(text);
      return item;
    });
    if (!items.length) {
      const empty = document.createElement("li");
      empty.className = "listbox-empty";
      empty.textContent = this.emptyText;
      items.push(empty);
    }
    this.list.replaceChildren(...items);
  }

  // Under the field when it fits, otherwise over it; never past the window's edges.
  private place(): void {
    if (!this.isOpen) return;
    const box = this.anchor.getBoundingClientRect();
    const style = this.list.style;
    style.minWidth = `${box.width}px`;
    style.maxHeight = "";
    const below = window.innerHeight - box.bottom - GAP - EDGE;
    const above = box.top - GAP - EDGE;
    const height = this.list.offsetHeight;
    const up = height > below && above > below;
    const room = Math.max(96, up ? above : below);
    if (height > room) style.maxHeight = `${room}px`;
    const shown = Math.min(height, room);
    const width = this.list.offsetWidth;
    style.top = `${up ? box.top - GAP - shown : box.bottom + GAP}px`;
    style.left = `${Math.max(EDGE, Math.min(box.left, window.innerWidth - EDGE - width))}px`;
  }
}

/** The text a person sees as the control's label, without the text of the control itself. */
function visibleLabel(control: HTMLSelectElement | HTMLInputElement): string {
  const label = control.labels?.[0];
  if (label) {
    const words = [...label.childNodes]
      .filter(node => !node.contains(control))
      .map(node => node.textContent ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (words) return words;
  }
  return control.getAttribute("aria-label") ?? "";
}

// A click on a wrapping label's text focuses the control, as with a native one, without opening it.
function focusFromLabel(label: HTMLLabelElement | null | undefined, control: HTMLElement) {
  label?.addEventListener("click", event => {
    if (control.contains(event.target as Node)) return;
    event.preventDefault();
    control.focus();
  });
}

const CHEVRON = '<svg class="select-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 L6 8 L9.5 4.5" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';

/**
 * Replace a native <select>'s popup with the app's own list. The <select> stays (hidden) as
 * the source of truth: forms submit it, and code that reads or sets `.value`, rebuilds its
 * options, or listens for "change" keeps working.
 */
export function enhanceSelect(select: HTMLSelectElement): HTMLButtonElement {
  const existing = select.parentElement?.querySelector<HTMLButtonElement>(":scope > .select-button");
  if (select.dataset.enhanced === "true" && existing) return existing;
  select.dataset.enhanced = "true";
  // Own ids, so they cannot match one a form already uses (Django names fields id_<name>).
  const id = `app-select-${++uid}`;
  const label = select.labels?.[0];

  const wrapper = document.createElement("span");
  wrapper.className = "select";
  const name = document.createElement("span");
  name.id = `${id}-name`;
  name.className = "visually-hidden";
  name.textContent = visibleLabel(select);
  const button = document.createElement("button");
  button.type = "button";
  button.id = `${id}-button`;
  button.className = `${select.className} select-button`.trim();
  button.setAttribute("role", "combobox");
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-labelledby", name.id);
  for (const attribute of ["aria-describedby", "aria-invalid"]) {
    const value = select.getAttribute(attribute);
    if (value) button.setAttribute(attribute, value);
  }
  const current = document.createElement("span");
  current.className = "select-value";
  button.append(current);
  button.insertAdjacentHTML("beforeend", CHEVRON);

  select.before(wrapper);
  wrapper.append(name, button, select);
  select.classList.add("select-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  if (label?.htmlFor === select.id) label.htmlFor = button.id;
  focusFromLabel(label, button);

  const popup = new ListPopup(button, choice => { pick(choice.value); button.focus(); }, select.dataset.empty || "Nothing to choose yet");
  popup.list.setAttribute("aria-labelledby", name.id);
  button.setAttribute("aria-controls", popup.list.id);
  // Outside any label, so a click on a choice is not passed on to the label's control.
  (label?.contains(wrapper) ? label.after(popup.list) : wrapper.append(popup.list));

  const choices = (): Choice[] => [...select.options].map(option => ({
    value: option.value, label: option.label || option.text, disabled: option.disabled, selected: option.selected,
  }));
  const selectedIndex = () => select.selectedIndex;
  function render() {
    const option = select.selectedOptions[0];
    current.textContent = option ? option.label || option.text : select.dataset.empty || "";
    current.title = current.textContent;
    const usable = choices().some(choice => !choice.disabled);
    button.disabled = select.disabled || !usable;
    button.classList.toggle("is-placeholder", !option);
    if (popup.isOpen) popup.open(choices(), popup.active);
  }
  function pick(value: string) {
    popup.close();
    if (select.value === value) return;
    nativeValue.set!.call(select, value);
    render();
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function open() {
    if (button.disabled) return;
    popup.open(choices(), selectedIndex());
  }

  // Code that sets the value or rebuilds the options shows on the button at once.
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!;
  const nativeIndex = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex")!;
  Object.defineProperty(select, "value", {
    configurable: true,
    get: () => nativeValue.get!.call(select),
    set: (value: string) => { nativeValue.set!.call(select, value); render(); },
  });
  Object.defineProperty(select, "selectedIndex", {
    configurable: true,
    get: () => nativeIndex.get!.call(select),
    set: (value: number) => { nativeIndex.set!.call(select, value); render(); },
  });
  new MutationObserver(render).observe(select, { childList: true, subtree: true, characterData: true, attributes: true });
  select.form?.addEventListener("reset", () => queueMicrotask(render));
  select.addEventListener("change", render);

  let typed = "";
  let typedAt = 0;
  button.addEventListener("click", () => (popup.isOpen ? popup.close() : open()));
  button.addEventListener("blur", () => popup.close());
  button.addEventListener("keydown", event => {
    const { key } = event;
    if (!popup.isOpen) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(key)) { event.preventDefault(); open(); return; }
    } else if (key === "Escape") {
      // Close only the list, not the dialog or panel around it.
      event.preventDefault();
      event.stopPropagation();
      popup.close();
      return;
    } else if (key === "Enter" || key === " " || (key === "ArrowUp" && event.altKey)) {
      event.preventDefault();
      const choice = popup.choices[popup.active];
      if (choice && !choice.disabled) pick(choice.value); else popup.close();
      return;
    } else if (key === "Tab") {
      const choice = popup.choices[popup.active];
      if (choice && !choice.disabled) pick(choice.value); else popup.close();
      return;
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) {
      event.preventDefault();
      popup.move(key);
      return;
    }
    // Typing a name's first letters jumps to it, open or closed, like a native select.
    if (key.length === 1 && key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typed = event.timeStamp - typedAt > 700 ? key : typed + key;
      typedAt = event.timeStamp;
      const list = popup.isOpen ? popup.choices : choices();
      const from = popup.isOpen ? popup.active : selectedIndex();
      const index = typeahead(list, typed, typed.length > 1 ? from - 1 : from);
      if (index < 0) return;
      if (popup.isOpen) popup.setActive(index, true); else pick(list[index].value);
    }
  });

  render();
  return button;
}

/**
 * Replace an <input list>'s native suggestions with the app's own list, filtered as the
 * person types. The input keeps its value and events, so existing code reads it as before.
 */
export function enhanceSuggestions(input: HTMLInputElement): void {
  const datalist = input.list;
  if (!datalist) return;
  input.removeAttribute("list");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  const label = input.labels?.[0];
  const popup = new ListPopup(input, choice => pick(choice.value), "No matching nodes");
  popup.list.setAttribute("aria-label", visibleLabel(input));
  input.setAttribute("aria-controls", popup.list.id);
  (label?.contains(input) ? label.after(popup.list) : input.after(popup.list));
  focusFromLabel(label, input);

  const all = (): Choice[] => [...datalist.options].map(option => ({
    value: option.value, label: option.label || option.value, selected: option.value === input.value,
  }));
  let picking = false;
  function show(query: string) {
    const choices = filterChoices(all(), query);
    // Typing a name in full leaves nothing to choose, so the list gets out of the way.
    if (query && choices.length === 1 && choices[0].value === query) { popup.close(); return; }
    popup.open(choices, query ? -1 : choices.findIndex(choice => choice.selected));
  }
  function pick(value: string) {
    popup.close();
    input.value = value;
    picking = true;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    picking = false;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  input.addEventListener("click", () => (popup.isOpen ? popup.close() : show("")));
  input.addEventListener("input", () => { if (!picking) show(input.value); });
  input.addEventListener("blur", () => popup.close());
  input.addEventListener("keydown", event => {
    const { key } = event;
    if (!popup.isOpen) {
      if (key === "ArrowDown" || key === "ArrowUp") { event.preventDefault(); show(""); }
      return;
    }
    if (key === "Escape") { event.preventDefault(); event.stopPropagation(); popup.close(); }
    else if (key === "ArrowDown" || key === "ArrowUp") { event.preventDefault(); popup.move(key); }
    else if (key === "Enter") {
      const choice = popup.choices[popup.active];
      if (choice) { event.preventDefault(); pick(choice.value); } else popup.close();
    } else if (key === "Tab") popup.close();
  });
  new MutationObserver(() => { if (popup.isOpen) show(""); }).observe(datalist, { childList: true, subtree: true });
}
