for (const toggle of document.querySelectorAll(".reset-eye")) {
  const input = document.getElementById(toggle.getAttribute("aria-controls"));
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(show));
  });
}

const button = document.querySelector(".reset-card [data-busy]");
if (button) {
  const resetForm = button.form;
  const label = button.textContent;
  const firstPassword = resetForm.elements.new_password1;
  const confirmation = resetForm.elements.new_password2;
  const mismatch = document.getElementById("password-mismatch");
  resetForm.querySelector('[aria-invalid="true"]')?.focus();
  resetForm.addEventListener("input", ({ target }) => {
    const serverError = document.getElementById(target.id + "_error");
    if (serverError) {
      serverError.hidden = true;
      target.removeAttribute("aria-invalid");
    }
    if (mismatch && !mismatch.hidden) {
      mismatch.hidden = true;
      confirmation.removeAttribute("aria-invalid");
      confirmation.removeAttribute("aria-describedby");
    }
  });
  resetForm.addEventListener("submit", event => {
    if (firstPassword?.value && confirmation.value && confirmation.value !== firstPassword.value) {
      event.preventDefault();
      mismatch.hidden = false;
      confirmation.setAttribute("aria-invalid", "true");
      confirmation.setAttribute("aria-describedby", mismatch.id);
      confirmation.focus();
      return;
    }
    button.disabled = true;
    button.textContent = button.dataset.busy;
  });
  window.addEventListener("pageshow", () => {
    button.disabled = false;
    button.textContent = label;
  });
}
