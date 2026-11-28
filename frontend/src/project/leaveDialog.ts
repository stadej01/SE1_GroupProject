// "Save or discard" dialog for leaving a project from inside the app.
// Browsers do not allow custom text when a tab closes; that case keeps the native prompt.

export interface LeaveClick {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

// These clicks open the link elsewhere, so the current page keeps its work.
function opensElsewhere(click: LeaveClick): boolean {
  return click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey;
}

export function shouldConfirmLeave(click: LeaveClick, unsaved: boolean): boolean {
  return unsaved && !opensElsewhere(click);
}

export function mountLeaveDialog(options: {
  link: HTMLAnchorElement;
  dialog: HTMLDialogElement;
  logoutForm?: HTMLFormElement | null;
  accountTrigger?: HTMLButtonElement | null;
  hasUnsavedChanges(): boolean;
  save(): Promise<boolean>;
}) {
  const { link, dialog, logoutForm, hasUnsavedChanges, save } = options;
  const button = (id: string) => dialog.querySelector<HTMLButtonElement>(`#${id}`)!;
  const saveAndLeave = button("leave-save");
  const discard = button("leave-discard");
  const cancel = button("leave-cancel");
  let saving = false;
  let confirmed = false;
  let loggingOut = false;
  let returnFocus: HTMLElement = link;
  const title = dialog.querySelector<HTMLElement>("#leave-dialog-title")!;
  let restoreLabels: (() => void) | undefined;
  function ask(logout: boolean, origin: HTMLElement) {
    loggingOut = logout;
    returnFocus = origin;
    // US-38 hides Save and supplies its own access-lost labels.
    dialog.toggleAttribute("data-logout", logout && !saveAndLeave.hidden);
    if (logout && !saveAndLeave.hidden) {
      const labels = [title, saveAndLeave, discard];
      const previous = labels.map(el => el.textContent);
      restoreLabels = () => labels.forEach((el, i) => { el.textContent = previous[i]; });
      title.textContent = "Save changes before logging out?";
      saveAndLeave.textContent = "Save and log out";
      discard.textContent = "Discard and log out";
    }
    dialog.showModal();
  }

  function setSaving(value: boolean) {
    saving = value;
    saveAndLeave.disabled = discard.disabled = cancel.disabled = value;
  }
  function leave() {
    confirmed = true;
    if (loggingOut && logoutForm) logoutForm.requestSubmit();
    else window.location.assign(link.href);
  }

  link.addEventListener("click", event => {
    if (!shouldConfirmLeave(event, hasUnsavedChanges())) return;
    event.preventDefault();
    ask(false, link);
  });
  logoutForm?.addEventListener("submit", event => {
    if (confirmed || !hasUnsavedChanges()) return;
    event.preventDefault();
    const origin = options.accountTrigger ?? logoutForm.querySelector<HTMLButtonElement>("button")!;
    logoutForm.closest<HTMLElement>("[popover]")?.hidePopover();
    ask(true, origin);
  });
  saveAndLeave.addEventListener("click", async () => {
    setSaving(true);
    if (await save()) { leave(); return; }
    setSaving(false);
    dialog.close();
  });
  discard.addEventListener("click", leave);
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (!saveAndLeave.hidden) restoreLabels?.();
    restoreLabels = undefined;
    dialog.removeAttribute("data-logout");
    if (!confirmed) returnFocus.focus();
  });
  dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  // A disabled button loses focus, so Escape may not reach the dialog itself.
  document.addEventListener("keydown", event => {
    if (saving && event.key === "Escape") event.preventDefault();
  }, true);
  // The Back button can restore this page after the user left it.
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    confirmed = false;
    setSaving(false);
    if (dialog.open) dialog.close();
  });

  return {
    setAccessLost() {
      link.hash = "";
      dialog.querySelector("#leave-dialog-title")!.textContent = "Leave your unsaved draft?";
      dialog.querySelector("#leave-dialog-help")!.textContent = "You no longer have access to save here. Copy your Markdown before leaving.";
      saveAndLeave.hidden = true;
      saveAndLeave.autofocus = false;
      cancel.textContent = "Stay here";
      cancel.autofocus = true;
      discard.textContent = "Leave editor";
      discard.before(cancel);
    },
    get open() { return dialog.open; },
    get confirmed() { return confirmed; },
  };
}
