from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.messages import get_messages
from django.db import connection
from django.test import Client, TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone

from accounts.tokens import create_token
from teams.models import Team, TeamMembership
from teams.services import NotAMember

from .models import NodePosition, Project
from .services import save_project
from .storage import ContentStoreError, InMemoryContentStore


VALID = '# A\nNarrator: Hello.\n* "Go" -> B\n# B\nNarrator: Goodbye.'


class ProjectPageTests(TestCase):
    @override_settings(CSRF_COOKIE_NAME="custom_project_csrf")
    def test_project_has_configured_csrf_cookie_and_login_url(self):
        response = self.client.get(self.project_url())
        self.assertContains(response, 'data-csrf-cookie="custom_project_csrf"')
        self.assertContains(response, f'data-login-url="{reverse("accounts:login")}"')

    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create_user(
            email="member@example.com", display_name="Member", password="member-river-window-947"
        )
        cls.team = Team.objects.create(name="Writing team")
        cls.other_team = Team.objects.create(name="Private other team")
        TeamMembership.objects.create(user=cls.user, team=cls.team)
        cls.project = Project.objects.create(team=cls.team, name="Our story")
        cls.other_project = Project.objects.create(team=cls.other_team, name="Secret project title")

    def setUp(self):
        self.client.cookies[settings.JWT_COOKIE_NAME] = create_token(self.user)

    def project_url(self, project=None):
        return reverse("pages:project", args=[(project or self.project).pk])

    def test_tutorial_exposes_only_the_practice_editor(self):
        response = self.client.get(reverse("pages:tutorial"))
        self.assertContains(response, "data-tutorial ")
        self.assertContains(response, f'data-user-id="{self.user.pk}"')
        for attr in ("data-sync-url", "data-continuity-url", "data-login-url"):
            self.assertContains(response, attr)
        for attr in ("data-save-url", "data-open-url", "data-export-url", "data-comments-url", 'id="save-button"'):
            self.assertNotContains(response, attr)

    def test_anonymous_home_and_project_redirect_and_login_returns_to_each(self):
        for url in ("/", self.project_url(), reverse("pages:tutorial")):
            with self.subTest(url=url):
                self.client.cookies.pop(settings.JWT_COOKIE_NAME)
                response = self.client.get(url)
                self.assertRedirects(response, f"/accounts/login/?next={url}")
                self.assertEqual(self.client.get(response.url).context["next"], url)
                response = self.client.post(reverse("auth-login"), {
                    "email": self.user.email, "password": "member-river-window-947",
                }, content_type="application/json")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(self.client.get(url).status_code, 200)

    @override_settings(JWT_LIFETIME_SECONDS=-1)
    def test_expired_cookie_redirects_to_login(self):
        self.client.cookies[settings.JWT_COOKIE_NAME] = create_token(self.user)
        url = self.project_url()
        self.assertRedirects(self.client.get(url), f"/accounts/login/?next={url}")

    def test_home_lists_only_member_teams_and_their_projects(self):
        second_team = Team.objects.create(name="Second writing team")
        TeamMembership.objects.create(user=self.user, team=second_team)
        response = self.client.get("/")
        self.assertContains(response, self.team.name)
        self.assertContains(response, second_team.name)
        self.assertContains(response, self.project.name)
        self.assertNotContains(response, self.other_team.name)
        self.assertNotContains(response, self.other_project.name)
        self.assertEqual(list(response.context["form"].fields["team"].queryset), [self.team, second_team])
        self.assertContains(response, f'href="/?team={self.team.pk}"')
        self.assertNotContains(response, f'href="/?team={self.other_team.pk}"')
        # A team's own page links to its members and shows how many there are.
        team_page = self.client.get(f"/?team={self.team.pk}")
        self.assertContains(team_page, f'href="{reverse("teams:detail", args=[self.team.pk])}"')
        self.assertContains(team_page, 'Members<span class="tab-count"><span class="visually-hidden">, </span>1</span>', html=False)

    def test_create_project_is_empty_and_writes_only_database(self):
        with patch("projects.storage.get_content_store") as store:
            response = self.client.post(reverse("pages:create"), {"name": "New story", "team": self.team.pk})
        project = Project.objects.get(name="New story")
        self.assertRedirects(response, self.project_url(project))
        self.assertEqual(project.revision, 1)
        self.assertEqual(project.head_commit_sha, "")
        self.assertEqual(project.github_path, f"teams/{self.team.pk}/projects/{project.pk}.md")
        self.assertFalse(NodePosition.objects.exists())
        store.assert_not_called()

    def test_create_rejects_another_team_without_writing_records(self):
        counts = (Project.objects.count(), Team.objects.count(), TeamMembership.objects.count())
        response = self.client.post(reverse("pages:create"), {"name": "Forbidden story", "team": self.other_team.pk})
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.context["form"].errors["team"])
        self.assertEqual(counts, (Project.objects.count(), Team.objects.count(), TeamMembership.objects.count()))
        self.assertFalse(NodePosition.objects.exists())

    def test_create_requires_post_and_nonblank_name(self):
        self.assertEqual(self.client.get(reverse("pages:create")).status_code, 405)
        response = self.client.post(reverse("pages:create"), {"name": "   ", "team": self.team.pk})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(Project.objects.count(), 2)

    def test_account_without_team_can_create_a_team_from_home(self):
        TeamMembership.objects.filter(user=self.user).delete()
        response = self.client.get("/")
        self.assertContains(response, "Create your first team")
        self.assertContains(response, f'action="{reverse("teams:create")}"')
        self.assertContains(response, "Create team")
        self.assertNotContains(response, "Create project")
        self.assertNotContains(response, reverse("admin:index"))

    def test_editor_navigation_and_recovery_controls(self):
        response = self.client.get(self.project_url())
        self.assertRegex(response.content.decode(), rf'<a id="back-to-projects"[^>]*href="{reverse("pages:home")}\?team={self.team.pk}"')
        self.assertContains(response, 'id="leave-dialog"')
        self.assertContains(response, "Save your changes before leaving?")
        self.assertContains(response, 'id="logout-form"')

        self.assertContains(response, f'<span class="visually-hidden">Team: </span>{self.team.name}</span>', html=False)
        self.assertContains(response, 'id="current-user"')
        self.assertContains(response, '<span class="visually-hidden">Signed in as </span>Member</span>')

        self.assertRegex(response.content.decode(), r'<section id="conflict-panel"[^>]*hidden')
        self.assertContains(response, "Copy my Markdown")
        self.assertContains(response, 'id="load-latest-dialog"')
        self.assertContains(response, "Your unsaved Markdown and node positions will be replaced")

    def test_nonmember_gets_403_without_project_name(self):
        response = self.client.get(self.project_url(self.other_project))
        self.assertContains(response, "Access denied", status_code=403)
        self.assertNotContains(response, self.other_project.name, status_code=403)
        self.assertNotContains(response, 'id="editor"', status_code=403)

    def test_unknown_project_is_404(self):
        self.assertEqual(self.client.get(reverse("pages:project", args=[uuid4()])).status_code, 404)

    def test_member_gets_empty_editor_without_reading_markdown(self):
        self.project.head_commit_sha = "a" * 40
        self.project.save()
        with patch("projects.storage.get_content_store") as store:
            response = self.client.get(self.project_url())
        self.assertTemplateUsed(response, "editor/index.html")
        self.assertContains(response, self.project.name)
        self.assertNotIn("markdown_source", response.context)
        self.assertRegex(response.content.decode(), r'<textarea[^>]*id="markdown-source"[^>]*></textarea>')
        self.assertNotContains(response, "Node_Merchant")
        self.assertContains(response, 'data-sync-url="/sync"')
        self.assertContains(response, 'data-continuity-url="/continuity"')
        self.assertContains(response, f'data-open-url="/api/v1/projects/{self.project.pk}"')
        self.assertContains(response, f'data-save-url="/api/v1/projects/{self.project.pk}/save"')
        self.assertContains(response, f'data-export-url="/api/v1/projects/{self.project.pk}/export"')
        self.assertContains(response, f'data-comments-url="/api/v1/projects/{self.project.pk}/comments"')
        self.assertContains(response, f'data-user-id="{self.user.pk}"')
        self.assertContains(response, 'id="export-button"')
        self.assertContains(response, 'id="export-dialog"')
        self.assertContains(response, 'data-revision="1"')
        self.assertNotContains(response, "Save draft")
        self.assertRegex(response.content.decode(), r'<textarea[^>]*id="markdown-source"[^>]*disabled')
        store.assert_not_called()


class SharedSyncTests(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.user = get_user_model().objects.create_user(email="writer@example.com", display_name="Writer")

    def sign_in(self):
        self.client.cookies[settings.JWT_COOKIE_NAME] = create_token(self.user)

    def test_anonymous_sync_is_json_401_even_without_csrf(self):
        response = self.client.post("/sync", {"markdown_source": VALID}, content_type="application/json")
        self.assertEqual(response.status_code, 401)
        self.assertFalse(response.json()["ok"])
        self.assertTrue(response.json()["diagnostics"])

    def test_admin_session_alone_cannot_sync(self):
        self.client.force_login(self.user)
        response = self.client.post("/sync", {"markdown_source": VALID}, content_type="application/json")
        self.assertEqual(response.status_code, 401)

    def test_authenticated_sync_without_csrf_is_json_403(self):
        self.sign_in()
        response = self.client.post("/sync", {"markdown_source": VALID}, content_type="application/json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(response.json()["ok"])
        self.assertTrue(response.json()["diagnostics"])

    def test_authenticated_sync_with_csrf_returns_graph(self):
        self.sign_in()
        self.client.get("/")
        token = self.client.cookies[settings.CSRF_COOKIE_NAME].value
        response = self.client.post("/sync", {"markdown_source": VALID}, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["ok"])
        self.assertEqual([node["id"] for node in response.json()["graph"]["nodes"]], ["A", "B"])
        self.assertEqual(response.json()["graph"]["edges"][0]["target"], "B")

    def test_anonymous_continuity_is_json_401_even_without_csrf(self):
        response = self.client.post("/continuity", {"markdown_source": VALID}, content_type="application/json")
        self.assertEqual(response.status_code, 401)
        self.assertFalse(response.json()["ok"])
        self.assertTrue(response.json()["diagnostics"])

    def test_authenticated_continuity_with_csrf_returns_status(self):
        self.sign_in()
        self.client.get("/")
        token = self.client.cookies[settings.CSRF_COOKIE_NAME].value
        response = self.client.post(
            "/continuity",
            {"markdown_source": '<!-- start: A -->\n<!-- end: B -->\n# A\n* "Go" -> B\n# B\nNarrator: End.\n'},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["continuity_status"], "clean")

    def test_form_csrf_failure_keeps_django_html_response(self):
        response = self.client.post(reverse("accounts:register"), {"email": self.user.email})
        self.assertContains(response, "CSRF verification failed", status_code=403)
        self.assertTrue(response["Content-Type"].startswith("text/html"))

    def test_json_accept_header_gets_json_csrf_failure(self):
        response = self.client.post(reverse("accounts:register"), {}, HTTP_ACCEPT="application/json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(response.json()["ok"])


class RenameAndDeletePageTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.user = users.create_user(email="member@example.com", display_name="Member")
        cls.outsider = users.create_user(email="outsider@example.com", display_name="Outsider")
        cls.team = Team.objects.create(name="Writing team")
        TeamMembership.objects.create(user=cls.user, team=cls.team)

    def setUp(self):
        self.store = InMemoryContentStore()
        patcher = patch("projects.pages.get_content_store", return_value=self.store)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.project = Project.objects.create(team=self.team, name="Our story")
        save_project(self.project, self.user, VALID, [{"id": "A", "position": {"x": 1, "y": 2}}], 1, self.store)
        self.project.refresh_from_db()
        self.sign_in(self.user)

    def sign_in(self, user, client=None):
        client = client or self.client
        client.cookies[settings.JWT_COOKIE_NAME] = create_token(user)
        return client

    def url(self, name, project=None):
        return reverse(f"pages:{name}", args=[project.pk if project else self.project.pk])

    def library(self):
        return f"/?team={self.team.pk}"

    def notes(self, response):
        return [(message.level_tag, message.message) for message in get_messages(response.wsgi_request)]

    def test_rename_changes_only_the_name(self):
        before = Project.objects.get(pk=self.project.pk)

        response = self.client.post(self.url("rename"), {"name": "  A new title  "})

        self.assertRedirects(response, self.library(), fetch_redirect_response=False)
        self.assertEqual(self.notes(response), [("success", "Renamed to A new title.")])
        project = Project.objects.get(pk=self.project.pk)
        self.assertEqual(project.name, "A new title")
        for field in ("revision", "head_commit_sha", "saved_at", "saved_by_id", "updated_at", "preview"):
            self.assertEqual(getattr(project, field), getattr(before, field), field)

    def test_rename_accepts_200_characters_and_rejects_blank_or_longer(self):
        cases = {
            "": "Enter a project name.",
            "   ": "Enter a project name.",
            "x" * 201: "A project name can have at most 200 characters.",
        }
        for name, error in cases.items():
            with self.subTest(name=name[:10]):
                response = self.client.post(self.url("rename"), {"name": name})
                self.assertRedirects(response, self.library(), fetch_redirect_response=False)
                # Unread messages from earlier posts stay queued; the newest is last.
                self.assertEqual(self.notes(response)[-1], ("error", error))
                self.assertEqual(Project.objects.get(pk=self.project.pk).name, "Our story")
        response = self.client.post(self.url("rename"), {})
        self.assertEqual(self.notes(response)[-1], ("error", "Enter a project name."))

        self.client.post(self.url("rename"), {"name": "y" * 200})
        self.assertEqual(Project.objects.get(pk=self.project.pk).name, "y" * 200)

    def test_rename_keeps_markup_as_text(self):
        response = self.client.post(self.url("rename"), {"name": "<b>Bold</b>"})

        self.assertEqual(Project.objects.get(pk=self.project.pk).name, "<b>Bold</b>")
        self.assertEqual(self.notes(response), [("success", "Renamed to <b>Bold</b>.")])

    def test_delete_removes_rows_and_commits_the_removal(self):
        with patch.object(self.store, "delete", wraps=self.store.delete) as delete:
            response = self.client.post(self.url("delete"))

        self.assertRedirects(response, self.library(), fetch_redirect_response=False)
        self.assertEqual(self.notes(response), [("success", "Deleted Our story.")])
        delete.assert_called_once_with(
            self.project.github_path,
            'docs(dialogue): delete "Our story" by Member',
            author={"name": "Member", "email": f"user-{self.user.pk}@dialogue.invalid"},
        )
        self.assertFalse(Project.objects.filter(pk=self.project.pk).exists())
        self.assertFalse(NodePosition.objects.filter(project_id=self.project.pk).exists())
        self.assertEqual(self.client.get(self.url("project")).status_code, 404)

    def test_store_failure_deletes_nothing_and_says_so(self):
        with (
            patch.object(self.store, "delete", side_effect=ContentStoreError("down")),
            self.assertLogs("projects.pages", "WARNING"),
        ):
            response = self.client.post(self.url("delete"))

        self.assertRedirects(response, self.library(), fetch_redirect_response=False)
        self.assertEqual(
            self.notes(response),
            [("error", "Could not delete Our story. Nothing was deleted. Try again later.")],
        )
        self.assertTrue(Project.objects.filter(pk=self.project.pk).exists())
        self.assertEqual(NodePosition.objects.filter(project_id=self.project.pk).count(), 1)
        self.assertEqual(self.store.read(self.project.github_path, self.project.head_commit_sha), VALID)

    def test_nonmember_gets_403_and_nothing_changes(self):
        self.sign_in(self.outsider)
        for name, data in (("rename", {"name": "Taken"}), ("delete", {})):
            with self.subTest(name=name), patch.object(self.store, "delete") as delete:
                response = self.client.post(self.url(name), data)
                self.assertContains(response, "Access denied", status_code=403)
                self.assertNotContains(response, "Our story", status_code=403)
                self.assertTemplateUsed(response, "projects/forbidden.html")
                delete.assert_not_called()
        self.assertEqual(Project.objects.get(pk=self.project.pk).name, "Our story")

    def test_member_removed_during_the_request_gets_403(self):
        with patch("projects.pages.services.rename_project", side_effect=NotAMember):
            self.assertEqual(self.client.post(self.url("rename"), {"name": "X"}).status_code, 403)
        with patch("projects.pages.services.delete_project", side_effect=NotAMember):
            self.assertEqual(self.client.post(self.url("delete")).status_code, 403)

    def test_unknown_project_is_404(self):
        missing = Project(pk=uuid4())
        for name in ("rename", "delete"):
            with self.subTest(name=name):
                self.assertEqual(self.client.post(self.url(name, missing), {"name": "X"}).status_code, 404)

    def test_signed_out_visitor_goes_to_login(self):
        self.client.cookies.pop(settings.JWT_COOKIE_NAME)
        for name in ("rename", "delete"):
            with self.subTest(name=name):
                url = self.url(name)
                response = self.client.post(url, {"name": "X"})
                self.assertRedirects(response, f"/accounts/login/?next={url}", fetch_redirect_response=False)
        self.assertEqual(Project.objects.get(pk=self.project.pk).name, "Our story")

    def test_changes_require_post_and_csrf(self):
        for name in ("rename", "delete"):
            with self.subTest(name=name):
                self.assertEqual(self.client.get(self.url(name)).status_code, 405)
        client = self.sign_in(self.user, Client(enforce_csrf_checks=True))
        for name in ("rename", "delete"):
            with self.subTest(name=name):
                self.assertEqual(client.post(self.url(name), {"name": "Forged"}).status_code, 403)
        self.assertEqual(Project.objects.get(pk=self.project.pk).name, "Our story")


class WorkspacePageTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.user = users.create_user(email="member@example.com", display_name="Member")
        cls.other = users.create_user(email="other@example.com", display_name="Other")
        cls.first = Team.objects.create(name="First team")
        cls.second = Team.objects.create(name="Second team")
        cls.hidden = Team.objects.create(name="Hidden team")
        for team in (cls.first, cls.second):
            TeamMembership.objects.create(user=cls.user, team=team)
        TeamMembership.objects.create(user=cls.other, team=cls.hidden)
        now = timezone.now()
        cls.first_saved = Project.objects.create(
            team=cls.first, name="Merchant quest", saved_at=now, saved_by=cls.user
        )
        cls.first_draft = Project.objects.create(team=cls.first, name="Merchant draft")
        cls.second_saved = Project.objects.create(
            team=cls.second, name="Blacksmith quest", saved_at=now - timedelta(hours=1),
            saved_by=cls.other,
        )
        cls.hidden_project = Project.objects.create(
            team=cls.hidden, name="Hidden merchant quest", saved_at=now, saved_by=cls.other
        )

    def setUp(self):
        self.client.cookies[settings.JWT_COOKIE_NAME] = create_token(self.user)

    def names(self, response):
        return [card["name"] for card in response.context["cards"]]

    def assert_hidden_team_not_shown(self, response, status_code=200):
        self.assertNotContains(response, "Hidden team", status_code=status_code)
        self.assertNotContains(response, "Hidden merchant quest", status_code=status_code)

    def test_home_shows_the_first_team_by_default(self):
        response = self.client.get("/")

        self.assertEqual(response.context["mode"], "team")
        self.assertEqual(response.context["team"], self.first)
        self.assertEqual(self.names(response), ["Merchant quest", "Merchant draft"])
        self.assertEqual(response.context["sidebar_team_id"], self.first.pk)
        self.assertEqual(response.context["sidebar_section"], "projects")
        self.assertEqual(response.context["form"]["team"].value(), self.first.pk)
        self.assertIsNone(response.context["team_form"].instance.pk)
        self.assertContains(response, f'href="{reverse("pages:project", args=[self.first_saved.pk])}"')
        self.assert_hidden_team_not_shown(response)

    def test_team_parameter_selects_one_of_the_users_teams(self):
        response = self.client.get(f"/?team={self.second.pk}")

        self.assertEqual(response.context["team"], self.second)
        self.assertEqual(self.names(response), ["Blacksmith quest"])
        self.assertEqual(response.context["form"]["team"].value(), self.second.pk)
        self.assertContains(response, '<h1 class="truncate" title="Second team">Second team</h1>', html=False)

    def test_other_or_malformed_team_ids_fall_back_to_the_first_team(self):
        for team_id in (self.hidden.pk, 999999, "abc", "", "-1", "99999999999999999999", "²"):
            with self.subTest(team_id=team_id):
                response = self.client.get("/", {"team": team_id})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.context["team"], self.first)
                self.assert_hidden_team_not_shown(response)

    def test_user_without_teams_sees_mode_none(self):
        TeamMembership.objects.filter(user=self.user).delete()

        response = self.client.get(f"/?team={self.hidden.pk}")

        self.assertEqual(response.context["mode"], "none")
        self.assertIsNone(response.context["team"])
        self.assertIsNone(response.context["form"])
        self.assertEqual(response.context["cards"], [])
        self.assert_hidden_team_not_shown(response)

    def test_failed_create_keeps_the_bound_form_and_the_posted_team(self):
        response = self.client.post(reverse("pages:create"), {"name": " ", "team": self.second.pk})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.context["team"], self.second)
        form = response.context["form"]
        self.assertTrue(form.is_bound)
        self.assertTrue(form.errors["name"])
        self.assertContains(response, "data-open-on-load", status_code=400)

    def test_failed_team_create_keeps_the_bound_team_form(self):
        response = self.client.post(f"{reverse('teams:create')}?team={self.second.pk}", {"team-name": ""})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.context["team"], self.second)
        self.assertTrue(response.context["team_form"].errors)
        self.assertContains(response, "Enter a team name.", status_code=400)

    def test_recent_lists_saved_projects_across_the_users_teams(self):
        response = self.client.get(reverse("pages:recent"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context["mode"], "recent")
        self.assertEqual(response.context["sidebar_section"], "recent")
        self.assertIsNone(response.context["sidebar_team_id"])
        self.assertEqual(self.names(response), ["Merchant quest", "Blacksmith quest"])
        self.assertEqual(
            [card["team_name"] for card in response.context["cards"]], ["First team", "Second team"]
        )
        self.assert_hidden_team_not_shown(response)

    def test_search_matches_every_word_within_the_users_teams_saved_first(self):
        response = self.client.get(reverse("pages:search"), {"q": "  QUEST merch "})

        self.assertEqual(response.context["mode"], "search")
        self.assertEqual(response.context["sidebar_section"], "search")
        self.assertEqual(response.context["query"], "QUEST merch")
        self.assertEqual(self.names(response), ["Merchant quest"])
        self.assertEqual(response.context["cards"][0]["team_name"], "First team")
        self.assert_hidden_team_not_shown(response)

        merchants = self.client.get(reverse("pages:search"), {"q": "merchant"})
        self.assertEqual(self.names(merchants), ["Merchant quest", "Merchant draft"])

    def test_empty_search_has_no_cards(self):
        for params in ({}, {"q": "   "}):
            with self.subTest(params=params):
                response = self.client.get(reverse("pages:search"), params)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.context["mode"], "search")
                self.assertEqual(response.context["cards"], [])

    def test_search_returns_at_most_60(self):
        Project.objects.bulk_create(
            Project(team=self.second, name=f"Bulk {i:02d}", github_path=f"bulk/{i}.md")
            for i in range(65)
        )

        response = self.client.get(reverse("pages:search"), {"q": "bulk"})

        self.assertEqual(len(response.context["cards"]), 60)

    def test_names_and_query_are_escaped(self):
        Project.objects.create(team=self.first, name='<script>alert("p")</script>')
        self.first.name = "<b>Team</b>"
        self.first.save()

        for url in ("/", f"{reverse('pages:search')}?q=%3Cscript%3E"):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertNotContains(response, '<script>alert("p")</script>')
                self.assertContains(response, "&lt;script&gt;alert(")
                self.assertNotContains(response, "<b>Team</b>")
                self.assertContains(response, "&lt;b&gt;Team&lt;/b&gt;")

    def test_query_count_does_not_grow_with_projects_or_teams(self):
        def count(url):
            with CaptureQueriesContext(connection) as queries:
                self.assertEqual(self.client.get(url).status_code, 200)
            return len(queries)

        urls = ("/", reverse("pages:recent"), f"{reverse('pages:search')}?q=quest")
        before = [count(url) for url in urls]
        for i in range(10):
            team = Team.objects.create(name=f"Extra {i}")
            TeamMembership.objects.create(user=self.user, team=team)
            for team_id in (team.pk, self.first.pk):
                Project.objects.create(
                    team_id=team_id, name=f"Extra quest {i}-{team_id}",
                    saved_at=timezone.now(), saved_by=self.user,
                )
        self.assertEqual([count(url) for url in urls], before)

    def test_workspace_pages_require_sign_in_and_get(self):
        for url in ("/", reverse("pages:recent"), reverse("pages:search")):
            with self.subTest(url=url):
                self.assertEqual(self.client.post(url).status_code, 405)
        self.client.cookies.pop(settings.JWT_COOKIE_NAME)
        for url in (reverse("pages:recent"), reverse("pages:search")):
            with self.subTest(url=url):
                self.assertRedirects(self.client.get(url), f"/accounts/login/?next={url}", fetch_redirect_response=False)
