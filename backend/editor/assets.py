"""Resolve Vite's hashed build outputs through Django staticfiles."""
import json
from django.contrib.staticfiles import finders
from django.templatetags.static import static

EDITOR_ENTRY = "src/main.tsx"
SITE_ENTRY = "src/site.ts"
SHOWCASE_ENTRY = "src/showcase.tsx"


def frontend_assets(entry=EDITOR_ENTRY):
    """The script and stylesheets of one Vite entry, or None when the build is missing."""
    manifest_path = finders.find("editor/dist/manifest.json")
    if not manifest_path:
        return None
    with open(manifest_path, encoding="utf-8") as handle:
        manifest = json.load(handle)
    if entry not in manifest:
        return None
    script = f'editor/dist/{manifest[entry]["file"]}'
    if not finders.find(script):
        return None
    styles, visited = [], set()
    def collect(key):
        if key in visited:
            return
        visited.add(key)
        chunk = manifest[key]
        for dependency in chunk.get("imports", []):
            collect(dependency)
        for name in chunk.get("css", []):
            url = static(f"editor/dist/{name}")
            if url not in styles:
                styles.append(url)
    collect(entry)
    return {"script": static(script), "styles": styles}
