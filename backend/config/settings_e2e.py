"""Local browser checks with SQLite and memory storage; never Neon or GitHub."""

import os

os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ.setdefault("DJANGO_SECRET_KEY", "isolated-browser-only-not-for-deployment")

from .settings_neon import *  # noqa: F401,F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": os.environ["DJANGO_DATABASE_PATH"],
    }
}
CONTENT_STORE = "memory"
GITHUB_REPOSITORY = ""
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
# A browser in another process can read captured mail from its own run folder.
if os.environ.get("E2E_EMAIL_DIR"):
    EMAIL_BACKEND = "django.core.mail.backends.filebased.EmailBackend"
    EMAIL_FILE_PATH = os.environ["E2E_EMAIL_DIR"]
DEBUG = True
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False

# Playwright also exercises the anonymous draft editor with its own database.
if os.environ.get("E2E_EDITOR_DEMO") == "1":
    ROOT_URLCONF = "config.urls"
    MIGRATION_MODULES = {}
    CSRF_FAILURE_VIEW = "editor.views.csrf_failure"
