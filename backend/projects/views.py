import json
import logging

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.http import content_disposition_header
from django.utils.text import slugify
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from dialogue_graph import (
    GraphValidationError,
    compile_to_json,
    error_log,
    parse_markdown_to_ast,
)
from teams.models import Team
from teams.services import NotAMember

from .models import Comment, Project
from .serializers import (
    CommentCreateSerializer,
    CommentUpdateSerializer,
    ProjectCreateSerializer,
    ProjectExportSerializer,
    ProjectSaveSerializer,
    comment_payload,
)
from .services import (
    StaleRevision,
    delete_project,
    read_markdown,
    read_project_snapshot,
    save_project,
)
from .storage import ContentStoreError, get_content_store

logger = logging.getLogger(__name__)

CONTENT_UNAVAILABLE = {"detail": "Project content is unavailable. Try again later."}


def get_member_project(request, project_id):
    project = get_object_or_404(Project.objects.select_related("team"), pk=project_id)
    if not project.team.has_member(request.user):
        raise PermissionDenied({
            "code": "not_team_member",
            "detail": "You are not a member of this project's team.",
        })
    return project


def layout_data(positions):
    nodes = [
        {"id": position.node_id, "position": {"x": position.x, "y": position.y}}
        for position in positions
    ]
    return {"nodes": nodes}


def project_comments(project):
    comments = project.comments.select_related("author").order_by("created_at", "id")
    return [comment_payload(comment) for comment in comments]


class ProjectCreateView(APIView):
    def post(self, request):
        serializer = ProjectCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                serializer.errors, status=status.HTTP_422_UNPROCESSABLE_ENTITY
            )
        team = Team.objects.filter(pk=serializer.validated_data["team_id"]).first()
        if team is None or not team.has_member(request.user):
            raise PermissionDenied("You are not a member of this team.")

        project = Project.objects.create(
            team=team, name=serializer.validated_data["name"]
        )
        return Response(
            {
                "project_id": project.pk,
                "name": project.name,
                "markdown_source": "",
                "revision": project.revision,
                "created_at": project.created_at,
            },
            status=status.HTTP_201_CREATED,
        )


class ProjectDetailView(APIView):
    def get(self, request, project_id):
        project = get_member_project(request, project_id)
        try:
            project, positions = read_project_snapshot(project)
        except Project.DoesNotExist:
            raise NotFound() from None
        try:
            markdown = read_markdown(project, get_content_store())
        except ContentStoreError:
            logger.warning(
                "Could not read Markdown to open project %s.",
                project.pk,
                exc_info=True,
            )
            return Response(
                CONTENT_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        return Response(
            {
                "project_id": project.pk,
                "team_id": project.team_id,
                "name": project.name,
                "markdown_source": markdown,
                "revision": project.revision,
                "layout_data": layout_data(positions),
                "comments": project_comments(project),
            }
        )

    def delete(self, request, project_id):
        project = get_member_project(request, project_id)
        try:
            delete_project(request.user, project.pk, get_content_store())
        except NotAMember:
            raise PermissionDenied("You are not a member of this project's team.") from None
        except Project.DoesNotExist:
            raise NotFound() from None
        except ContentStoreError:
            logger.warning(
                "Could not commit the removal to delete project %s.",
                project.pk,
                exc_info=True,
            )
            return Response(
                CONTENT_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        return Response({"message": f"Project {project.pk} deleted."})


class ProjectSaveView(APIView):
    def put(self, request, project_id):
        project = get_member_project(request, project_id)
        serializer = ProjectSaveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            project = save_project(
                project,
                request.user,
                markdown=data["markdown_source"],
                nodes=data["layout_data"]["nodes"],
                base_revision=data["base_revision"],
                store=get_content_store(),
            )
        except StaleRevision as conflict:
            return Response(
                {
                    "detail": "The project changed after you opened it. "
                    "Refresh the page before saving.",
                    "revision": conflict.current_revision,
                },
                status=status.HTTP_409_CONFLICT,
            )
        except Project.DoesNotExist:
            # Deleted while this save waited for the project lock.
            raise NotFound() from None
        except ContentStoreError:
            logger.warning(
                "Could not store Markdown to save project %s.",
                project.pk,
                exc_info=True,
            )
            return Response(
                CONTENT_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        return Response(
            {
                "status": "saved",
                "revision": project.revision,
                "updated_at": project.updated_at,
                "diagnostics": [],
            }
        )


class ProjectCommentsView(APIView):
    def get(self, request, project_id):
        project = get_member_project(request, project_id)
        return Response({"comments": project_comments(project)})

    def post(self, request, project_id):
        project = get_member_project(request, project_id)
        serializer = CommentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        project, _ = read_project_snapshot(project)
        try:
            markdown = read_markdown(project, get_content_store())
        except ContentStoreError:
            logger.warning(
                "Could not read Markdown to comment on project %s.",
                project.pk,
                exc_info=True,
            )
            return Response(
                CONTENT_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        node_ids = {node["id"] for node in parse_markdown_to_ast(markdown)["nodes"]}
        if data["node_id"] not in node_ids:
            return Response(
                {"detail": "Save the project before commenting on this node."},
                status=status.HTTP_404_NOT_FOUND,
            )

        comment = Comment.objects.create(
            project=project,
            node_id=data["node_id"],
            author=request.user,
            body=data["body"],
        )
        return Response(comment_payload(comment), status=status.HTTP_201_CREATED)


class ProjectCommentDetailView(APIView):
    """Only a comment's author can edit or delete it."""

    def get_own_comment(self, request, project_id, comment_id):
        project = get_member_project(request, project_id)
        comment = get_object_or_404(
            Comment.objects.select_related("author"), pk=comment_id, project=project
        )
        if comment.author_id != request.user.pk:
            raise PermissionDenied("Only the author can change this comment.")
        return comment

    def put(self, request, project_id, comment_id):
        comment = self.get_own_comment(request, project_id, comment_id)
        serializer = CommentUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        comment.body = serializer.validated_data["body"]
        comment.edited_at = timezone.now()
        comment.save(update_fields=["body", "edited_at"])
        return Response(comment_payload(comment))

    def delete(self, request, project_id, comment_id):
        comment = self.get_own_comment(request, project_id, comment_id)
        comment_id = comment.pk
        comment.delete()
        return Response({"message": f"Comment {comment_id} successfully deleted."})


def export_filename(project):
    return f"{slugify(project.name) or 'dialogue'}.json"


def export_response(project, markdown):
    ast = parse_markdown_to_ast(markdown)
    try:
        export, warnings = compile_to_json(ast)
    except GraphValidationError as failure:
        return Response(
            error_log(failure.diagnostics, ast["snapshot_id"]),
            status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            headers={"Cache-Control": "no-store"},
        )
    
    # Indented so the downloaded file is easy to read; keep non-ASCII text as written.
    response = HttpResponse(
        json.dumps(export, indent=2, ensure_ascii=False) + "\n",
        content_type="application/json; charset=utf-8",
    )
    response["Content-Disposition"] = content_disposition_header(
        True, export_filename(project)
    )
    response["X-Dialogue-Warnings"] = json.dumps(warnings)
    response["Cache-Control"] = "no-store"
    return response


class ProjectExportView(APIView):
    """Compile Markdown into the JSON AST."""

    def get(self, request, project_id):
        project = get_member_project(request, project_id)
        project, _ = read_project_snapshot(project)
        try:
            markdown = read_markdown(project, get_content_store())
        except ContentStoreError:
            logger.warning(
                "Could not read Markdown to export project %s.",
                project.pk,
                exc_info=True,
            )
            return Response(
                CONTENT_UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        return export_response(project, markdown)

    def post(self, request, project_id):
        project = get_member_project(request, project_id)
        serializer = ProjectExportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return export_response(project, serializer.validated_data["markdown_source"])
