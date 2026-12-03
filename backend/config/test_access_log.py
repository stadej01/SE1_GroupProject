from datetime import timedelta
from importlib.util import find_spec
from itertools import product
from types import SimpleNamespace
from unittest import skipUnless

from django.test import SimpleTestCase
from django.utils.http import urlsafe_base64_encode


@skipUnless(find_spec("gunicorn"), "Install backend/requirements-deploy.txt to test the hosted access log.")
class PasswordResetAccessLogTests(SimpleTestCase):
    def test_combined_log_redacts_reset_links_in_the_request_and_referrer(self):
        from gunicorn.config import Config
        from .access_log import AccessLogger

        config = Config()
        config.set("accesslog", "-")
        logger = AccessLogger(config)
        response = SimpleNamespace(status="200 OK", sent=17, headers=[])
        for pk, request_is_reset, referrer_is_reset in product((1, 97, 8123, 123456789), (False, True), (False, True)):
            with self.subTest(pk=pk, request_is_reset=request_is_reset, referrer_is_reset=referrer_is_reset):
                uid = urlsafe_base64_encode(str(pk).encode())
                token = f"test-only-{pk}-reset-token"
                reset = f"/accounts/reset/{uid}/{token}/"
                normal = f"/projects/{pk}/"
                path = reset if request_is_reset else normal
                referrer = "https://example.test" + (reset if referrer_is_reset else "/accounts/login/")
                environ = {
                    "REQUEST_METHOD": "GET", "RAW_URI": path + "?view=editor", "PATH_INFO": path,
                    "QUERY_STRING": "view=editor", "SERVER_PROTOCOL": "HTTP/1.1", "HTTP_REFERER": referrer,
                }
                with self.assertLogs(logger.access_log, level="INFO") as captured:
                    logger.access(response, [], environ, timedelta(milliseconds=1))
                self.assertEqual(len(captured.records), 1)
                line = captured.records[0].getMessage()
                self.assertNotIn(token, line)
                self.assertNotIn(f"/accounts/reset/{uid}/", line)
                expected_path = "/accounts/reset/[redacted]/" if request_is_reset else normal + "?view=editor"
                expected_referrer = "[redacted]" if referrer_is_reset else referrer
                self.assertIn(f'"GET {expected_path} HTTP/1.1" 200 17 "{expected_referrer}"', line)
