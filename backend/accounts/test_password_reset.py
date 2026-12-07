import re
from datetime import datetime, timedelta
from smtplib import SMTPAuthenticationError, SMTPDataError, SMTPRecipientsRefused
from unittest.mock import patch
from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.test import Client, TestCase, override_settings
from django.urls import reverse

from .models import User
from .tokens import create_token, user_from_token


class PasswordResetTests(TestCase):
    email = "writer@example.com"
    old_password = "Original-writer-42!"
    new_password = "Revised-writer-51!"

    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(
            email=cls.email, display_name="Writer", password=cls.old_password,
        )

    def request_link(self, email):
        return self.client.post(reverse("accounts:password_reset"), {"email": email}, follow=True)

    def open_link(self):
        self.request_link(self.email)
        url = re.search(r"^https?://\S+", mail.outbox[-1].body, re.MULTILINE).group()
        path = urlsplit(url).path
        form = self.client.get(path, follow=True)
        self.assertContains(form, "Set a new password")
        self.assertEqual(form.headers["Referrer-Policy"], "strict-origin")
        return path, form.request["PATH_INFO"]

    def test_known_and_unknown_addresses_get_the_same_confirmation(self):
        known = self.request_link(self.email)
        self.assertRedirects(known, reverse("accounts:password_reset_sent"))
        self.assertContains(known, self.email)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.subject, "Reset your Dialogue editor password")
        self.assertEqual(message.to, [self.email])
        self.assertIn("Hi Writer,", message.body)
        self.assertIn("one hour", message.body)
        url = re.search(r"^http://testserver/accounts/reset/\S+", message.body, re.MULTILINE).group()
        self.assertEqual(len(message.alternatives), 1)
        self.assertIn(f'href="{url}"', message.alternatives[0].content)
        self.assertIn(url, message.alternatives[0].content)
        self.assertNotContains(known, url)

        unknown_email = "unknown@example.com"
        unknown = self.request_link(unknown_email)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(known.redirect_chain, unknown.redirect_chain)
        self.assertEqual(known.content, unknown.content.replace(unknown_email.encode(), self.email.encode()))

    def test_password_changes_once_and_other_signed_in_devices_stay_signed_in(self):
        other_device = create_token(self.user)
        original_url, form_url = self.open_link()
        result = self.client.post(form_url, {
            "new_password1": self.new_password, "new_password2": self.new_password,
        }, follow=True)
        self.assertRedirects(result, reverse("accounts:password_reset_complete"))
        self.assertNotIn(settings.JWT_COOKIE_NAME, self.client.cookies)
        self.assertNotIn("_auth_user_id", self.client.session)
        self.assertContains(result, "Password changed")
        self.assertEqual(user_from_token(other_device), self.user)

        login_url = reverse("accounts:login")
        self.assertContains(self.client.get(login_url), "Password changed. Log in with the new one.")
        self.assertNotContains(self.client.get(login_url), "Password changed. Log in with the new one.")
        for password, status in [(self.old_password, 401), (self.new_password, 200)]:
            with self.subTest(password_status=status):
                login = self.client.post(reverse("auth-login"), {"email": self.email, "password": password})
                self.assertEqual(login.status_code, status)
        self.assertContains(self.client.get(original_url), "This link has expired")

    def test_expired_and_altered_links_offer_a_new_link(self):
        issued = datetime(2026, 1, 1, 12)
        with patch.object(default_token_generator, "_now", return_value=issued):
            original_url, _ = self.open_link()
        for seconds in (1, 3599, 3600, 3601, 7200):
            with self.subTest(seconds=seconds), patch.object(default_token_generator, "_now", return_value=issued + timedelta(seconds=seconds)):
                response = self.client.get(original_url, follow=True)
                if seconds <= 3600:
                    self.assertContains(response, "Set a new password")
                else:
                    self.assertContains(response, "This link has expired")
                    self.assertContains(response, 'href="' + reverse("accounts:password_reset") + '"')
        self.assertContains(self.client.get(original_url.rstrip("/") + "x/"), "This link has expired")

    def test_reusing_current_password_still_consumes_the_reset_link(self):
        original_url, form_url = self.open_link()
        response = self.client.post(form_url, {
            "new_password1": self.old_password, "new_password2": self.old_password,
        }, follow=True)
        self.assertRedirects(response, reverse("accounts:password_reset_complete"))
        self.assertEqual(
            self.client.post(reverse("auth-login"), {"email": self.email, "password": self.old_password}).status_code,
            200,
        )
        self.assertContains(self.client.get(original_url), "This link has expired")

    def test_request_validates_email_without_sending_mail(self):
        for value, message in [("", "Enter your email address."), ("bad@", "Enter an email address like")]:
            with self.subTest(email=value):
                response = self.request_link(value)
                self.assertContains(response, message)
                self.assertIn("email", response.context["form"].errors)
                self.assertEqual(len(mail.outbox), 0)

    def test_smtp_refusal_keeps_confirmation_and_logs_only_the_error_code(self):
        unknown_email = "unknown@example.com"
        unknown = self.request_link(unknown_email)
        private = "private SMTP reply"
        errors = [
            SMTPDataError(550, private.encode()),
            SMTPAuthenticationError(535, private.encode()),
            SMTPRecipientsRefused({self.email: (553, private)}),
            TimeoutError(private),
        ]
        for error in errors:
            with self.subTest(error=type(error).__name__), patch("accounts.forms.send_mail", side_effect=error):
                with self.assertLogs("accounts.forms", "ERROR") as log:
                    known = self.request_link(self.email)
                expected_code = getattr(error, "smtp_code", "no SMTP code")
                self.assertIn(f"{type(error).__name__} ({expected_code})", log.output[0])
                self.assertNotIn(private, log.output[0])
                self.assertNotIn(self.email, log.output[0])
                self.assertEqual(known.redirect_chain, unknown.redirect_chain)
                self.assertEqual(known.content, unknown.content.replace(unknown_email.encode(), self.email.encode()))

    def test_open_forms_submitted_in_either_order_change_the_password_only_once(self):
        for order in ((0, 1), (1, 0)):
            with self.subTest(order=order):
                original_url, _ = self.open_link()
                clients = [Client(enforce_csrf_checks=True), Client(enforce_csrf_checks=True)]
                passwords = ["Café-Writer-83!", " A different chapter-92! "]
                forms = [client.get(original_url, secure=True, follow=True) for client in clients]
                for index in order:
                    form = forms[index]
                    origin = "https://testserver"
                    headers = {"HTTP_ORIGIN": origin} if index == 0 else {"HTTP_REFERER": origin + "/"}
                    result = clients[index].post(form.request["PATH_INFO"], {
                        "new_password1": passwords[index], "new_password2": passwords[index],
                        "csrfmiddlewaretoken": form.context["csrf_token"],
                    }, secure=True, follow=True, **headers)
                    expected = "Password changed" if index == order[0] else "This link has expired"
                    self.assertContains(result, expected)
                self.user.refresh_from_db()
                self.assertTrue(self.user.check_password(passwords[order[0]]))
                self.assertFalse(self.user.check_password(passwords[order[1]]))

    def test_submitted_passwords_stay_out_of_the_html_on_validation_errors(self):
        _, form_url = self.open_link()
        for first, second in (("first!sentinel83", "second*sentinel14"), ("aV4$", "aV4$")):
            with self.subTest(length=len(first)):
                response = self.client.post(form_url, {"new_password1": first, "new_password2": second})
                self.assertContains(response, "Set a new password")
                self.assertTrue(response.context["form"].errors)
                self.assertNotContains(response, first)
                self.assertNotContains(response, second)

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.dummy.EmailBackend")
    def test_unconfigured_delivery_reports_unavailability_for_every_address(self):
        for email in [self.email, "unknown@example.com"]:
            with self.subTest(email=email), self.assertLogs("accounts.password_reset", "ERROR") as log:
                response = self.request_link(email)
                self.assertContains(response, "Password reset email is unavailable right now.")
                self.assertIn("EMAIL_HOST", log.output[0])
                self.assertNotIn(email, log.output[0])
                self.assertNotIn("/accounts/reset/", log.output[0])

    def test_validation_errors_belong_to_the_corresponding_input(self):
        _, form_url = self.open_link()
        cases = [
            ("short", "short", "new_password1", "password_too_short"),
            ("password", "password", "new_password1", "password_too_common"),
            ("913580246", "913580246", "new_password1", "password_entirely_numeric"),
            (self.new_password, "Mismatch", "new_password2", "password_mismatch"),
        ]
        for first, second, field, code in cases:
            with self.subTest(error=code):
                response = self.client.post(form_url, {"new_password1": first, "new_password2": second})
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.context["form"].has_error(field, code))
                self.assertContains(response, f'id="id_{field}_error"')
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.old_password))
