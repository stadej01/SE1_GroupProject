"""Small template helpers shared by the account, team, project and editor pages."""

from django import template
from django.utils.html import format_html, format_html_join

from editor.assets import SITE_ENTRY, frontend_assets

register = template.Library()

# The same colors as the graph's node swatches.
TEAM_COLORS = ("#3d5a80", "#4f7942", "#6b4e9b", "#b23a48", "#6b7280")


@register.filter
def initials(name):
    """Up to two initials from the letters and digits of a name, for avatars."""
    words = ["".join(ch for ch in word if ch.isalnum()) for word in str(name or "").split()]
    letters = [word[0] for word in words if word]
    return "".join(letters[:2]).upper() or "?"


@register.filter
def ago(moment):
    """'2 hours ago', with only the largest unit."""
    if not moment:
        return ""
    from datetime import timedelta

    from django.utils import timezone
    from django.utils.timesince import timesince

    if timezone.now() - moment < timedelta(minutes=1):
        return "just now"
    return f"{timesince(moment, depth=1)} ago"


@register.filter
def team_color(team_id):
    try:
        return TEAM_COLORS[int(team_id) % len(TEAM_COLORS)]
    except (TypeError, ValueError):
        return TEAM_COLORS[0]


@register.simple_tag
def csrf_cookie_name():
    from django.conf import settings

    return settings.CSRF_COOKIE_NAME


@register.simple_tag
def password_rules():
    """The configured password rules as one sentence each, or nothing when none apply."""
    from django.contrib.auth.password_validation import password_validators_help_texts

    return " ".join(str(text) for text in password_validators_help_texts())


@register.simple_tag
def vite_styles(entry=SITE_ENTRY):
    assets = frontend_assets(entry)
    if not assets:
        return ""
    return format_html_join("", '<link rel="stylesheet" href="{}">', ((url,) for url in assets["styles"]))


@register.simple_tag
def vite_script(entry=SITE_ENTRY):
    assets = frontend_assets(entry)
    if not assets:
        return ""
    return format_html('<script type="module" src="{}"></script>', assets["script"])
