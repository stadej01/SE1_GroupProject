import logging

from django.conf import settings
from django.contrib.auth import password_validation
from django.contrib.auth.views import (
    INTERNAL_RESET_SESSION_TOKEN, PasswordResetConfirmView, PasswordResetDoneView, PasswordResetView,
)
from django.db import transaction
from django.http import HttpResponseRedirect
from django.urls import reverse_lazy

from .forms import NewPasswordForm, RequestPasswordResetForm
from .models import User

logger = logging.getLogger(__name__)


class RequestReset(PasswordResetView):
    form_class = RequestPasswordResetForm
    template_name = "accounts/reset/request.html"
    subject_template_name = "accounts/reset/subject.txt"
    email_template_name = "accounts/reset/email.txt"
    html_email_template_name = "accounts/reset/email.html"
    success_url = reverse_lazy("accounts:password_reset_sent")

    def form_valid(self, form):
        if settings.EMAIL_BACKEND == "django.core.mail.backends.dummy.EmailBackend":
            logger.error("Password reset mail is unavailable. Configure EMAIL_HOST and the SMTP sender.")
            form.add_error(None, "Password reset email is unavailable right now. Try again later.")
            return self.form_invalid(form)
        self.request.session["reset_requested_email"] = form.cleaned_data["email"]
        return super().form_valid(form)


class ResetSent(PasswordResetDoneView):
    template_name = "accounts/reset/sent.html"

    def get_context_data(self, **kwargs):
        return super().get_context_data(email=self.request.session.get("reset_requested_email"), **kwargs)


class ConfirmReset(PasswordResetConfirmView):
    form_class = NewPasswordForm
    template_name = "accounts/reset/confirm.html"
    success_url = reverse_lazy("accounts:password_reset_complete")

    def dispatch(self, *args, **kwargs):
        response = super().dispatch(*args, **kwargs)
        response.headers["Referrer-Policy"] = "strict-origin"
        return response

    @transaction.atomic
    def form_valid(self, form):
        # Match the account fields Django signed. Only one submission can replace this hash.
        account = User.objects.filter(
            pk=self.user.pk, password=self.user.password, email=self.user.email, last_login=self.user.last_login,
        )
        user = form.save(commit=False)
        if not account.update(password=user.password):
            self.validlink = False
            return self.render_to_response(self.get_context_data())
        password_validation.password_changed(form.cleaned_data["new_password1"], user)
        del self.request.session[INTERNAL_RESET_SESSION_TOKEN]
        self.request.session["password_just_reset"] = True
        return HttpResponseRedirect(self.get_success_url())
