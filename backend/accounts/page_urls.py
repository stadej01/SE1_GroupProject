"""Account pages. Signing in itself happens in `POST /api/v1/auth/login`."""

from django.contrib.auth.views import PasswordResetCompleteView
from django.urls import path

from .password_reset import ConfirmReset, RequestReset, ResetSent
from .views import login_page, logout, register

app_name = "accounts"

urlpatterns = [
    path("login/", login_page, name="login"),
    path("register/", register, name="register"),
    path("logout/", logout, name="logout"),
    path("password-reset/", RequestReset.as_view(), name="password_reset"),
    path("password-reset/sent/", ResetSent.as_view(), name="password_reset_sent"),
    path("reset/<uidb64>/<token>/", ConfirmReset.as_view(), name="password_reset_confirm"),
    path("reset/done/", PasswordResetCompleteView.as_view(
        template_name="accounts/reset/done.html",
    ), name="password_reset_complete"),
]
