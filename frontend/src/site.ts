import "vite/modulepreload-polyfill";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/workspace.css";
import { mountMenu } from "./ui/menu";
import { enhanceSelect } from "./ui/listbox";
import { readCsrfToken } from "./project/csrf";
import { addButtonLabel, initialsOf, isEmail, matchesQuery, splitEmails, unknownEmail, type Person } from "./ui/people";

// Behaviour for the account, team and project pages. Every form still posts
// without this script; the script adds dialogs, menus, search, and suggestions.

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];

function openDialog(dialog: HTMLDialogElement) {
  if (!dialog.open) dialog.showModal();
  const first = $<HTMLElement>("[autofocus], input:not([type=hidden]), select, textarea, button", dialog);
  first?.focus();
}

// Buttons with data-dialog-open="id" open that dialog; [data-dialog-close] closes it.
// Closing returns focus to the button that opened it.
function mountDialogs() {
  for (const trigger of $$<HTMLElement>("[data-dialog-open]")) {
    trigger.addEventListener("click", event => {
      const dialog = document.getElementById(trigger.dataset.dialogOpen!) as HTMLDialogElement | null;
      if (!dialog) return;
      event.preventDefault();
      dialog.dataset.opener = trigger.id || "";
      openerOf.set(dialog, trigger);
      openDialog(dialog);
    });
  }
  for (const dialog of $$<HTMLDialogElement>("dialog.dialog")) {
    for (const close of $$<HTMLElement>("[data-dialog-close]", dialog)) {
      close.addEventListener("click", () => dialog.close());
    }
    // A blank required field is answered in place, so the page does not reload and change team.
    const form = $<HTMLFormElement>("form[method=post]", dialog);
    form?.addEventListener("submit", event => {
      let first: HTMLInputElement | null = null;
      for (const input of $$<HTMLInputElement>("input[data-required]", form)) {
        const error = input.getAttribute("aria-describedby")?.split(" ").map(id => document.getElementById(id))
          .find(node => node?.classList.contains("field-error"));
        if (input.value.trim()) { input.removeAttribute("aria-invalid"); if (error) error.textContent = ""; continue; }
        input.setAttribute("aria-invalid", "true");
        if (error) error.textContent = input.dataset.required!;
        first ??= input;
      }
      if (first) { event.preventDefault(); first.focus(); }
    });
    for (const input of $$<HTMLInputElement>("input[data-required]", dialog)) {
      input.addEventListener("input", () => input.removeAttribute("aria-invalid"));
    }
    dialog.addEventListener("close", () => {
      const opener = openerOf.get(dialog);
      if (opener?.isConnected) opener.focus();
    });
    // A form that came back with errors opens its dialog again.
    if (dialog.hasAttribute("data-open-on-load")) openDialog(dialog);
  }
}
const openerOf = new WeakMap<HTMLDialogElement, HTMLElement>();

// Forms with data-confirm-title ask first in the shared confirm dialog.
function mountConfirmForms() {
  const dialog = $<HTMLDialogElement>("#confirm-dialog");
  if (!dialog) return;
  const title = $("#confirm-title", dialog)!;
  const body = $("#confirm-body", dialog)!;
  const submit = $<HTMLButtonElement>("#confirm-submit", dialog)!;
  let pending: HTMLFormElement | null = null;
  const ask = (form: HTMLFormElement, opener: HTMLElement | null) => {
    pending = form;
    title.textContent = form.dataset.confirmTitle ?? "";
    body.textContent = form.dataset.confirmBody ?? "";
    submit.textContent = form.dataset.confirmButton ?? "Confirm";
    if (opener) openerOf.set(dialog, opener);
    openDialog(dialog);
    $<HTMLButtonElement>("[data-dialog-close]", dialog)?.focus();
  };
  for (const form of $$<HTMLFormElement>("form[data-confirm-title]")) {
    form.addEventListener("submit", event => {
      if (form.dataset.confirmed === "true") return;
      event.preventDefault();
      ask(form, form.querySelector("button"));
    });
  }
  submit.addEventListener("click", () => {
    if (!pending) return;
    pending.dataset.confirmed = "true";
    submit.disabled = true;
    submit.setAttribute("aria-busy", "true");
    dialog.close();
    pending.requestSubmit();
  });
  // The Back button can restore this page after a confirmed form left it.
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    submit.disabled = false;
    submit.removeAttribute("aria-busy");
    for (const form of $$<HTMLFormElement>("form[data-confirmed]")) delete form.dataset.confirmed;
  });
  (window as unknown as { askToConfirm?: typeof ask }).askToConfirm = ask;
}

function mountMenus() {
  for (const button of $$<HTMLButtonElement>("[data-menu]")) {
    const menu = document.getElementById(button.getAttribute("aria-controls") ?? "");
    if (menu) mountMenu(button, menu);
  }
}

// Card menu: Rename and Delete reuse one dialog each.
function mountProjectActions() {
  const rename = $<HTMLDialogElement>("#rename-dialog");
  const renameForm = rename ? $<HTMLFormElement>("form", rename) : null;
  const renameInput = rename ? $<HTMLInputElement>("#rename-name", rename) : null;
  const deleteForm = $<HTMLFormElement>("#delete-project-form");
  for (const item of $$<HTMLButtonElement>("[data-rename-url]")) {
    item.addEventListener("click", () => {
      if (!rename || !renameForm || !renameInput) return;
      renameForm.action = item.dataset.renameUrl!;
      renameInput.value = item.dataset.name ?? "";
      $(".field-error", rename)!.textContent = "";
      renameInput.removeAttribute("aria-invalid");
      openerOf.set(rename, item.closest(".project-card")?.querySelector<HTMLElement>("[data-menu]") ?? item);
      openDialog(rename);
      renameInput.select();
    });
  }
  renameForm?.addEventListener("submit", event => {
    if (renameInput!.value.trim()) return;
    event.preventDefault();
    $(".field-error", rename!)!.textContent = "Enter a project name.";
    renameInput!.setAttribute("aria-invalid", "true");
    renameInput!.focus();
  });
  for (const item of $$<HTMLButtonElement>("[data-delete-url]")) {
    item.addEventListener("click", () => {
      if (!deleteForm) return;
      deleteForm.action = item.dataset.deleteUrl!;
      deleteForm.dataset.confirmTitle = `Delete ${item.dataset.name}?`;
      deleteForm.dataset.confirmBody = item.dataset.confirmBody ?? "";
      deleteForm.dataset.confirmButton = "Delete project";
      const ask = (window as unknown as { askToConfirm?: (form: HTMLFormElement, opener: HTMLElement | null) => void }).askToConfirm;
      ask?.(deleteForm, item.closest(".project-card")?.querySelector<HTMLElement>("[data-menu]") ?? null);
    });
  }
}

const SORT_KEY = "dialogue-tool.project-sort";

// Search and sort the project cards on the page.
function mountProjectFilter() {
  const grid = $("#project-grid");
  if (!grid) return;
  const search = $<HTMLInputElement>("#project-search");
  const sortButton = $<HTMLButtonElement>("#sort-button");
  const sortMenu = $("#sort-menu");
  const sortCurrent = $("#sort-current");
  const empty = $("#no-matches");
  const status = $("#search-status");
  const cards = () => $$<HTMLElement>(".project-card", grid);
  const apply = () => {
    const query = search?.value ?? "";
    let shown = 0;
    for (const card of cards()) {
      const visible = matchesQuery(card.dataset.name ?? "", query);
      card.hidden = !visible;
      if (visible) shown++;
    }
    if (empty) empty.hidden = shown > 0;
    if (status) status.textContent = query ? `${shown} ${shown === 1 ? "project matches" : "projects match"}` : "";
  };
  search?.addEventListener("input", apply);
  const sortBy = (key: string) => {
    const byName = key === "name";
    const sorted = cards().sort((a, b) => byName
      ? (a.dataset.name ?? "").localeCompare(b.dataset.name ?? "")
      : Number(b.dataset.saved ?? 0) - Number(a.dataset.saved ?? 0) || (a.dataset.name ?? "").localeCompare(b.dataset.name ?? ""));
    grid.append(...sorted);
  };
  const choose = (item: HTMLElement, announce: boolean) => {
    sortBy(item.dataset.sort!);
    for (const other of $$("[data-sort]", sortMenu!)) other.setAttribute("aria-checked", String(other === item));
    if (sortCurrent) sortCurrent.textContent = item.textContent;
    if (announce && status) status.textContent = `Sorted by ${item.textContent?.toLowerCase()}.`;
  };
  for (const item of sortMenu ? $$<HTMLButtonElement>("[data-sort]", sortMenu) : []) {
    item.addEventListener("click", () => {
      choose(item, true);
      sortButton?.focus();
      // Remembered in this browser only; private windows may refuse storage.
      try { localStorage.setItem(SORT_KEY, item.dataset.sort!); } catch { /* the choice lasts for this page */ }
    });
  }
  let saved: string | null = null;
  try { saved = localStorage.getItem(SORT_KEY); } catch { /* no stored choice */ }
  const remembered = sortMenu && saved ? $(`[data-sort="${saved === "name" ? "name" : "saved"}"]`, sortMenu) : null;
  if (remembered) choose(remembered, false);
  const params = new URLSearchParams(location.search);
  if (search && params.get("q")) { search.value = params.get("q")!; apply(); }
}

// Add members: suggestions from your other teams, chips, and a sign-up link for unknown emails.
function mountAddMembers() {
  const dialog = $<HTMLDialogElement>("#add-members-dialog");
  if (!dialog) return;
  const form = $<HTMLFormElement>("form", dialog)!;
  const box = $(".people-box", dialog)!;
  const input = $<HTMLInputElement>("#member-search", dialog)!;
  const list = $<HTMLUListElement>("#people-results", dialog)!;
  const submit = $<HTMLButtonElement>("#add-members-submit", dialog)!;
  const live = $("#people-status", dialog)!;
  const peopleUrl = dialog.dataset.peopleUrl!;
  const signupUrl = new URL(dialog.dataset.signupUrl!, location.origin).href;
  let results: Person[] = [];
  let active = -1;
  let timer: number | undefined;
  let lastQuery: string | null = null;

  const chosen = () => $$<HTMLInputElement>('input[name="email"]', box).map(field => field.value.toLowerCase());
  const refreshSubmit = () => {
    const count = chosen().length;
    submit.textContent = addButtonLabel(count);
    submit.disabled = count === 0;
  };
  function addChip(email: string, name: string) {
    if (chosen().includes(email.toLowerCase())) return;
    const chip = document.createElement("span");
    chip.className = "chip";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = initialsOf(name);
    const label = document.createElement("span");
    label.className = "truncate";
    label.textContent = name;
    label.title = email;
    const hidden = document.createElement("input");
    hidden.type = "hidden";
    hidden.name = "email";
    hidden.value = email;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${name} from the list`);
    remove.addEventListener("click", () => { chip.remove(); refreshSubmit(); input.focus(); });
    chip.append(avatar, label, hidden, remove);
    box.insertBefore(chip, input);
    live.textContent = `${name} added to the list.`;
    refreshSubmit();
  }
  const observer = new MutationObserver(() => input.setAttribute("aria-expanded", String(!list.hidden)));
  observer.observe(list, { attributes: true, attributeFilter: ["hidden"] });
  function render(query: string) {
    list.replaceChildren();
    active = -1;
    input.removeAttribute("aria-activedescendant");
    const unknown = unknownEmail(query, results);
    if (!results.length && !unknown) {
      list.hidden = !query.trim();
      if (query.trim()) {
        const none = document.createElement("li");
        none.className = "people-list-label";
        none.textContent = "No one from your other teams matches. Type their full email.";
        list.append(none);
      }
      return;
    }
    list.hidden = false;
    if (results.length) {
      const heading = document.createElement("li");
      heading.className = "people-list-label";
      heading.setAttribute("role", "presentation");
      heading.textContent = query.trim() && !isEmail(query) ? "From your other teams" : "People";
      list.append(heading);
    }
    results.forEach((person, index) => {
      const item = document.createElement("li");
      item.className = "person";
      item.id = `person-${index}`;
      item.setAttribute("role", "option");
      const already = person.member || chosen().includes(person.email.toLowerCase());
      if (already) item.setAttribute("aria-disabled", "true");
      item.setAttribute("aria-selected", "false");
      const avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = initialsOf(person.display_name);
      const text = document.createElement("span");
      text.className = "person-text";
      const name = document.createElement("span");
      name.className = "person-name truncate";
      name.textContent = person.display_name;
      const email = document.createElement("span");
      email.className = "person-email truncate";
      email.textContent = person.email;
      text.append(name, email);
      item.append(avatar, text);
      if (already) {
        const note = document.createElement("span");
        note.className = "person-note";
        note.textContent = person.member ? "Already a member" : "In the list";
        item.append(note);
      } else {
        item.addEventListener("mousedown", event => event.preventDefault());
        item.addEventListener("click", () => pick(index));
      }
      list.append(item);
    });
    if (unknown) {
      const item = document.createElement("li");
      item.className = "person person-unknown";
      const avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = "@";
      const text = document.createElement("span");
      text.className = "person-text";
      const name = document.createElement("span");
      name.className = "person-name truncate";
      name.textContent = unknown;
      const note = document.createElement("span");
      note.className = "person-note";
      note.textContent = "No account uses this email. Send them the sign-up link, then add them here.";
      text.append(name, note);
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "btn btn-sm";
      copy.textContent = "Copy sign-up link";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(signupUrl);
          live.textContent = "Sign-up link copied.";
          copy.textContent = "Copied";
        } catch {
          const field = document.createElement("input");
          field.className = "input copy-link-fallback";
          field.readOnly = true;
          field.value = signupUrl;
          field.setAttribute("aria-label", "Sign-up link");
          text.append(field);
          field.focus();
          field.select();
        }
      });
      item.append(avatar, text, copy);
      list.append(item);
      live.textContent = "No account uses this email.";
    } else {
      live.textContent = results.length ? `${results.length} ${results.length === 1 ? "person" : "people"} found.` : "";
    }
  }
  function pick(index: number) {
    const person = results[index];
    if (!person || person.member || chosen().includes(person.email.toLowerCase())) return;
    addChip(person.email, person.display_name);
    input.value = "";
    void search("");
    input.focus();
  }
  function move(step: number) {
    const options = $$<HTMLElement>('.person[role="option"]:not([aria-disabled="true"])', list);
    if (!options.length) return;
    const current = options.findIndex(option => option.getAttribute("aria-selected") === "true");
    options.forEach(option => option.setAttribute("aria-selected", "false"));
    const next = options[(current + step + options.length) % options.length];
    next.setAttribute("aria-selected", "true");
    next.scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", next.id);
    active = Number(next.id.replace("person-", ""));
  }
  async function search(query: string) {
    if (query === lastQuery) return;
    lastQuery = query;
    try {
      const response = await fetch(`${peopleUrl}?q=${encodeURIComponent(query.trim())}`, {
        credentials: "same-origin", headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json() as { people?: Person[] };
      if (query !== lastQuery) return;
      results = body.people ?? [];
    } catch {
      results = [];
    }
    render(query);
  }
  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    const query = input.value;
    // Pasted lists of emails become chips right away.
    if (/[,;\s]/.test(query.trim()) && splitEmails(query).every(isEmail)) {
      for (const email of splitEmails(query)) addChip(email, email);
      input.value = "";
      void search("");
      return;
    }
    timer = window.setTimeout(() => { void search(query); }, 180);
  });
  input.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
    else if (event.key === "Enter") {
      event.preventDefault();
      if (active >= 0) { pick(active); return; }
      const exact = results.find(person => person.email.toLowerCase() === input.value.trim().toLowerCase());
      if (exact && !exact.member) pick(results.indexOf(exact));
      else if (!input.value.trim() && chosen().length) form.requestSubmit();
    } else if (event.key === "Backspace" && !input.value) {
      const last = $$(".chip", box).pop();
      if (last) { last.remove(); refreshSubmit(); }
    }
  });
  dialog.addEventListener("close", () => { list.hidden = true; });
  for (const trigger of $$<HTMLElement>('[data-dialog-open="add-members-dialog"]')) {
    trigger.addEventListener("click", () => { lastQuery = null; void search(input.value); });
  }
  // Chips the server sent back after an error keep their remove buttons.
  for (const chip of $$<HTMLElement>(".chip", box)) {
    $<HTMLButtonElement>("button", chip)?.addEventListener("click", () => { chip.remove(); refreshSubmit(); });
  }
  refreshSubmit();
}

// Log in through the JSON API, which also sets the token cookie for this site.
function mountLoginForm() {
  const form = $<HTMLFormElement>("#login-form");
  if (!form) return;
  const button = $<HTMLButtonElement>("button[type=submit]", form)!;
  const formError = $("#login-error")!;
  const fields = ["email", "password"].map(name => ({
    name,
    input: document.getElementById(`id_${name}`) as HTMLInputElement,
    error: document.getElementById(`${name}-error`)!,
  }));
  const show = (node: HTMLElement, text: string) => { node.textContent = text; node.hidden = !text; };
  for (const { input, error } of fields) {
    input.addEventListener("input", () => { show(error, ""); input.removeAttribute("aria-invalid"); });
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    show(formError, "");
    for (const field of fields) { show(field.error, ""); field.input.removeAttribute("aria-invalid"); }
    const missing = fields.filter(field => !field.input.value.trim());
    if (missing.length) {
      for (const field of missing) {
        show(field.error, field.name === "email" ? "Enter your email." : "Enter your password.");
        field.input.setAttribute("aria-invalid", "true");
      }
      missing[0].input.focus();
      return;
    }
    const email = fields[0].input;
    const domain = email.value.split("@").pop()!.toLowerCase();
    if (email.validity.typeMismatch || (!domain.includes(".") && domain !== "localhost")) {
      show(fields[0].error, "Enter an email address like name@example.com.");
      email.setAttribute("aria-invalid", "true");
      email.focus();
      return;
    }
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      let response: Response;
      try {
        response = await fetch(form.action, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            // The page needs only the cookie, so the API sends no token back (204).
            Prefer: "return=minimal",
            // Read the cookie when sending, because a login in another tab starts a new CSRF token.
            "X-CSRFToken": readCsrfToken(document.cookie, form.dataset.csrfCookie!)
              || (form.elements.namedItem("csrfmiddlewaretoken") as HTMLInputElement).value,
          },
          body: JSON.stringify(Object.fromEntries(fields.map(field => [field.name, field.input.value]))),
        });
      } catch {
        show(formError, "Could not reach the server. Try again.");
        return;
      }
      if (response.ok) { window.location.assign(form.dataset.next!); return; }
      const body = await response.json().catch(() => ({})) as Record<string, unknown>;
      const invalid = fields.filter(field => body[field.name]);
      if (response.status === 400 && invalid.length) {
        for (const field of invalid) {
          show(field.error, ([] as unknown[]).concat(body[field.name]).join(" "));
          field.input.setAttribute("aria-invalid", "true");
        }
        invalid[0].input.focus();
      } else if (response.status === 401) {
        show(formError, typeof body.detail === "string" ? body.detail : "Wrong email or password. Check both and try again.");
        // Clear and hide the password so the next attempt starts fresh.
        const password = fields[1].input;
        password.value = "";
        password.type = "password";
        form.querySelector(".reset-eye")?.setAttribute("aria-pressed", "false");
        password.setAttribute("aria-invalid", "true");
        password.focus();
      } else {
        show(formError, typeof body.detail === "string" ? body.detail : `The server had a problem (${response.status}). Try again.`);
      }
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  });
}

// Logging out posts the current CSRF cookie, which another tab may have renewed.
function mountLogout() {
  for (const form of $$<HTMLFormElement>("form[data-logout]")) {
    form.addEventListener("submit", () => {
      const token = readCsrfToken(document.cookie, form.dataset.csrfCookie ?? "csrftoken");
      const field = form.elements.namedItem("csrfmiddlewaretoken") as HTMLInputElement | null;
      if (token && field) field.value = token;
    });
  }
}

// On narrow screens the team list folds under one button.
function mountSidebarToggle() {
  const sidebar = $<HTMLElement>(".sidebar");
  const toggle = $<HTMLButtonElement>("#sidebar-toggle");
  if (!sidebar || !toggle) return;
  const set = (collapsed: boolean) => {
    sidebar.dataset.collapsed = String(collapsed);
    toggle.setAttribute("aria-expanded", String(!collapsed));
  };
  toggle.addEventListener("click", () => set(sidebar.dataset.collapsed !== "true"));
  set(true);
}

document.querySelectorAll<HTMLSelectElement>("select.input").forEach(enhanceSelect);
mountDialogs();
mountConfirmForms();
mountMenus();
mountProjectActions();
mountProjectFilter();
mountAddMembers();
mountLoginForm();
mountLogout();
mountSidebarToggle();
