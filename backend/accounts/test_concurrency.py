import re
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch
from urllib.parse import urlsplit

from django.core import mail
from django.db import connection
from django.test import Client, TransactionTestCase
from django.urls import reverse

from .forms import NewPasswordForm
from .models import User


@skipUnless(connection.vendor == "postgresql", "Checks independent PostgreSQL transactions.")
class ConcurrentPasswordResetTests(TransactionTestCase):
    def test_only_one_validated_submission_can_consume_the_link(self):
        original_password = "Original-Database-61!"
        user = User.objects.create_user(email="parallel@example.com", display_name="Writer", password=original_password)
        for passwords in ((original_password, original_password), ("Scene-A-83!", "Scene-B-91!")):
            with self.subTest(same_password=passwords[0] == passwords[1]):
                self.client.post(reverse("accounts:password_reset"), {"email": user.email}, secure=True)
                link = urlsplit(re.search(r"^https?://\S+", mail.outbox[-1].body, re.MULTILINE).group()).path
                clients = [Client(enforce_csrf_checks=True), Client(enforce_csrf_checks=True)]
                forms = [client.get(link, secure=True, follow=True) for client in clients]
                gate = Barrier(2, timeout=10)
                database_sessions = set()
                save = NewPasswordForm.save

                def save_together(form, commit):
                    updated = save(form, commit=commit)
                    with connection.cursor() as cursor:
                        cursor.execute("SELECT pg_backend_pid()")
                        database_sessions.add(cursor.fetchone()[0])
                    gate.wait()
                    return updated

                def submit(index):
                    try:
                        form = forms[index]
                        return clients[index].post(form.request["PATH_INFO"], {
                            "new_password1": passwords[index], "new_password2": passwords[index],
                            "csrfmiddlewaretoken": form.context["csrf_token"],
                        }, secure=True, HTTP_ORIGIN="https://testserver")
                    finally:
                        connection.close()

                with patch.object(NewPasswordForm, "save", save_together), ThreadPoolExecutor(max_workers=2) as executor:
                    results = list(executor.map(submit, range(2)))
                self.assertEqual(len(database_sessions), 2)
                self.assertCountEqual([result.status_code for result in results], [200, 302])
                winner = next(index for index, result in enumerate(results) if result.status_code == 302)
                self.assertEqual(results[winner].url, reverse("accounts:password_reset_complete"))
                self.assertContains(results[1 - winner], "This link has expired")
                user.refresh_from_db()
                self.assertTrue(user.check_password(passwords[winner]))
                self.assertContains(self.client.get(link), "This link has expired")
