"""The team sidebar shared by the home, search, recent and team member pages."""

from django import template
from django.db.models import Count

from teams.models import Team, TeamMembership

register = template.Library()


@register.inclusion_tag("projects/_sidebar.html", takes_context=True)
def workspace_sidebar(context, current_team_id=None, section="projects"):
    request = context["request"]
    # Filter through a subquery, so the counts include every member, not only this user.
    teams = (
        Team.objects.filter(pk__in=TeamMembership.objects.filter(user=request.user).values("team"))
        .annotate(
            project_count=Count("projects", distinct=True),
            member_count=Count("memberships", distinct=True),
        )
        .order_by("pk")
    )
    return {
        "request": request,
        "user": request.user,
        "teams": teams,
        "current_team_id": current_team_id,
        "section": section,
        "query": request.GET.get("q", ""),
        "csrf_token": context.get("csrf_token"),
    }
