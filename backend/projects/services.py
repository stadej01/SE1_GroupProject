"""Project Services: open, save, rename, and delete projects."""

import unicodedata

from django.db import transaction
from django.utils import timezone

from teams.models import TeamMembership
from teams.services import NotAMember

from .models import NodePosition, Project
from .preview import build_preview

MAX_NAME_LENGTH = Project._meta.get_field("name").max_length


class StaleRevision(Exception):
    """The save was based on an older revision than the stored one."""

    def __init__(self, current_revision):
        super().__init__(f"The project is at revision {current_revision}.")
        self.current_revision = current_revision


class InvalidProjectName(ValueError):
    """The new name is blank or too long. The message says which."""


def read_markdown(project, store):
    if not project.head_commit_sha:
        return ""
    return store.read(project.github_path, project.head_commit_sha)


def read_project_snapshot(project):
    """Read the saved version and positions while holding the Project lock."""
    with transaction.atomic():
        project = Project.objects.select_for_update().get(pk=project.pk)
        positions = list(project.positions.order_by("node_id"))
    return project, positions


def _single_line(text):
    """Line breaks and control characters become spaces, for commit text only."""
    spaced = "".join(
        " " if unicodedata.category(character) in ("Cc", "Zl", "Zp") else character
        for character in text
    )
    return " ".join(spaced.split())


def _saver_name(user):
    """The display name as Git accepts it; a name Git would empty falls back."""
    name = _single_line(user.display_name).replace("<", "").replace(">", "").strip()
    return name if name.strip(".,:;'\"\\ ") else f"user-{user.pk}"


def _commit_name(project):
    return _single_line(project.name).replace("\\", "\\\\").replace('"', '\\"')


def commit_message(project, user):
    action = "update" if project.head_commit_sha else "create"
    return (
        f'docs(dialogue): {action} "{_commit_name(project)}" '
        f"r{project.revision + 1} by {_saver_name(user)}"
    )


def delete_message(project, user):
    return f'docs(dialogue): delete "{_commit_name(project)}" by {_saver_name(user)}'


def commit_author(user):
    """Who saved the content. The address is an identifier and receives no mail."""
    return {"name": _saver_name(user), "email": f"user-{user.pk}@dialogue.invalid"}


def save_project(project, user, markdown, nodes, base_revision, store):
    """Save Markdown and node positions as the project's next revision.

    The project row stays locked for the whole save, so the revision check,
    the Markdown write, and the database update cannot interleave with another
    save. Markdown is written only when it differs from the saved version.
    """
    with transaction.atomic():
        project = Project.objects.select_for_update().get(pk=project.pk)
        if project.revision != base_revision:
            raise StaleRevision(project.revision)

        changed = markdown != read_markdown(project, store)
        if changed:
            project.head_commit_sha = store.write(
                project.github_path,
                markdown,
                commit_message(project, user),
                author=commit_author(user),
            )

        for node in nodes:
            NodePosition.objects.update_or_create(
                project=project,
                node_id=node["id"],
                defaults={"x": node["position"]["x"], "y": node["position"]["y"]},
            )
        # Positions after this save: the submitted ones and the stored rest.
        positions = {
            node_id: (x, y)
            for node_id, x, y in project.positions.values_list("node_id", "x", "y")
        }
        preview = build_preview(markdown, positions)
        if preview is not None:
            project.preview = preview
        project.saved_at = timezone.now()
        project.saved_by = user
        project.revision += 1
        project.save(
            update_fields=[
                "head_commit_sha", "revision", "updated_at", "saved_at", "saved_by", "preview",
            ]
        )
    return project


def _locked_member_project(actor, project_id):
    """Lock the project and confirm the actor is on its team. Call inside a transaction."""
    project = Project.objects.select_for_update().get(pk=project_id)
    if not TeamMembership.objects.filter(team_id=project.team_id, user=actor).exists():
        raise NotAMember()
    return project


def rename_project(actor, project_id, name):
    """Change only the name: no new revision, no commit, and the save time stays."""
    with transaction.atomic():
        project = _locked_member_project(actor, project_id)
        name = name.strip()
        if not name:
            raise InvalidProjectName("Enter a project name.")
        if len(name) > MAX_NAME_LENGTH:
            raise InvalidProjectName(
                f"A project name can have at most {MAX_NAME_LENGTH} characters."
            )
        project.name = name
        project.save(update_fields=["name"])
    return project


def delete_project(actor, project_id, store):
    """Commit the removal of the project's file, then delete its rows.

    Earlier commits keep the file's history. When the store fails, nothing is
    deleted. Returns the deleted project, whose name and team stay readable.
    """
    with transaction.atomic():
        project = _locked_member_project(actor, project_id)
        if project.head_commit_sha:
            store.delete(
                project.github_path,
                delete_message(project, actor),
                author=commit_author(actor),
            )
        project.delete()
    return project
