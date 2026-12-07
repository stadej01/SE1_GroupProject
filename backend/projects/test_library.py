from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from teams.models import Team, TeamMembership

from .library import recent_cards, search_cards, team_cards
from .preview import build_preview

MARKDOWN = '# A\nNarrator: Hello.\n* "Go" -> B\n# B\nNarrator: Bye.\n'


class LibraryTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.ada = users.create_user(email="ada@example.com", display_name="Ada")
        cls.ben = users.create_user(email="ben@example.com", display_name="Ben")
        cls.team = Team.objects.create(name="Writers")
        cls.studio = Team.objects.create(name="Studio")
        cls.private = Team.objects.create(name="Private")
        for team in (cls.team, cls.studio):
            TeamMembership.objects.create(team=team, user=cls.ada)
        TeamMembership.objects.create(team=cls.team, user=cls.ben)
        TeamMembership.objects.create(team=cls.private, user=cls.ben)
        cls.now = timezone.now()

    def project(self, team, name, minutes_ago=None, saved_by=None, preview=None):
        saved_at = None if minutes_ago is None else self.now - timedelta(minutes=minutes_ago)
        return team.projects.create(
            name=name, saved_at=saved_at, saved_by=saved_by, preview=preview or {}
        )

    def test_team_cards_are_last_saved_first_then_never_saved_by_name(self):
        preview = build_preview(MARKDOWN, {"A": (0, 0), "B": (360, 0)})
        older = self.project(self.team, "Older", 30, self.ben, preview)
        newer = self.project(self.team, "Newer", 5, self.ada, preview)
        self.project(self.team, "Zebra")
        self.project(self.team, "Apple")

        with self.assertNumQueries(1):
            cards = team_cards(self.team, self.ada)

        self.assertEqual([card["name"] for card in cards], ["Newer", "Older", "Apple", "Zebra"])
        first = cards[0]
        self.assertEqual(
            {key: first[key] for key in first if key != "thumbnail"},
            {
                "id": newer.pk, "name": "Newer", "revision": 1, "saved_at": newer.saved_at,
                "saved_by_name": "Ada", "saved_by_you": True, "node_count": 2,
            },
        )
        self.assertEqual(len(first["thumbnail"]["nodes"]), 2)
        self.assertEqual(cards[1]["id"], older.pk)
        self.assertEqual(cards[1]["saved_by_name"], "Ben")
        self.assertFalse(cards[1]["saved_by_you"])
        never = cards[2]
        self.assertIsNone(never["saved_at"])
        self.assertIsNone(never["saved_by_name"])
        self.assertFalse(never["saved_by_you"])
        self.assertEqual(never["node_count"], 0)
        self.assertIsNone(never["thumbnail"])

    def test_a_project_without_preview_data_shows_no_thumbnail(self):
        """Older code on the same database inserts projects with no preview at all."""
        from django.db import connection

        project = self.project(self.team, "Old code")
        with connection.cursor() as cursor:
            cursor.execute("UPDATE projects_project SET preview = NULL WHERE id = %s", [project.pk.hex if connection.vendor == "sqlite" else project.pk])
            self.assertEqual(cursor.rowcount, 1)
        project.refresh_from_db()
        self.assertIsNone(project.preview)
        card = next(card for card in team_cards(self.team, self.ada) if card["name"] == "Old code")
        self.assertIsNone(card["thumbnail"])
        self.assertEqual(card["node_count"], 0)

    def test_deleted_saver_has_no_name(self):
        gone = get_user_model().objects.create_user(email="gone@example.com", display_name="Gone")
        TeamMembership.objects.create(team=self.team, user=gone)
        project = self.project(self.team, "Orphan", 1, gone)

        gone.delete()

        [card] = team_cards(self.team, self.ada)
        self.assertEqual(card["id"], project.pk)
        self.assertIsNotNone(card["saved_at"])
        self.assertIsNone(card["saved_by_name"])
        self.assertFalse(card["saved_by_you"])

    def test_team_cards_are_empty_for_someone_off_the_team(self):
        self.project(self.private, "Secret", 1, self.ben)

        self.assertEqual(team_cards(self.private, self.ada), [])

    def test_recent_cards_cross_teams_hold_only_saved_projects_newest_first(self):
        self.project(self.team, "Writers old", 50, self.ben)
        self.project(self.studio, "Studio new", 1, self.ada)
        self.project(self.team, "Writers mid", 10, self.ada)
        self.project(self.team, "Never saved")
        self.project(self.private, "Not Ada's", 0, self.ben)

        with self.assertNumQueries(1):
            cards = recent_cards(self.ada)

        self.assertEqual(
            [(card["name"], card["team_id"], card["team_name"]) for card in cards],
            [
                ("Studio new", self.studio.pk, "Studio"),
                ("Writers mid", self.team.pk, "Writers"),
                ("Writers old", self.team.pk, "Writers"),
            ],
        )
        self.assertEqual([card["saved_by_you"] for card in cards], [True, True, False])

    def test_recent_cards_respect_the_limit(self):
        for minutes in range(15):
            self.project(self.team, f"Story {minutes:02d}", minutes, self.ada)

        self.assertEqual(len(recent_cards(self.ada)), 12)
        self.assertEqual(
            [card["name"] for card in recent_cards(self.ada, limit=3)],
            ["Story 00", "Story 01", "Story 02"],
        )

    def test_search_cards_need_every_word_and_stay_on_the_users_teams(self):
        self.project(self.team, "Merchant Quest", 5, self.ben)
        self.project(self.studio, "merchant draft")
        self.project(self.studio, "Old merchant quest", 50, self.ada)
        self.project(self.private, "Merchant quest elsewhere", 1, self.ben)

        with self.assertNumQueries(1):
            cards = search_cards(self.ada, "quest MERCHANT")

        self.assertEqual(
            [(card["name"], card["team_name"]) for card in cards],
            [("Merchant Quest", "Writers"), ("Old merchant quest", "Studio")],
        )
        self.assertEqual(
            [card["name"] for card in search_cards(self.ada, "merchant", limit=2)],
            ["Merchant Quest", "Old merchant quest"],
        )
        self.assertEqual(search_cards(self.ada, "  "), [])
        self.assertEqual(search_cards(self.ada, "merchant " + "x" * 300), [])
