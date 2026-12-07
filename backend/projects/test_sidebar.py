from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from accounts.tokens import create_token
from teams.models import Team, TeamMembership

from .models import Project


class SidebarTests(TestCase):
    """The team sidebar on the workspace pages."""

    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.ada = User.objects.create_user(email="ada@example.test", password="x", display_name="Ada Writer")
        cls.ben = User.objects.create_user(email="ben@example.test", password="x", display_name="Ben")
        cls.cy = User.objects.create_user(email="cy@example.test", password="x", display_name="Cy")
        cls.shared = Team.objects.create(name="Shared <b>team</b>")
        for user in (cls.ada, cls.ben, cls.cy):
            TeamMembership.objects.create(team=cls.shared, user=user)
        cls.other = Team.objects.create(name="Not Ada's")
        TeamMembership.objects.create(team=cls.other, user=cls.ben)
        Project.objects.create(team=cls.shared, name="One")
        Project.objects.create(team=cls.shared, name="Two")

    def setUp(self):
        self.client.cookies[settings.JWT_COOKIE_NAME] = create_token(self.ada)

    def test_counts_include_every_member_and_project(self):
        response = self.client.get(reverse("teams:detail", args=[self.shared.pk]))
        # The sidebar row counts projects; the team's tabs count projects and members.
        self.assertContains(response, '<span class="visually-hidden">, </span>2<span class="visually-hidden"> projects</span>')
        self.assertContains(response, 'Projects<span class="tab-count"><span class="visually-hidden">, </span>2</span>')
        self.assertContains(response, 'Members<span class="tab-count"><span class="visually-hidden">, </span>3</span>')
        home = self.client.get(reverse("pages:home"), {"team": self.shared.pk})
        self.assertContains(home, 'Members<span class="tab-count"><span class="visually-hidden">, </span>3</span>')

    def test_lists_only_the_users_teams_and_escapes_names(self):
        response = self.client.get(reverse("pages:home"))
        self.assertContains(response, "Shared &lt;b&gt;team&lt;/b&gt;")
        self.assertNotContains(response, "Shared <b>team</b>")
        self.assertNotContains(response, "Not Ada")

    def test_teams_are_one_row_each_without_sub_items(self):
        response = self.client.get(reverse("teams:detail", args=[self.shared.pk]))
        sidebar = response.content.decode().split('<nav class="sidebar"', 1)[1].split("</nav>", 1)[0]
        self.assertEqual(sidebar.count('class="nav-item nav-team"'), 1)
        self.assertNotIn("Members", sidebar)
        self.assertNotIn(">Projects<", sidebar)

    def test_current_team_and_tab_are_marked(self):
        detail = self.client.get(reverse("teams:detail", args=[self.shared.pk]))
        home_url = f'href="/?team={self.shared.pk}"'
        self.assertContains(detail, f'{home_url} title="Shared &lt;b&gt;team&lt;/b&gt;" aria-current="true"')
        self.assertContains(detail, f'href="/teams/{self.shared.pk}/" aria-current="page">Members')
        self.assertContains(detail, f'<a class="team-tab" {home_url}>Projects')

        home = self.client.get(reverse("pages:home"), {"team": self.shared.pk})
        self.assertContains(home, f'<a class="team-tab" {home_url} aria-current="page">Projects')
        self.assertContains(home, f'<a class="team-tab" href="/teams/{self.shared.pk}/">Members')

        recent = self.client.get(reverse("pages:recent"))
        self.assertContains(recent, 'href="/recent/" aria-current="page"')
        self.assertNotContains(recent, 'aria-current="true"')
        self.assertNotContains(recent, "team-tabs")
