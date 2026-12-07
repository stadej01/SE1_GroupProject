from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.messages import get_messages
from django.test import Client, TestCase
from django.urls import reverse

from accounts.tokens import create_token
from projects.models import Project

from . import services
from .models import Team, TeamMembership

PASSWORD = "team-river-window-947"


def make_user(email, name):
    return get_user_model().objects.create_user(email=email, display_name=name, password=PASSWORD)


class TeamPageTestCase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.ada = make_user("ada@example.com", "Ada")
        cls.ben = make_user("ben@example.com", "Ben")
        cls.cy = make_user("cy@example.com", "Cy")
        cls.team = Team.objects.create(name="Writers")
        TeamMembership.objects.create(team=cls.team, user=cls.ada)
        TeamMembership.objects.create(team=cls.team, user=cls.ben)
        cls.project = Project.objects.create(team=cls.team, name="Shared story")

    def sign_in(self, user, client=None):
        client = client or self.client
        client.cookies[settings.JWT_COOKIE_NAME] = create_token(user)
        return client

    def members(self, team=None):
        return set((team or self.team).memberships.values_list("user__email", flat=True))

    def url(self, name, *args):
        return reverse(f"teams:{name}", args=args)


class CreateTeamTests(TeamPageTestCase):
    def test_creates_team_with_creator_as_only_member_and_shows_it_on_home(self):
        self.sign_in(self.cy)
        response = self.client.post(self.url("create"), {"team-name": "  Night shift  "})
        team = Team.objects.get(name="Night shift")
        self.assertRedirects(response, f"/?team={team.pk}", fetch_redirect_response=False)
        self.assertEqual(self.members(team), {"cy@example.com"})
        home = self.client.get(response.url)
        self.assertContains(home, "Created Night shift.")
        self.assertContains(home, '<h1 class="truncate" title="Night shift">Night shift</h1>', html=False)
        self.assertContains(home, 'Members<span class="tab-count"><span class="visually-hidden">, </span>1</span>', html=False)

    def test_blank_name_shows_error_and_creates_nothing(self):
        self.sign_in(self.cy)
        counts = (Team.objects.count(), TeamMembership.objects.count())
        for name in ("", "   "):
            with self.subTest(name=repr(name)):
                response = self.client.post(self.url("create"), {"team-name": name})
                self.assertContains(response, "Enter a team name.", status_code=400)
                self.assertEqual(counts, (Team.objects.count(), TeamMembership.objects.count()))

    def test_too_long_name_is_rejected(self):
        self.sign_in(self.cy)
        response = self.client.post(self.url("create"), {"team-name": "x" * 201})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Team.objects.filter(name="x" * 201).exists())

    def test_team_and_membership_are_created_together(self):
        failure = RuntimeError("membership write failed")
        with patch.object(TeamMembership.objects, "create", side_effect=failure), \
                self.assertRaises(RuntimeError):
            services.create_team(self.cy, "Half made")
        self.assertFalse(Team.objects.filter(name="Half made").exists())

    def test_requires_sign_in_and_post(self):
        response = self.client.post(self.url("create"), {"team-name": "Anonymous"})
        self.assertEqual(response.status_code, 302)
        self.assertFalse(Team.objects.filter(name="Anonymous").exists())
        self.sign_in(self.cy)
        self.assertEqual(self.client.get(self.url("create")).status_code, 405)


class TeamPageViewTests(TeamPageTestCase):
    def test_member_sees_name_members_emails_and_own_account(self):
        self.sign_in(self.ada)
        response = self.client.get(self.url("detail", self.team.pk))
        self.assertContains(response, '<h1 class="truncate" title="Writers">Writers</h1>', html=False)
        self.assertContains(response, 'aria-current="page">Members<', html=False)
        self.assertContains(response, f'href="/?team={self.team.pk}" title="Writers" aria-current="true"', html=False)
        for text in ("Ada", "ada@example.com", "Ben", "ben@example.com", "Members (2)"):
            self.assertContains(response, text)
        self.assertContains(response, '<span class="member-name truncate" title="Ada">Ada</span><span class="badge you">You</span>', html=False)
        self.assertNotContains(response, '<span class="member-name truncate" title="Ben">Ben</span><span class="badge you">')
        self.assertContains(response, f'action="{self.url("leave", self.team.pk)}"')
        self.assertContains(response, f'action="{self.url("remove-member", self.team.pk, self.ben.pk)}"')
        self.assertNotContains(response, f'action="{self.url("remove-member", self.team.pk, self.ada.pk)}"')
        self.assertContains(response, 'href="/?team=%d"' % self.team.pk)

    def test_suggestions_only_include_active_colleagues_outside_this_team(self):
        self.sign_in(self.ada)
        outsider = make_user("outside@example.com", "Other")
        inactive = make_user("inactive@example.com", "Inactive")
        inactive.is_active = False
        inactive.save(update_fields=["is_active"])
        for name in ("First", "Second"):
            shared = Team.objects.create(name=name)
            for user in (self.ada, self.ben, self.cy, inactive):
                TeamMembership.objects.create(team=shared, user=user)
        another = Team.objects.create(name="Elsewhere")
        TeamMembership.objects.create(team=another, user=outsider)
        response = self.client.get(self.url("detail", self.team.pk))
        self.assertEqual(list(response.context["suggestions"]), [self.cy])
        self.assertNotContains(response, outsider.email)
        self.assertNotContains(response, inactive.email)

    def test_confirmation_names_the_person_team_and_projects(self):
        self.sign_in(self.ada)
        response = self.client.get(self.url("detail", self.team.pk))
        self.assertContains(response, 'data-confirm-title="Remove Ben?"')
        self.assertContains(response, 'data-confirm-body="ben@example.com will lose access to Writers and its 1 project.')
        self.assertContains(response, 'data-confirm-title="Leave Writers?"')

    def test_only_member_sees_disabled_leave_with_reason(self):
        solo = Team.objects.create(name="Solo")
        TeamMembership.objects.create(team=solo, user=self.cy)
        self.sign_in(self.cy)
        response = self.client.get(self.url("detail", solo.pk))
        self.assertRegex(response.content.decode(), r'<button class="btn btn-sm btn-danger-quiet" type="submit" disabled aria-describedby="last-member-note">Leave team</button>')
        self.assertContains(response, "A team needs at least one member.")

    def test_names_are_escaped(self):
        self.team.name = '<script>alert("x")</script>'
        self.team.save()
        self.sign_in(self.ada)
        response = self.client.get(self.url("detail", self.team.pk))
        self.assertNotContains(response, '<script>alert("x")</script>')
        self.assertContains(response, "&lt;script&gt;")

    def test_signed_out_visitor_goes_to_login(self):
        url = self.url("detail", self.team.pk)
        self.assertRedirects(self.client.get(url), f"/accounts/login/?next={url}", fetch_redirect_response=False)

    def test_unknown_team_is_404(self):
        self.sign_in(self.ada)
        self.assertEqual(self.client.get(self.url("detail", 999999)).status_code, 404)


class AddMemberTests(TeamPageTestCase):
    def test_member_adds_registered_user_who_then_sees_team_and_projects(self):
        self.sign_in(self.ben)
        response = self.client.post(self.url("add-member", self.team.pk), {"email": "  CY@Example.com "})
        self.assertRedirects(response, self.url("detail", self.team.pk), fetch_redirect_response=False)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com", "cy@example.com"})
        self.assertContains(self.client.get(response.url), "Added Cy.")
        cy = self.sign_in(self.cy, Client())
        home = cy.get("/")
        self.assertContains(home, "Writers")
        self.assertContains(home, "Shared story")
        self.assertEqual(cy.get(reverse("project-detail", args=[self.project.pk])).status_code, 200)

    def test_unregistered_email_shows_error_and_adds_nobody(self):
        self.sign_in(self.ada)
        response = self.client.post(self.url("add-member", self.team.pk), {"email": "nobody@example.com"})
        self.assertContains(response, "No account uses nobody@example.com.", status_code=400)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_existing_member_shows_error_and_keeps_one_membership(self):
        self.sign_in(self.ada)
        response = self.client.post(self.url("add-member", self.team.pk), {"email": "BEN@example.com"})
        self.assertContains(response, "Ben is already a member of this team.", status_code=400)
        self.assertEqual(self.team.memberships.filter(user=self.ben).count(), 1)

    def test_invalid_or_blank_email_is_rejected(self):
        self.sign_in(self.ada)
        for email in ("", "not-an-email"):
            with self.subTest(email=email):
                response = self.client.post(self.url("add-member", self.team.pk), {"email": email})
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_inactive_account_counts_as_unregistered(self):
        self.cy.is_active = False
        self.cy.save()
        self.sign_in(self.ada)
        response = self.client.post(self.url("add-member", self.team.pk), {"email": "cy@example.com"})
        self.assertContains(response, "No account uses cy@example.com.", status_code=400)


class RemoveAndLeaveTests(TeamPageTestCase):
    def test_any_member_removes_another_who_loses_access(self):
        self.sign_in(self.ben)
        response = self.client.post(self.url("remove-member", self.team.pk, self.ada.pk))
        self.assertRedirects(response, self.url("detail", self.team.pk))
        self.assertEqual(self.members(), {"ben@example.com"})
        ada = self.sign_in(self.ada, Client(enforce_csrf_checks=False))
        self.assertNotContains(ada.get("/"), "Writers")
        self.assertEqual(ada.get(self.url("detail", self.team.pk)).status_code, 403)
        self.assertEqual(ada.get(reverse("pages:project", args=[self.project.pk])).status_code, 403)
        self.assertEqual(ada.get(reverse("project-detail", args=[self.project.pk])).status_code, 403)
        save = ada.put(reverse("project-save", args=[self.project.pk]), {
            "markdown_source": "# A\nNarrator: hi.", "layout_data": {"nodes": []}, "base_revision": 1,
        }, content_type="application/json")
        self.assertEqual(save.status_code, 403)
        self.project.refresh_from_db()
        self.assertEqual(self.project.revision, 1)

    def test_member_leaves_and_returns_home_without_the_team(self):
        self.sign_in(self.ada)
        response = self.client.post(self.url("leave", self.team.pk))
        self.assertRedirects(response, reverse("pages:home"), fetch_redirect_response=False)
        home = self.client.get("/")
        self.assertContains(home, "You left Writers.")
        self.assertNotContains(home, "Shared story")
        self.assertEqual(self.members(), {"ben@example.com"})

    def test_removing_yourself_through_remove_is_leaving(self):
        self.sign_in(self.ada)
        response = self.client.post(self.url("remove-member", self.team.pk, self.ada.pk))
        self.assertRedirects(response, reverse("pages:home"), fetch_redirect_response=False)
        self.assertEqual(self.members(), {"ben@example.com"})

    def test_last_member_cannot_leave_or_be_removed(self):
        TeamMembership.objects.filter(user=self.ben).delete()
        self.sign_in(self.ada)
        for url in (self.url("leave", self.team.pk), self.url("remove-member", self.team.pk, self.ada.pk)):
            with self.subTest(url=url):
                response = self.client.post(url)
                self.assertContains(response, "You are the only member, so you cannot leave this team.", status_code=409)
                self.assertEqual(self.members(), {"ada@example.com"})

    def test_removing_someone_already_gone_reports_it(self):
        self.sign_in(self.ada)
        response = self.client.post(self.url("remove-member", self.team.pk, self.cy.pk))
        self.assertContains(response, "That person is no longer a member of this team.", status_code=409)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_after_mutual_removal_one_member_remains(self):
        services.remove_member(self.ada, self.team.pk, self.ben.pk)
        with self.assertRaises(services.NotAMember):
            services.remove_member(self.ben, self.team.pk, self.ada.pk)
        self.assertEqual(self.members(), {"ada@example.com"})

    def test_removals_require_post(self):
        self.sign_in(self.ada)
        for url in (self.url("leave", self.team.pk), self.url("remove-member", self.team.pk, self.ben.pk),
                    self.url("add-member", self.team.pk)):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 405)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})


class NonMemberTests(TeamPageTestCase):
    def test_nonmember_gets_403_on_page_and_every_change(self):
        self.sign_in(self.cy)
        before = self.members()
        page = self.client.get(self.url("detail", self.team.pk))
        self.assertContains(page, "You are not a member of this team.", status_code=403)
        self.assertNotContains(page, "ada@example.com", status_code=403)
        self.assertNotContains(page, "Writers", status_code=403)
        requests = [
            (self.url("add-member", self.team.pk), {"email": "cy@example.com"}),
            (self.url("add-member", self.team.pk), {"email": "nobody@example.com"}),
            (self.url("remove-member", self.team.pk, self.ada.pk), {}),
            (self.url("leave", self.team.pk), {}),
        ]
        for url, data in requests:
            with self.subTest(url=url, data=data):
                response = self.client.post(url, data)
                self.assertEqual(response.status_code, 403)
                self.assertNotContains(response, "ada@example.com", status_code=403)
        self.assertEqual(self.members(), before)

    def test_changes_without_csrf_token_are_refused(self):
        client = self.sign_in(self.ada, Client(enforce_csrf_checks=True))
        response = client.post(self.url("remove-member", self.team.pk, self.ben.pk))
        self.assertEqual(response.status_code, 403)
        response = client.post(self.url("create"), {"team-name": "Forged"})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})
        self.assertFalse(Team.objects.filter(name="Forged").exists())


class PeopleSearchTests(TeamPageTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.dee = make_user("dee@example.com", "Dee")
        cls.bold = make_user("bold@example.com", "<b>Bold</b>")
        cls.studio = Team.objects.create(name="Studio")
        for user in (cls.ada, cls.dee, cls.bold):
            TeamMembership.objects.create(team=cls.studio, user=user)

    def search(self, q=None, team=None):
        data = {} if q is None else {"q": q}
        return self.client.get(self.url("people", (team or self.team).pk), data)

    def people(self, q=None, team=None):
        response = self.search(q, team)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/json")
        return response.json()["people"]

    def test_lists_co_members_of_any_team_and_marks_this_teams_members(self):
        self.sign_in(self.ada)

        people = self.people()

        self.assertEqual(people, [
            {"id": self.bold.pk, "display_name": "<b>Bold</b>", "email": "bold@example.com", "member": False},
            {"id": self.ben.pk, "display_name": "Ben", "email": "ben@example.com", "member": True},
            {"id": self.dee.pk, "display_name": "Dee", "email": "dee@example.com", "member": False},
        ])

    def test_matches_name_or_email_ignoring_case_and_never_self(self):
        self.sign_in(self.ada)

        self.assertEqual([p["display_name"] for p in self.people("DEE")], ["Dee"])
        self.assertEqual([p["display_name"] for p in self.people("ben@exa")], ["Ben"])
        self.assertEqual(self.people("ada"), [])
        self.assertEqual(self.people("ada@example.com"), [])
        self.assertEqual(self.people("nobody"), [])

    def test_strangers_appear_only_for_their_complete_email(self):
        self.sign_in(self.ada)

        self.assertEqual(self.people("cy"), [])
        self.assertEqual(self.people("cy@example.co"), [])
        self.assertEqual(self.people("  CY@example.com "), [
            {"id": self.cy.pk, "display_name": "Cy", "email": "cy@example.com", "member": False},
        ])

    def test_inactive_people_are_never_listed(self):
        for user in (self.dee, self.cy):
            user.is_active = False
            user.save()
        self.sign_in(self.ada)

        self.assertEqual(self.people("dee"), [])
        self.assertEqual(self.people("cy@example.com"), [])

    def test_at_most_eight_people_with_an_exact_email_first(self):
        # Every writer's email contains "cy@example.com", so the exact match competes with them.
        for i in range(10):
            TeamMembership.objects.create(
                team=self.studio, user=make_user(f"writer{i}.cy@example.com", f"Writer {i}")
            )
        self.sign_in(self.ada)

        self.assertEqual(len(self.people()), 8)
        self.assertEqual(
            [p["display_name"] for p in self.people("writer")],
            [f"Writer {i}" for i in range(8)],
        )
        self.assertEqual(
            [p["display_name"] for p in self.people("cy@example.com")],
            ["Cy", *[f"Writer {i}" for i in range(7)]],
        )

    def test_nonmember_gets_403_json_and_unknown_team_404(self):
        self.sign_in(self.cy)

        response = self.search("ada")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {"detail": "You are not a member of this team."})
        self.assertNotContains(response, "ada@example.com", status_code=403)
        self.assertEqual(self.client.get(self.url("people", 999999)).status_code, 404)

    def test_signed_out_visitor_goes_to_login(self):
        url = self.url("people", self.team.pk)
        self.assertRedirects(self.client.get(url), f"/accounts/login/?next={url}", fetch_redirect_response=False)

    def test_requires_get(self):
        self.sign_in(self.ada)
        self.assertEqual(self.client.post(self.url("people", self.team.pk)).status_code, 405)


class AddSeveralMembersTests(TeamPageTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.dee = make_user("dee@example.com", "Dee")
        cls.eve = make_user("eve@example.com", "Eve")

    def setUp(self):
        self.sign_in(self.ada)

    def add(self, data, client=None):
        return (client or self.client).post(self.url("add-member", self.team.pk), data)

    def success_message(self, response):
        self.assertRedirects(response, self.url("detail", self.team.pk), fetch_redirect_response=False)
        return [message.message for message in get_messages(response.wsgi_request)]

    def test_one_value_with_commas_semicolons_and_spaces_adds_everyone(self):
        response = self.add({"email": "cy@example.com, DEE@example.com;\n eve@example.com"})

        self.assertEqual(self.success_message(response), ["Added Cy, Dee, and Eve."])
        self.assertEqual(self.members(), {
            "ada@example.com", "ben@example.com", "cy@example.com", "dee@example.com", "eve@example.com",
        })

    def test_repeated_fields_add_everyone(self):
        response = self.add({"email": ["cy@example.com", "dee@example.com"]})

        self.assertEqual(self.success_message(response), ["Added Cy and Dee."])
        self.assertEqual(len(self.members()), 4)

    def test_duplicates_count_once(self):
        response = self.add({"email": ["cy@example.com, CY@example.com", " cy@example.com "]})

        self.assertEqual(self.success_message(response), ["Added Cy."])
        self.assertEqual(self.team.memberships.filter(user=self.cy).count(), 1)

    def test_one_bad_email_adds_nobody_and_each_problem_is_named(self):
        response = self.add({"email": "cy@example.com, nobody@example.com, ben@example.com, dee@example.com"})

        self.assertContains(response, "No account uses nobody@example.com.", status_code=400)
        self.assertContains(response, "Ben is already a member of this team.", status_code=400)
        self.assertNotContains(response, "No account uses cy@example.com.", status_code=400)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_invalid_emails_are_named_and_nobody_is_added(self):
        response = self.add({"email": "cy@example.com, not-an-email, also@bad@"})

        self.assertContains(response, "not-an-email is not a valid email address.", status_code=400)
        self.assertContains(response, "also@bad@ is not a valid email address.", status_code=400)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_at_most_twenty_at_a_time(self):
        users = [make_user(f"new{i}@example.com", f"New {i}") for i in range(21)]
        emails = [user.email for user in users]

        response = self.add({"email": ", ".join(emails)})
        self.assertContains(response, "Add at most 20 people at a time.", status_code=400)
        self.assertEqual(len(self.members()), 2)

        response = self.add({"email": ", ".join(emails[:20])})
        self.assertRedirects(response, self.url("detail", self.team.pk), fetch_redirect_response=False)
        self.assertEqual(len(self.members()), 22)

    def test_nonmember_gets_403_and_nobody_is_added(self):
        self.sign_in(self.cy)

        response = self.add({"email": "dee@example.com, eve@example.com"})

        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_requires_csrf_token(self):
        client = self.sign_in(self.ada, Client(enforce_csrf_checks=True))

        response = self.add({"email": "dee@example.com, eve@example.com"}, client)

        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_service_is_all_or_nothing(self):
        with self.assertRaises(services.AddMembersRefused) as refused:
            services.add_members(self.ada, self.team.pk, ["dee@example.com", "ghost@example.com"])
        [problem] = refused.exception.problems
        self.assertIsInstance(problem, services.UnknownEmail)
        self.assertEqual(problem.email, "ghost@example.com")
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

        added = services.add_members(self.ada, self.team.pk, ["EVE@example.com", "dee@example.com"])
        self.assertEqual(added, [self.eve, self.dee])
        with self.assertRaises(services.NotAMember):
            services.add_members(self.cy, self.team.pk, ["cy@example.com"])

    def test_single_add_member_service_keeps_its_errors(self):
        membership = services.add_member(self.ada, self.team.pk, " Dee@Example.com ")
        self.assertEqual(membership.user, self.dee)
        with self.assertRaises(services.AlreadyMember):
            services.add_member(self.ada, self.team.pk, "dee@example.com")
        for email in ("ghost@example.com", "  "):
            with self.subTest(email=email), self.assertRaises(services.UnknownEmail):
                services.add_member(self.ada, self.team.pk, email)

    def test_failed_add_shows_each_submitted_email_again(self):
        response = self.add({"email": ["dee@example.com, nobody@example.com", "<b>x</b>"]})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.context["form"]["email"].value(),
            ["dee@example.com", "nobody@example.com", "<b>x</b>"],
        )
        for email in ("dee@example.com", "nobody@example.com"):
            self.assertContains(response, f'<input type="hidden" name="email" value="{email}">', status_code=400)
        self.assertNotContains(response, "<b>x</b>", status_code=400)
        self.assertEqual(self.members(), {"ada@example.com", "ben@example.com"})

    def test_team_pages_send_people_back_to_the_team_on_home(self):
        response = self.client.post(self.url("create"), {"team-name": "Night shift"})
        team = Team.objects.get(name="Night shift")
        self.assertRedirects(response, f"/?team={team.pk}", fetch_redirect_response=False)
        detail = self.client.get(self.url("detail", self.team.pk))
        self.assertEqual(detail.context["home_url"], f"/?team={self.team.pk}")
