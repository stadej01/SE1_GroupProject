"""Project cards for the home page. Each list takes one query."""

from django.db.models import F

from .models import Project
from .preview import thumbnail

MAX_QUERY_LENGTH = Project._meta.get_field("name").max_length


def _card(project, user):
    preview = project.preview if isinstance(project.preview, dict) else {}
    saver = project.saved_by if project.saved_at is not None else None
    return {
        "id": project.pk,
        "name": project.name,
        "revision": project.revision,
        "saved_at": project.saved_at,
        "saved_by_name": saver.display_name if saver is not None else None,
        "saved_by_you": saver is not None and saver.pk == user.pk,
        "node_count": preview.get("node_count", len(preview.get("nodes") or [])),
        "thumbnail": thumbnail(preview),
    }


def team_cards(team, user):
    """The team's projects, last saved first and never-saved ones last, then by name.

    Returns nothing unless the user is on the team.
    """
    projects = (
        Project.objects.filter(team=team, team__memberships__user=user)
        .select_related("saved_by")
        .order_by(F("saved_at").desc(nulls_last=True), "name")
    )
    return [_card(project, user) for project in projects]


def recent_cards(user, limit=12):
    """Saved projects across all the user's teams, newest first."""
    projects = (
        Project.objects.filter(team__memberships__user=user, saved_at__isnull=False)
        .select_related("team", "saved_by")
        .order_by("-saved_at", "name")[:limit]
    )
    return [
        {**_card(project, user), "team_id": project.team_id, "team_name": project.team.name}
        for project in projects
    ]


def search_cards(user, query, limit=60):
    """Projects on the user's teams whose name contains every word, saved ones first."""
    # A name has at most 200 characters, so a longer query cannot match.
    words = query[:MAX_QUERY_LENGTH].split()
    if not words:
        return []
    projects = Project.objects.filter(team__memberships__user=user)
    for word in words:
        projects = projects.filter(name__icontains=word)
    projects = projects.select_related("team", "saved_by").order_by(
        F("saved_at").desc(nulls_last=True), "name"
    )[:limit]
    return [
        {**_card(project, user), "team_id": project.team_id, "team_name": project.team.name}
        for project in projects
    ]
