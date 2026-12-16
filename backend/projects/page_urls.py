from django.urls import path

from . import pages

app_name = "pages"

urlpatterns = [
    path("", pages.home, name="home"),
    path("tutorial/", pages.tutorial, name="tutorial"),
    path("recent/", pages.recent, name="recent"),
    path("search/", pages.search, name="search"),
    path("projects/new/", pages.create, name="create"),
    path("projects/<uuid:project_id>/", pages.project, name="project"),
    path("projects/<uuid:project_id>/rename/", pages.rename, name="rename"),
    path("projects/<uuid:project_id>/delete/", pages.delete, name="delete"),
]
