import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.conf import settings
from .models import Draft
from .assets import frontend_assets


VALID = '# A\nNarrator: Hello.\n* "Go" -> B\n# B\nNarrator: Goodbye.'

# These tests cover the local demo editor, whose routes are in config.urls.
# The shared test settings route "/" to the project pages instead.
@override_settings(ROOT_URLCONF="config.urls")
class EditorTests(TestCase):
    @override_settings(CSRF_COOKIE_NAME="custom_demo_csrf")
    def test_editor_uses_configured_csrf_cookie_without_project_login_url(self):
        response = self.client.get(reverse("editor:index"))
        self.assertContains(response, 'data-csrf-cookie="custom_demo_csrf"')
        self.assertNotContains(response, 'data-login-url=')

    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        
        response = self.client.get(reverse("editor:index"))
        self.assertEqual(response.status_code, 200)
        # Retrieve the CSRF token for authenticated requests.
        self.token = self.client.cookies[settings.CSRF_COOKIE_NAME].value

    def post_sync(self, source, **options):
        return self.client.post(reverse("editor:sync"), {"markdown_source": source, **options},
            content_type="application/json", HTTP_X_CSRFTOKEN=self.token)

    def post_continuity(self, source):
        return self.client.post(reverse("editor:continuity"), {"markdown_source": source},
            content_type="application/json", HTTP_X_CSRFTOKEN=self.token)

    def save_draft(self, source, revision=0):
        return self.client.put(reverse("editor:save"),
            {"markdown_source": source, "revision": revision}, content_type="application/json",
            HTTP_X_CSRFTOKEN=self.token)

    def test_django_template_and_built_assets(self):
        response = self.client.get(reverse("editor:index"))
        self.assertTemplateUsed(response, "editor/index.html")
        self.assertContains(response, 'id="markdown-source"')
        assets = frontend_assets()
        if assets:
            self.assertContains(response, f'src="{assets["script"]}"')
        else:
            self.assertContains(response, "Frontend assets are missing")
        self.assertNotContains(response, "localhost:5173")
        self.assertContains(response, 'data-sync-url="/sync"')
        self.assertContains(response, 'data-save-url="/save"')

    def test_demo_keeps_save_draft_without_project_navigation(self):
        response = self.client.get(reverse("editor:index"))
        self.assertContains(response, ">Save draft</button>")
        self.assertContains(response, '<h1 class="crumb-project truncate">Dialogue editor</h1>')
        self.assertNotContains(response, 'id="back-to-projects"')
        self.assertNotContains(response, 'id="leave-dialog"')
        self.assertNotContains(response, 'id="logout-form"')

    def test_missing_manifest_or_script_shows_build_hint(self):
        with TemporaryDirectory() as directory:
            manifest = Path(directory) / "manifest.json"
            manifest.write_text(json.dumps({"src/main.tsx": {"file": "assets/missing.js"}}))
            for files in ([None], [str(manifest), None]):
                with self.subTest(files=files), patch("editor.assets.finders.find", side_effect=files):
                    response = self.client.get(reverse("editor:index"))
                self.assertContains(response, "Frontend assets are missing")
                self.assertNotContains(response, 'type="module"')

    def test_sync_returns_valid_graph_without_saving(self):
        original = Draft.objects.get().markdown_source
        result = self.post_sync(VALID)
        self.assertEqual(result.status_code, 200)
        graph = result.json()["graph"]
        self.assertEqual([node["id"] for node in graph["nodes"]], ["A", "B"])
        self.assertEqual(graph["edges"][0]["target"], "B")
        self.assertEqual(Draft.objects.get().markdown_source, original)

    def test_sync_only_builds_playtest_data_for_an_explicit_request(self):
        with patch("editor.views.build_playtest", return_value={}) as build:
            plain = self.post_sync(VALID).json()
            self.assertEqual(set(plain), {"ok", "graph", "diagnostics"})
            self.assertEqual(self.post_sync(VALID, include_playtest=False).json(), plain)
            build.assert_not_called()
        requested = self.post_sync(VALID, include_playtest=True).json()
        self.assertTrue(requested.pop("playtest")["nodes"])
        self.assertEqual(requested, plain)

    def test_sync_playtest_retains_order_scope_typed_values_and_choice_effects(self):
        source = "\n".join([
            "<!-- start: Shop -->", "[var: global integer coins = +05]", "# Shop",
            '[var: local string item = "map"]', "Seller: Hello.", "[set: coins = coins + 1]",
            "[if coins > 10] <<jump: Exit>>", '* [if coins >= 5] "Buy" -> Exit',
            "[effect: coins -= 5]", "# Exit", "Seller: Goodbye.",
        ])
        body = self.post_sync(source, include_playtest=True).json()
        data = body["playtest"]
        self.assertEqual(body["graph"]["start_nodes"], ["Shop"])
        self.assertEqual([(v["initial_value"], v["source_line"]) for v in data["variables"]], [(5, 2), ("map", 4)])
        self.assertEqual(data["variables"][1]["node_id"], "Shop")
        shop = data["nodes"][0]
        self.assertEqual([(i["type"], i["source_line"]) for i in shop["sequence"]],
                         [("dialogue", 5), ("mutation", 6), ("jump", 7)])
        self.assertEqual(shop["choices"], [{
            "text": "Buy", "target": "Exit", "condition": "coins >= 5", "source_line": 8,
            "effects": [{"var": "coins", "op": "subtract", "value": 5, "source_line": 9}],
        }])

    def test_playtest_uses_the_same_scoped_declarations_that_validate_choice_effects(self):
        source = '\n'.join([
            '<!-- start: Shop -->', '[var: global string coins = "old"]', '[var: global integer coins = 8]',
            '# Shop', '[var: local boolean coins = false]', '[var: local integer coins = 3]',
            '* "Pay locally" -> Exit', '[effect: coins -= 1]',
            '# Exit', '* "Pay globally" -> Shop', '[effect: coins -= 1]',
        ])
        response = self.post_sync(source, include_playtest=True)
        self.assertEqual(response.status_code, 200)
        values = [(v.get("node_id"), v["name"], v["initial_value"]) for v in response.json()["playtest"]["variables"]]
        self.assertEqual(values, [(None, "coins", 8), ("Shop", "coins", 3)])
        for scope, initial in [("local", "3"), ("global", "8")]:
            invalid = source.replace(f"{scope} integer coins = {initial}", f"{scope} boolean coins = false")
            with self.subTest(scope=scope):
                response = self.post_sync(invalid, include_playtest=True)
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("playtest", response.json())

    def test_playtest_reports_each_broken_choice_and_jump_without_starting(self):
        source = '<!-- start: A -->\n# A\n* "Buy" -> Misspelled\n<<jump: Also_missing>>'
        result = self.post_sync(source, include_playtest=True)
        self.assertEqual(self.post_sync(source).json(), result.json())
        self.assertEqual(result.status_code, 422)
        self.assertNotIn("playtest", result.json())
        issues = {d["line"]: d for d in result.json()["diagnostics"]}
        self.assertEqual((issues[3]["node_id"], issues[3]["choice_text"], issues[3]["target"]),
                         ("A", "Buy", "Misspelled"))
        self.assertEqual((issues[4]["transition_kind"], issues[4]["target"]), ("jump", "Also_missing"))

    def test_new_demo_has_declared_variables_and_opening_an_existing_draft_preserves_its_text(self):
        script = Draft.objects.get().markdown_source
        parsed = self.post_sync(script, include_playtest=True).json()["playtest"]
        values = {v["name"]: v["initial_value"] for v in parsed["variables"]}
        self.assertEqual(values, {"gold": 70, "talk_count": 0, "visited_merchant": False, "has_stolen_amulet": False})
        legacy = '# Legacy\nWriter: My original draft.'
        self.assertEqual(self.save_draft(legacy).status_code, 200)
        self.assertEqual(self.client.get("/").context["markdown_source"], legacy)

    def test_continuity_endpoint_reports_missing_destination_without_blocking_result(self):
        result = self.post_continuity('<!-- start: A -->\n# A\n* "Go" -> Missing\n')

        self.assertEqual(result.status_code, 200)
        payload = result.json()
        self.assertEqual(payload["continuity_status"], "issues")
        self.assertTrue(any(
            issue["node_id"] == "A" and "Missing" in issue["message"]
            for issue in payload["issues"]
        ))

    def test_continuity_endpoint_returns_clean_status(self):
        source = '<!-- start: A -->\n<!-- end: B -->\n# A\n* "Go" -> B\n# B\nNarrator: End.\n'

        self.assertEqual(self.post_continuity(source).json()["continuity_status"], "clean")

    def test_continuity_endpoint_reports_unmarked_terminal_node(self):
        source = '<!-- start: A -->\n# A\n* "Go" -> B\n# B\nNarrator: End.\n'

        payload = self.post_continuity(source).json()
        self.assertEqual(payload["continuity_status"], "issues")
        self.assertTrue(any(
            issue["node_id"] == "B" and "not marked as an end node" in issue["message"]
            for issue in payload["issues"]
        ))

    def test_all_invalid_inputs_return_diagnostics_without_graph(self):
        for source in ["", "# A\n???", "# A\n# A", '# A\n* "Go" -> Missing']:
            with self.subTest(source=source):
                response = self.post_sync(source)
                self.assertEqual(response.status_code, 422)
                self.assertNotIn("graph", response.json())
                self.assertNotIn("nodes", response.json())
                self.assertTrue(response.json()["diagnostics"])

    def test_invalid_draft_saves_exactly_and_reloads(self):
        source = '# A\r\nTHIS IS NOT VALID\n'
        self.assertEqual(self.save_draft(source).status_code, 200)
        self.assertEqual(Draft.objects.get().markdown_source, source)
        self.assertEqual(self.client.get("/").context["markdown_source"], source)
        self.assertEqual(self.post_sync(source).status_code, 422)

    def test_empty_draft_is_saved(self):
        self.assertEqual(self.save_draft("").status_code, 200)
        self.assertEqual(Draft.objects.get().markdown_source, "")

    def test_two_tabs_cannot_overwrite_newer_save(self):
        self.assertEqual(self.save_draft("first").json()["revision"], 1)
        self.assertEqual(self.save_draft("stale", 0).status_code, 409)
        self.assertEqual(Draft.objects.get().markdown_source, "first")
        self.assertEqual(self.save_draft("second", 1).status_code, 200)

    def test_drafts_are_isolated_by_session(self):
        self.save_draft("private draft")
        other = Client()
        response = other.get("/")
        self.assertNotEqual(response.context["markdown_source"], "private draft")
        self.assertEqual(Draft.objects.count(), 2)

    def test_csrf_required_on_sync_and_save(self):
        for url, method in [("/sync", self.client.post), ("/save", self.client.put)]:
            response = method(url, {"markdown_source": VALID, "revision": 0}, content_type="application/json")
            self.assertEqual(response.status_code, 403)
            self.assertFalse(response.json()["ok"])

    def test_payload_shape_and_malformed_json(self):
        for body in ["{", "[]", "null", '{"markdown_source": 123}']:
            response = self.client.post("/sync", body, content_type="application/json", HTTP_X_CSRFTOKEN=self.token)
            self.assertEqual(response.status_code, 400)

    def test_content_type_and_size_limits(self):
        response = self.client.post("/sync", VALID, content_type="text/plain", HTTP_X_CSRFTOKEN=self.token)
        self.assertEqual(response.status_code, 415)
        self.assertEqual(self.post_sync("x" * 200_001).status_code, 413)

    def test_unpaired_surrogates_are_reported_instead_of_crashing(self):
        self.assertEqual(self.post_sync("# A\nNarrator: \ud800").status_code, 400)

    def test_wrong_methods(self):
        self.assertEqual(self.client.get("/sync").status_code, 405)
        self.assertEqual(self.client.get("/save").status_code, 405)

    def test_textarea_cannot_be_closed_by_saved_markdown(self):
        source = '</textarea><script>window.injected=true</script>'
        self.save_draft(source)
        response = self.client.get("/")
        self.assertNotContains(response, source)
        self.assertContains(response, "&lt;/textarea&gt;&lt;script&gt;")
