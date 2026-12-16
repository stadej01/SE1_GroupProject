// In-app dialogs that replace window.prompt and window.confirm.
// Built with <dialog>: focus moves inside, Esc cancels, and focus returns to
// the element that opened it. All text is set as text, never as HTML.

export interface ChoiceOption { value: string; label: string }

export interface FieldSpec {
  name: string;
  label: string;
  value?: string;
  required?: boolean;
  optional?: boolean;
  placeholder?: string;
  help?: string;
  /** Radio buttons instead of a text box. */
  options?: ChoiceOption[];
  /** Hide the field unless this returns true for the current values. */
  showWhen?: (values: Record<string, string>) => boolean;
  autocomplete?: string;
}

export interface FormDialogOptions {
  title: string;
  text?: string;
  fields: FieldSpec[];
  submitLabel: string | ((values: Record<string, string>) => string);
  cancelLabel?: string;
  validate?: (values: Record<string, string>) => Record<string, string>;
}

let dialogCount = 0;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function openDialog(dialog: HTMLDialogElement, onClose: () => void) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.append(dialog);
  dialog.addEventListener("close", () => {
    onClose();
    dialog.remove();
    if (opener?.isConnected) opener.focus();
  });
  dialog.showModal();
}

export function openFormDialog(options: FormDialogOptions): Promise<Record<string, string> | null> {
  const id = `app-dialog-${++dialogCount}`;
  const dialog = make("dialog", "dialog");
  dialog.setAttribute("aria-labelledby", `${id}-title`);
  const form = make("form", "dialog-body");
  form.method = "dialog";
  form.noValidate = true;
  const head = make("div", "dialog-head");
  const title = make("h2", "dialog-title", options.title);
  title.id = `${id}-title`;
  head.append(title);
  if (options.text) {
    const text = make("p", "dialog-text", options.text);
    text.id = `${id}-text`;
    dialog.setAttribute("aria-describedby", text.id);
    head.append(text);
  }
  form.append(head);

  const rows = new Map<string, { row: HTMLElement; error: HTMLElement; inputs: HTMLInputElement[] }>();
  for (const field of options.fields) {
    const fieldId = `${id}-${field.name}`;
    const error = make("p", "field-error");
    error.id = `${fieldId}-error`;
    error.setAttribute("aria-live", "polite");
    let row: HTMLElement;
    let inputs: HTMLInputElement[];
    if (field.options) {
      row = make("fieldset", "field choice-field");
      const legend = make("legend", "field-label", field.label);
      row.append(legend);
      inputs = field.options.map(option => {
        const label = make("label", "choice-option");
        const input = make("input");
        input.type = "radio";
        input.name = field.name;
        input.value = option.value;
        input.checked = option.value === (field.value ?? field.options![0].value);
        label.append(input, document.createTextNode(option.label));
        row.append(label);
        return input;
      });
      row.append(error);
    } else {
      row = make("div", "field");
      const label = make("label", undefined, field.label);
      label.htmlFor = fieldId;
      if (field.required) label.append(make("span", "required", " (required)"));
      else if (field.optional) label.append(make("span", "optional", " (optional)"));
      const input = make("input", "input");
      input.id = fieldId;
      input.name = field.name;
      input.value = field.value ?? "";
      if (field.placeholder) input.placeholder = field.placeholder;
      input.setAttribute("autocomplete", field.autocomplete ?? "off");
      if (field.required) input.required = true;
      const described = [error.id];
      row.append(label, input);
      if (field.help) {
        const help = make("p", "field-help", field.help);
        help.id = `${fieldId}-help`;
        described.unshift(help.id);
        row.append(help);
      }
      input.setAttribute("aria-describedby", described.join(" "));
      row.append(error);
      inputs = [input];
    }
    rows.set(field.name, { row, error, inputs });
    form.append(row);
  }

  const actions = make("div", "dialog-actions");
  const cancel = make("button", "btn btn-lg", options.cancelLabel ?? "Cancel");
  cancel.type = "button";
  const submit = make("button", "btn btn-dark btn-lg");
  submit.type = "submit";
  actions.append(cancel, submit);
  form.append(actions);
  dialog.append(form);

  const values = () => {
    const result: Record<string, string> = {};
    for (const field of options.fields) {
      const { inputs } = rows.get(field.name)!;
      result[field.name] = field.options
        ? inputs.find(input => input.checked)?.value ?? ""
        : inputs[0].value;
    }
    return result;
  };
  const refreshVisibility = () => {
    const current = values();
    for (const field of options.fields) {
      if (field.showWhen) rows.get(field.name)!.row.hidden = !field.showWhen(current);
    }
    submit.textContent = typeof options.submitLabel === "function" ? options.submitLabel(current) : options.submitLabel;
  };
  form.addEventListener("change", refreshVisibility);
  form.addEventListener("input", event => {
    const target = event.target as HTMLInputElement;
    const entry = rows.get(target.name);
    if (entry) { entry.error.textContent = ""; entry.inputs.forEach(input => input.removeAttribute("aria-invalid")); }
  });
  refreshVisibility();

  return new Promise(resolve => {
    let result: Record<string, string> | null = null;
    cancel.addEventListener("click", () => dialog.close());
    form.addEventListener("submit", event => {
      event.preventDefault();
      const current = values();
      const errors = options.validate?.(current) ?? {};
      let first: HTMLInputElement | null = null;
      for (const [name, entry] of rows) {
        const message = entry.row.hidden ? "" : errors[name] ?? "";
        entry.error.textContent = message;
        entry.inputs.forEach(input => {
          if (message) input.setAttribute("aria-invalid", "true");
          else input.removeAttribute("aria-invalid");
        });
        if (message && !first) first = entry.inputs[0];
      }
      if (first) { (first as HTMLInputElement).focus(); return; }
      result = current;
      dialog.close();
    });
    openDialog(dialog, () => resolve(result));
    const firstInput = rows.values().next().value?.inputs.find(input => input.type !== "radio" || input.checked);
    firstInput?.focus();
    if (firstInput && firstInput.type !== "radio") firstInput.select();
  });
}

export interface ConfirmOptions {
  title: string;
  text?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const id = `app-dialog-${++dialogCount}`;
  const dialog = make("dialog", "dialog");
  dialog.setAttribute("aria-labelledby", `${id}-title`);
  const body = make("div", "dialog-body");
  const head = make("div", "dialog-head");
  const title = make("h2", "dialog-title", options.title);
  title.id = `${id}-title`;
  head.append(title);
  if (options.text) {
    const text = make("p", "dialog-text", options.text);
    text.id = `${id}-text`;
    dialog.setAttribute("aria-describedby", text.id);
    head.append(text);
  }
  const actions = make("div", "dialog-actions");
  const cancel = make("button", "btn btn-lg", options.cancelLabel ?? "Cancel");
  cancel.type = "button";
  const confirm = make("button", `btn btn-lg ${options.danger ? "btn-danger" : "btn-dark"}`, options.confirmLabel);
  confirm.type = "button";
  actions.append(cancel, confirm);
  body.append(head, actions);
  dialog.append(body);
  return new Promise(resolve => {
    let confirmed = false;
    cancel.addEventListener("click", () => dialog.close());
    confirm.addEventListener("click", () => { confirmed = true; dialog.close(); });
    openDialog(dialog, () => resolve(confirmed));
    cancel.focus();
  });
}
