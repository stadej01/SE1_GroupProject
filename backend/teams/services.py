"""Team changes made through the app, and the people search for adding members.

Every membership change locks the Team row first, so changes to one team run
one at a time. That keeps the last-member check true when two members leave or
remove each other at the same moment.
"""

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.db.models import Q

from .models import Team, TeamMembership


class TeamChangeError(Exception):
    """A membership change that cannot be made."""


class NotAMember(TeamChangeError):
    """The person asking is not on the team."""


class UnknownEmail(TeamChangeError):
    """No active account uses the email."""

    def __init__(self, email=""):
        super().__init__(f"No account uses {email}.")
        self.email = email


class AlreadyMember(TeamChangeError):
    def __init__(self, user):
        super().__init__(f"{user.display_name} is already a member of this team.")
        self.user = user


class NoLongerMember(TeamChangeError):
    """The person to remove left or was removed already."""


class LastMember(TeamChangeError):
    """A team keeps at least one member."""


class AddMembersRefused(TeamChangeError):
    """Some emails cannot be added, so nobody was added. ``problems`` names each one."""

    def __init__(self, problems):
        super().__init__(" ".join(str(problem) for problem in problems))
        self.problems = problems


def create_team(user, name):
    """Create a team with its creator as the only member."""
    with transaction.atomic():
        team = Team.objects.create(name=name)
        TeamMembership.objects.create(team=team, user=user)
    return team


def other_teammates(actor, team):
    other_teams = TeamMembership.objects.filter(user=actor).exclude(team=team).values("team")
    colleagues = TeamMembership.objects.filter(team__in=other_teams).values("user")
    return get_user_model().objects.filter(is_active=True, pk__in=colleagues).exclude(
        pk__in=team.memberships.values("user")
    ).only("display_name", "email").order_by("display_name", "email")


def _locked_team_for(actor, team_id):
    """Lock the team and confirm the actor still belongs to it. Call inside a transaction."""
    team = Team.objects.select_for_update().get(pk=team_id)
    if not team.memberships.filter(user=actor).exists():
        raise NotAMember()
    return team


def _ensure_not_last(team):
    if team.memberships.count() <= 1:
        raise LastMember()


def _problems(team, emails, users):
    members = set(
        team.memberships.filter(user__in=users.values()).values_list("user_id", flat=True)
    )
    problems = []
    for email in emails:
        user = users.get(email)
        if user is None:
            problems.append(UnknownEmail(email))
        elif user.pk in members:
            problems.append(AlreadyMember(user))
    return problems


def add_members(actor, team_id, emails):
    """Add the registered users with these emails, all or none. Returns them in order.

    When any email has no active account or is already a member, nobody is
    added and AddMembersRefused lists every problem.
    """
    User = get_user_model()
    emails = list(dict.fromkeys(
        User.objects.normalize_email(email.strip()) for email in emails if email.strip()
    ))
    with transaction.atomic():
        team = _locked_team_for(actor, team_id)
        users = {user.email: user for user in User.objects.filter(email__in=emails, is_active=True)}
        problems = _problems(team, emails, users)
        if problems:
            raise AddMembersRefused(problems)
        try:
            with transaction.atomic():
                TeamMembership.objects.bulk_create(
                    TeamMembership(team=team, user=users[email]) for email in emails
                )
        except IntegrityError:
            raise AddMembersRefused(_problems(team, emails, users)) from None
    return [users[email] for email in emails]


def add_member(actor, team_id, email):
    """Add the registered user with this email. Returns the new membership."""
    if not email.strip():
        raise UnknownEmail(email)
    try:
        [user] = add_members(actor, team_id, [email])
    except AddMembersRefused as refused:
        raise refused.problems[0] from None
    return TeamMembership.objects.get(team_id=team_id, user=user)


def find_people(actor, team, query, limit=8):
    """People the actor may add to the team, as plain data.

    Only active users who share a team with the actor are searched. A query
    that is the complete email of another active user also finds that user,
    as the add form already would. ``member`` marks people on this team.
    """
    User = get_user_model()
    query = query.strip()[:254]
    teammates = TeamMembership.objects.filter(
        team__in=TeamMembership.objects.filter(user=actor).values("team")
    ).values("user")
    people = User.objects.filter(pk__in=teammates, is_active=True).exclude(pk=actor.pk)
    if query:
        people = people.filter(Q(display_name__icontains=query) | Q(email__icontains=query))
    found = list(people.order_by("display_name", "email")[:limit])

    try:
        validate_email(query)
    except ValidationError:
        exact = None
    else:
        exact = User.objects.filter(
            email=User.objects.normalize_email(query), is_active=True
        ).exclude(pk=actor.pk).first()
    if exact is not None and exact not in found:
        found = [exact, *found][:limit]

    on_team = set(
        team.memberships.filter(user__in=found).values_list("user_id", flat=True)
    )
    return [
        {
            "id": person.pk,
            "display_name": person.display_name,
            "email": person.email,
            "member": person.pk in on_team,
        }
        for person in found
    ]


def remove_member(actor, team_id, user_id):
    """Remove a member, or the actor themself when user_id is theirs.

    Any member may remove any other member. The last member stays.
    Returns the removed user.
    """
    with transaction.atomic():
        team = _locked_team_for(actor, team_id)
        membership = (
            team.memberships.select_related("user").filter(user_id=user_id).first()
        )
        if membership is None:
            raise NoLongerMember()
        _ensure_not_last(team)
        membership.delete()
    return membership.user


def leave_team(actor, team_id):
    return remove_member(actor, team_id, actor.pk)
