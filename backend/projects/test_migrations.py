from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase

BEFORE = [("projects", "0002_comment")]
AFTER = [("projects", "0003_project_saved_at_saved_by_preview")]


class SaveRecordMigrationTests(TransactionTestCase):
    def migrate(self, targets):
        executor = MigrationExecutor(connection)
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_existing_projects_start_unsaved_with_an_empty_preview(self):
        old = self.migrate(BEFORE)
        team = old.get_model("teams", "Team").objects.create(name="Writers")
        project = old.get_model("projects", "Project").objects.create(
            team=team, name="Old story", github_path="teams/1/projects/old.md",
            head_commit_sha="a" * 40, revision=4,
        )

        new = self.migrate(AFTER)

        migrated = new.get_model("projects", "Project").objects.get(pk=project.pk)
        self.assertEqual((migrated.name, migrated.revision), ("Old story", 4))
        self.assertEqual(migrated.head_commit_sha, "a" * 40)
        self.assertIsNone(migrated.saved_at)
        self.assertIsNone(migrated.saved_by_id)
        self.assertEqual(migrated.preview, {})
