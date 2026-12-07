import re

from django import forms
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from .models import Team

MAX_NEW_MEMBERS = 20
MAX_EMAIL_LENGTH = 254
EMAIL_SEPARATORS = re.compile(r"[,;\s]+")


class NewTeamForm(forms.ModelForm):
    prefix = "team"

    class Meta:
        model = Team
        fields = ("name",)
        labels = {"name": "Team name"}
        error_messages = {"name": {"required": "Enter a team name."}}


class EmailListInput(forms.EmailInput):
    """Reads every value sent under the field's name and shows them joined."""

    def value_from_datadict(self, data, files, name):
        if hasattr(data, "getlist"):
            return data.getlist(name)
        value = data.get(name)
        return value if isinstance(value, list) else [value]

    def format_value(self, value):
        if isinstance(value, (list, tuple)):
            value = ", ".join(item for item in value if item)
        return super().format_value(value)


class EmailListField(forms.Field):
    """Emails from repeated fields or one value separated by commas, semicolons, or spaces."""

    widget = EmailListInput

    def to_python(self, value):
        if not isinstance(value, (list, tuple)):
            value = [value]
        normalize = get_user_model().objects.normalize_email
        emails = {}
        for text in value:
            for email in EMAIL_SEPARATORS.split(text or ""):
                if email:
                    emails.setdefault(normalize(email), email)
        return list(emails)

    def prepare_value(self, value):
        """Each submitted email on its own, so a form shown again lists them one by one."""
        if isinstance(value, (list, tuple)):
            return list(dict.fromkeys(
                email for text in value for email in EMAIL_SEPARATORS.split(text or "") if email
            ))
        return value

    def validate(self, value):
        super().validate(value)
        if len(value) > MAX_NEW_MEMBERS:
            raise ValidationError(f"Add at most {MAX_NEW_MEMBERS} people at a time.")
        errors = []
        for email in value:
            try:
                if len(email) > MAX_EMAIL_LENGTH:
                    raise ValidationError("too long")
                validate_email(email)
            except ValidationError:
                errors.append(ValidationError(f"{email} is not a valid email address."))
        if errors:
            raise ValidationError(errors)


class AddMemberForm(forms.Form):
    email = EmailListField(
        label="Email",
        error_messages={"required": "Enter the email of a registered user."},
        widget=EmailListInput(attrs={"autocomplete": "off", "multiple": True}),
    )
