"""A delete and a save of one project at the same moment, on real PostgreSQL.

SQLite cannot hold row locks between connections, so these tests skip there.
Run them with config.settings_postgres_test; its docstring has the command.
"""

import threading
import time
from unittest import mock, skipUnless

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TransactionTestCase
from django.urls import reverse
from rest_framework.test import APIClient

from teams.models import Team, TeamMembership
from teams.test_concurrency import PAUSE_SECONDS, ROUNDS, run_together

from . import services
from .models import NodePosition, Project
from .storage import InMemoryContentStore

MARKDOWN = "# A\nNarrator: Hello.\n"
CHANGED = "# A\nNarrator: Changed.\n"
NODES = [{"id": "A", "position": {"x": 10, "y": 20}}]


@skipUnless(connection.vendor == "postgresql", "Needs PostgreSQL row locks.")
class DeleteAndSaveConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(email="ada@example.com", display_name="Ada")
        self.team = Team.objects.create(name="Writers")
        TeamMembership.objects.create(team=self.team, user=self.user)
        self.store = InMemoryContentStore()
        self.saving, self.deleting = threading.Event(), threading.Event()
        original_preview, original_delete = services.build_preview, self.store.delete

        # Each side holds the project lock long enough for the other to start and wait.
        def slow_preview(*args):
            self.saving.set()
            time.sleep(PAUSE_SECONDS)
            return original_preview(*args)

        def slow_delete(*args, **kwargs):
            self.deleting.set()
            time.sleep(PAUSE_SECONDS)
            return original_delete(*args, **kwargs)

        for patcher in (
            mock.patch("projects.views.get_content_store", return_value=self.store),
            mock.patch.object(services, "build_preview", slow_preview),
            mock.patch.object(self.store, "delete", side_effect=slow_delete),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def client_for_user(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client

    def stored_paths(self):
        return {path for path, _ in self.store._versions.values()}

    def saved_project(self, name):
        project = Project.objects.create(team=self.team, name=name)
        services.save_project(project, self.user, MARKDOWN, NODES, 1, self.store)
        self.saving.clear()
        return project

    def save(self, project):
        return self.client_for_user().put(
            reverse("project-save", args=[project.pk]),
            {"markdown_source": CHANGED, "layout_data": {"nodes": NODES}, "base_revision": 2},
            format="json",
        )

    def delete(self, project):
        return self.client_for_user().delete(reverse("project-detail", args=[project.pk]))

    def in_order(self, first, second, holding):
        """Start ``first``, wait until it holds the project lock, then start ``second``."""
        results = [None, None]

        def run(index, call):
            try:
                results[index] = call()
            finally:
                connection.close()

        threads = [threading.Thread(target=run, args=(0, first))]
        threads[0].start()
        self.assertTrue(holding.wait(10))
        threads.append(threading.Thread(target=run, args=(1, second)))
        threads[1].start()
        for thread in threads:
            thread.join(timeout=30)
        return results

    def assert_gone(self, project):
        self.assertFalse(Project.objects.filter(pk=project.pk).exists())
        self.assertFalse(NodePosition.objects.filter(project_id=project.pk).exists())
        self.assertNotIn(project.github_path, self.stored_paths())

    def test_save_holding_the_lock_finishes_then_delete_removes_it(self):
        project = self.saved_project("Saved first")

        save, delete = self.in_order(
            lambda: self.save(project), lambda: self.delete(project), self.saving
        )

        self.assertEqual((save.status_code, delete.status_code), (200, 200))
        self.assertEqual(save.json()["revision"], 3)
        self.assert_gone(project)

    def test_delete_holding_the_lock_makes_the_waiting_save_404(self):
        project = self.saved_project("Deleted first")

        delete, save = self.in_order(
            lambda: self.delete(project), lambda: self.save(project), self.deleting
        )

        self.assertEqual((delete.status_code, save.status_code), (200, 404))
        self.assertNotIn(CHANGED, [content for _, content in self.store._versions.values()])
        self.assert_gone(project)

    def test_delete_and_save_together_end_consistent(self):
        for round_number in range(ROUNDS):
            project = self.saved_project(f"Story {round_number}")

            save, delete = run_together(lambda: self.save(project), lambda: self.delete(project))

            self.assertEqual(delete.status_code, 200, delete)
            self.assertIn(save.status_code, (200, 404), save)
            # Either saved then deleted, or deleted and the save found nothing.
            self.assert_gone(project)
