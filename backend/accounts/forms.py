import logging

from django import forms
from django.contrib.auth.forms import (
    AdminUserCreationForm, BaseUserCreationForm, PasswordResetForm, SetPasswordForm, UserChangeForm,
)
from django.core.mail import send_mail
from django.template.loader import render_to_string

from .models import User

logger = logging.getLogger(__name__)


class RequestPasswordResetForm(PasswordResetForm):
    email = forms.EmailField(
        max_length=254, widget=forms.EmailInput(attrs={"autocomplete": "email"}),
        error_messages={
            "required": "Enter your email address.",
            "invalid": "Enter an email address like name@example.com.",
        },
    )

    def send_mail(
        self, subject_template_name, email_template_name, context, from_email, to_email,
        html_email_template_name=None,
    ):
        subject = "".join(render_to_string(subject_template_name, context).splitlines())
        body = render_to_string(email_template_name, context)
        html = render_to_string(html_email_template_name, context) if html_email_template_name else None
        try:
            send_mail(subject, body, from_email, [to_email], html_message=html)
        except OSError as error:
            # SMTP replies can include the recipient, credentials or part of the message.
            logger.error(
                "Reset email delivery failed: %s (%s).",
                type(error).__name__, getattr(error, "smtp_code", "no SMTP code"),
            )


class NewPasswordForm(SetPasswordForm):
    error_messages = {"password_mismatch": "The two passwords do not match."}

    def clean(self):
        self.validate_passwords("new_password1", "new_password2")
        # Put strength errors under the new password and mismatches under its confirmation.
        self.validate_password_for_user(self.user, "new_password1")
        return self.cleaned_data


class RegistrationForm(BaseUserCreationForm):
    class Meta(BaseUserCreationForm.Meta):
        model = User
        fields = ("email", "display_name")

    def clean_email(self):
        return User.objects.normalize_email(self.cleaned_data["email"])


class AccountCreationForm(AdminUserCreationForm):
    class Meta(AdminUserCreationForm.Meta):
        model = User
        fields = ("email", "display_name")


class AccountChangeForm(UserChangeForm):
    class Meta(UserChangeForm.Meta):
        model = User
        fields = "__all__"
