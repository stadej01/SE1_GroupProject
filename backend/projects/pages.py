"""Server-rendered home and project pages."""

import logging
import re

from django import forms
from django.conf import settings
from django.contrib import messages
from django.http import Http404
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from accounts.token_cookie import token_login_required
from editor.assets import frontend_assets
from teams.forms import NewTeamForm
from teams.models import Team, TeamMembership
from teams.services import NotAMember

from . import services
from .library import recent_cards, search_cards, team_cards
from .models import Project
from .storage import ContentStoreError, get_content_store

logger = logging.getLogger(__name__)

# Digits only, short enough for any database integer.
TEAM_ID = re.compile(r"[0-9]{1,18}")


class NewProjectForm(forms.ModelForm):
    class Meta:
        model = Project
        fields = ("name", "team")
        labels = {"name": "Project name"}

    def __init__(self, *args, teams, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["team"].queryset = teams
        self.fields["team"].empty_label = None


def member_teams(user):
    return Team.objects.filter(
        pk__in=TeamMembership.objects.filter(user=user).values("team")
    ).order_by("pk")


def library_url(team_id):
    return f"{reverse('pages:home')}?team={team_id}"


def selected_team(user, team_id):
    """The user's team with this id, else their first team; None when they have none.

    An id that is not one of the user's teams is treated like no id, so the
    page never shows whether that team exists.
    """
    teams = member_teams(user)
    team = None
    if TEAM_ID.fullmatch(str(team_id or "")):
        team = teams.filter(pk=int(team_id)).first()
    return team or teams.first()


def workspace_response(request, mode, cards=(), team=None, form=None, team_form=None,
                       section="projects", status=200):
    return render(request, "projects/home.html", {
        "mode": mode,
        "team": team,
        "member_count": team.memberships.count() if mode == "team" else 0,
        "cards": list(cards),
        "query": request.GET.get("q", "").strip(),
        "form": form,
        "team_form": team_form or NewTeamForm(),
        "sidebar_team_id": team.pk if team else None,
        "sidebar_section": section,
    }, status=status)


def home_response(request, form=None, team_form=None, status=200):
    """The selected team's projects, from a posted or requested team id."""
    team = selected_team(request.user, request.POST.get("team") or request.GET.get("team"))
    if team is None:
        return workspace_response(
            request, "none", form=form, team_form=team_form, status=status
        )
    if form is None:
        form = NewProjectForm(teams=member_teams(request.user), initial={"team": team.pk})
    return workspace_response(
        request, "team", team_cards(team, request.user), team=team, form=form,
        team_form=team_form, status=status,
    )


@never_cache
@token_login_required
@require_GET
def home(request):
    return home_response(request)


@never_cache
@token_login_required
@require_GET
def recent(request):
    return workspace_response(request, "recent", recent_cards(request.user), section="recent")


@never_cache
@token_login_required
@require_GET
def search(request):
    query = request.GET.get("q", "")
    return workspace_response(request, "search", search_cards(request.user, query), section="search")


@token_login_required
@require_POST
def create(request):
    form = NewProjectForm(request.POST, teams=member_teams(request.user))
    if form.is_valid():
        project = form.save()
        return redirect("pages:project", project_id=project.pk)
    return home_response(request, form=form, status=400)


@never_cache
@token_login_required
@ensure_csrf_cookie
@require_GET
def tutorial(request):
    return render(request, "editor/index.html", {
        "tutorial": True,
        "revision": 0,
        "assets": frontend_assets(),
        "csrf_cookie_name": settings.CSRF_COOKIE_NAME,
        "login_url": reverse("accounts:login"),
        "home_url": reverse("pages:home"),
        "sync_url": reverse("sync"),
        "continuity_url": reverse("continuity"),
        "user_id": request.user.pk,
    })


@never_cache
@token_login_required
@ensure_csrf_cookie
@require_GET
def project(request, project_id):
    project = get_object_or_404(Project.objects.select_related("team"), pk=project_id)
    if not project.team.has_member(request.user):
        return render(request, "projects/forbidden.html", status=403)
    return render(request, "editor/index.html", {
        "project": project,
        "tutorial_url": reverse("pages:tutorial"),
        "revision": project.revision,
        "assets": frontend_assets(),
        "csrf_cookie_name": settings.CSRF_COOKIE_NAME,
        "login_url": reverse("accounts:login"),
        "home_url": library_url(project.team_id),
        "sync_url": reverse("sync"),
        "continuity_url": reverse("continuity"),
        "open_url": reverse("project-detail", args=[project.pk]),
        "save_url": reverse("project-save", args=[project.pk]),
        "export_url": reverse("project-export", args=[project.pk]),
        "comments_url": reverse("project-comments", args=[project.pk]),
        "user_id": request.user.pk,
    })


def member_project(request, project_id):
    """The project, or None when the signed-in user is not on its team."""
    project = get_object_or_404(Project.objects.select_related("team"), pk=project_id)
    return project if project.team.has_member(request.user) else None


def forbidden(request):
    return render(request, "projects/forbidden.html", status=403)


@token_login_required
@require_POST
def rename(request, project_id):
    project = member_project(request, project_id)
    if project is None:
        return forbidden(request)
    try:
        renamed = services.rename_project(
            request.user, project.pk, request.POST.get("name", "")
        )
    except NotAMember:
        return forbidden(request)
    except Project.DoesNotExist:
        raise Http404 from None
    except services.InvalidProjectName as error:
        messages.error(request, str(error))
    else:
        messages.success(request, f"Renamed to {renamed.name}.")
    return redirect(library_url(project.team_id))


@token_login_required
@require_POST
def delete(request, project_id):
    project = member_project(request, project_id)
    if project is None:
        return forbidden(request)
    try:
        services.delete_project(request.user, project.pk, get_content_store())
    except NotAMember:
        return forbidden(request)
    except Project.DoesNotExist:
        raise Http404 from None
    except ContentStoreError:
        logger.warning(
            "Could not commit the removal to delete project %s.",
            project.pk,
            exc_info=True,
        )
        messages.error(
            request, f"Could not delete {project.name}. Nothing was deleted. Try again later."
        )
    else:
        messages.success(request, f"Deleted {project.name}.")
    return redirect(library_url(project.team_id))
