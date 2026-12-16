# Dialogue Scripting Tool

Write branching game dialogue in Markdown or edit it as a node graph. Playtest different paths in your browser, then export validated JSON for your game engine.

[Open the editor on AWS](https://dialogue-scripting-tool.rg0re63n82xy0.us-east-2.cs.amazonlightsail.com/) to log in or create an account.

| Final Project | Group 6 |
| --- | --- |
| **Members** | Shutong Ji, Swarna Sweth, Aryan Navin, Leyan Huang, Jay Stadelman |
| **Course** | CS-GY 6063 Software Engineering I, Section I2, Fall 2026 |
| **Instructor** | Raz Saremi |
| **Date** | December 15, 2026 |

AI - Disclosure:
AI was used in the process of making this document.
ChatGPT 6.2 Astra -- Research into forcing only one speaker per node
Claude Opus 5.5
used to find the number of user stories by priority, cross-check across the backlog and build a summary table in Review Log tab

## Quick start

### Before you start

To run the editor locally, install Python **3.12** and Node.js **22.12 or newer** with npm. On Windows, include the Python launcher (`py`). Local startup requires no Neon account, GitHub token, or `.env` file.

| Platform | Run from the repository root |
| --- | --- |
| macOS or Linux | `./start.sh` |
| Windows PowerShell | `.\start.ps1` |

If Windows blocks the script under its default execution policy, run `powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1` for this launch.

The script installs dependencies, builds the frontend, and starts Django. Once the server is ready, open the [local editor](http://127.0.0.1:8767/).

Local accounts and projects last until you stop the server with `Ctrl+C`. Export any dialogue you want to keep before stopping.

## Create and save your first project

In the browser, choose **Create an account**, enter your details, and submit. Registration creates your personal team.
**You should see:** **Your projects**, your team, a **New project** form, and a **New team** form.

Enter `My first dialogue` as the project name and click **Create project**.
**You should see:** an empty Markdown box and an empty graph.

Paste this into the Markdown box and click **Parse**:

```markdown
<!-- start: Node_Greeting -->
# Node_Greeting
<!-- category: shop, color: blue -->
Merchant: Welcome, traveler.
* "Browse the shop" -> Node_Shop

# Node_Shop
Merchant: Take your time.
<<jump: Node_Greeting>>
```

**You should see:** two nodes, two connections, and a **START** label on `Node_Greeting`. Parsing completes without a dialog.

Drag a node, click **Save**, wait for **Saved**, then refresh. The same Markdown, graph, and saved node positions should reappear.

## Using the editor

- **Parse** builds the graph from the Markdown. Outside a playtest, editing the text clears the graph until the next parse.
- Outside a playtest, click a node to mark its source lines and edit its fields. Click a connection to mark its line. Key presses then leave the Markdown alone; click in the Markdown box to edit it. **×** and **Cancel** close the details and discard changes that are not applied. While such changes exist, clicking an empty part of the graph or another node keeps the details open; otherwise an empty click closes them and a node click switches to that node.
- **+ New node**, connection handles, and the controls under **Connections** edit the graph. **Parse** or **Save** applies those graph edits to Markdown.
- **Save** stores Markdown and positions. Each successful save advances the revision. On AWS or with Neon and GitHub configured, saving a Markdown change also creates a GitHub commit under your display name.
- Invalid Markdown can be saved. Parse shows errors and source lines to fix.
- **Starting nodes** selects conversation entry nodes. **Layout**, under **View**, switches between horizontal and vertical graphs.
- Drag the line between the two panels to resize them. Double-click it to restore the default width.
- `Ctrl`/`⌘` + `Enter` parses; `Ctrl`/`⌘` + `S` saves.
- The header shows the project's team and who is signed in. **← Projects** returns to that team on the home page. With unsaved text, graph edits, or moved nodes, it first asks whether to save or discard. Closing the tab, refreshing, and **Log out** use the browser's own prompt instead.
- If a teammate saved after you opened the project, **Save** (or **Save and leave**) is refused and you stay in the editor with your text, graph edits, and positions. **Copy my Markdown** copies what you were saving, including graph edits not yet shown in the Markdown box; if the browser refuses, the text appears for you to copy by hand. **Load latest version** asks first, then replaces your unsaved Markdown and positions with the saved version. Editing pauses while it loads; if loading fails, nothing changes.

### Playtest

Click **Playtest** to parse the current draft, including unsaved Markdown. A successful parse applies pending graph edits to the Markdown. If you have unfinished changes in the node editor, click **Apply to Markdown** or **Cancel** first. Parse errors block the run. You can still save the draft. Continuity warnings such as loops allow the run to start. If the script has no starting node, click **Open Starting nodes** to choose one. If it has several, choose where to start this run.

Choose a reply to follow its branch. The graph highlights the current node and the path you took. During a run, you can inspect nodes, pan, and zoom. Stop the run to edit nodes, connections, starting or ending nodes, or the saved layout. You can keep editing the Markdown while the run plays the original draft. **Restart** resets the run and its variables at the same starting node. **Restart with changes** uses your edited draft.

- Conditions must evaluate to a boolean. Expressions accept variable names, integers, booleans, and double-quoted strings. Use `+` and `-` for integer arithmetic. A comparison can follow the arithmetic, as in `gold - 50 >= 0`. Use `=`, `==`, or `!=` for values of the same type. Use `<`, `<=`, `>`, or `>=` for integers.
- A local variable resets to its initial value each time the run enters its node, including on a return visit. If a local and a global share a name, the local wins inside that node. In an expression, use `global.gold` or `local.gold` to choose the scope explicitly.
- The runner stops before the 41st consecutive automatic jump. Choosing a reply can still take you back to a node you visited.
- With focus in the Playtest panel, press **Enter** to continue, **1** through **9** to choose a numbered reply, **R** to restart, or **Esc** to close. When the transcript has focus, **Space** scrolls down. When a button has focus, **Enter** or **Space** activates it.

## Teams and members

Every project belongs to a team, and every member of a team can open and save its projects. All members have the same rights.

- **New team** on the home page creates a team with you as its only member.
- **Manage members** opens the team's roster. The **Projects** breadcrumb returns to that team on the home page.
- Enter a registered email or select a colleague from **From your other teams**, then choose **Add member**. For an unregistered email, **Copy sign-up link** gives you the registration page to share.
- **Remove** and **Leave team** ask for confirmation. When an open editor loses access, **Copy my Markdown** keeps the local text and applied graph edits before the member leaves the editor.
- The last member cannot leave or be removed, even when two members try at the same moment.
- People outside a team get `403` for its page and for any change to its members.

Use `# Node_ID` for a node, `Speaker: text` for dialogue, `* "Choice" -> Node_ID` for a choice, and `<<jump: Node_ID>>` (or `jump: Node_ID`) for a jump. A node can contain multiple dialogue lines from the same speaker. Give a different speaker their own node. Put `[if condition]` before a choice's quoted text or before a jump to make it conditional, for example `* [if gold >= 50] "I'll buy it." -> Node_Buy` or `[if talk_count > 5] jump: Node_Annoyed`. The player picks choices; a jump is checked automatically at the point in the dialogue where it is written. Put `<!-- start: Node_ID -->` before the first heading to mark a starting node, and `<!-- end: Node_ID -->` before the first heading to mark a terminal node. A marked end node may have no outgoing choice or jump without producing a continuity warning. See [the merchant sample](fixtures/merchant.md) for a larger dialogue.

### Changing the frontend

In a second terminal, from `frontend/`, run `npm run dev` on either platform. It rebuilds files when you edit them. Refresh the Django page after a build.
**You should see:** Vite watching for file changes. Run `npm ci` after dependency changes; run `npm run build` for a single build.

## Run the tests

**Never run tests with `config.settings_neon`.** Use the commands below from the repository root. They use local SQLite databases and memory storage.

```bash
cd backend
source .venv/bin/activate
python manage.py test --settings=config.settings_auth_test
cd ../frontend
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

<details>
<summary>Windows PowerShell</summary>

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python manage.py test --settings=config.settings_auth_test
cd ../frontend
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```
</details>

**You should see:** Python tests finish with `OK`, frontend tests pass, typecheck exits successfully, and Playwright reports all tests passed.
Playwright starts its own services: the existing editor tests use port 8765; project tests use port 8766 with `config.settings_e2e`. Their ignored `.sqlite3` files persist between runs. Project tests create unique accounts each time.

### Team changes at the same moment

SQLite cannot hold row locks between connections, so the tests for two members leaving or removing each other at once skip there. Run them against a local PostgreSQL server where you can create databases. Django creates and drops its own test database, and remote hosts are refused. From `backend/`, with the Python environment active:

```bash
export INTEGRATION_DATABASE_URL=postgresql://USER@127.0.0.1:5432/postgres
python manage.py test teams.test_concurrency --settings=config.settings_postgres_test
```

<details>
<summary>Windows PowerShell</summary>

```powershell
$env:INTEGRATION_DATABASE_URL = "postgresql://USER@127.0.0.1:5432/postgres"
python manage.py test teams.test_concurrency --settings=config.settings_postgres_test
```
</details>

**You should see:** `Ran 4 tests` and `OK`.

### Saves from several backends

SQLite and memory storage cannot prove the locks between backend processes. [This check](backend/tests/integration/check_concurrent_saves.py) starts two backends on a local PostgreSQL database and a test branch of a private repository. Its first lines explain the setup. Never point it at a database or branch that holds real data.

**You should see:** `All integration checks passed.`

## Optional setup for Neon and GitHub

Use this setup to test persistent storage against a Neon database and a private GitHub content repository you maintain. From the repository root, follow the steps below.

### 1. Install dependencies and build the frontend

From the repository root, run:

```bash
./setup.sh
```

<details>
<summary>Windows PowerShell</summary>

```powershell
.\setup.ps1
```

If PowerShell blocks the script, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` in this terminal, then repeat the command.
</details>

**You should see:** package installation completes, Vite reports `built in`, and the script ends with `Setup finished`. It needs no `.env` and touches no database. Run it again after you pull new code and after dependencies change, because the built frontend is not in Git.

### 2. Create your Neon database

In the Neon console, create a project for your own development. Open **Connect**, select your database, turn **Connection pooling** off, and copy the connection string for step 4. [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app).

![Neon Connect with pooling off and credentials hidden](docs/images/project-api/neon-connect.png)

**You should see:** a connection string starting with `postgresql://`, with `sslmode=require` and no `-pooler` in the hostname.

### 3. Create your private GitHub repository and token

In your browser, [create a private repository](https://github.com/new) under your own account, separate from this source repository. Enable **Add a README file** to create its `main` branch.
Open **Settings > Developer settings > Personal access tokens > Fine-grained tokens** and generate a token. Select your account as **Resource owner**, choose **Only select repositories**, and select the new repository. Set **Contents** to **Read and write**, then copy the token for step 4. [GitHub token guide](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

The Neon configuration requires this repository and token. A database and its repository belong together, because the database's paths and commit SHAs only make sense in that repository. Never change one of them and keep the other.

**You should see:** a private repository with a README on `main`, and a token with access to that repository.

### 4. Create `.env` and check the settings

Copy the template and generate a secret key:

```bash
cd backend
source .venv/bin/activate
cp ../.env.example ../.env
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

<details>
<summary>Windows PowerShell</summary>

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
Copy-Item ../.env.example ../.env
python -c "import secrets; print(secrets.token_urlsafe(50))"
```
</details>

The last command prints a new value each time and changes nothing. Generate it once for your environment and keep it: changing it later signs everyone out.

Open `.env` in the repository root and fill in:

| Variable | Value |
| --- | --- |
| `DJANGO_SECRET_KEY` | The generated secret key |
| `DATABASE_URL` | The Neon connection string from step 2 |
| `GITHUB_REPOSITORY` | Your private repository as `owner/name` |
| `GITHUB_TOKEN` | The token from step 3 |

Keep `DJANGO_DEBUG=True` for local static files and login cookies over HTTP. Keep `GITHUB_BRANCH=main` and the supplied `DJANGO_ALLOWED_HOSTS`.
**This repository is public. Never commit `.env`, and never paste its values into a document, screenshot, or chat.**

For password reset emails, set `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS`, `EMAIL_HOST_USER`, and `EMAIL_HOST_PASSWORD` to the values from your SMTP provider. Set `DEFAULT_FROM_EMAIL` to the sender the provider has approved. Put these values in the Lightsail container environment for the hosted app. With no `EMAIL_HOST`, a local debug server prints the email to its console. The hosted app shows that password reset email is unavailable.

From `backend/`, run this command on both platforms:

```bash
python manage.py check --settings=config.settings_neon
```

**You should see:** `System check identified no issues`. A missing value, or the template's secret key, is named here instead. Step 5 checks the database connection. Saving a project writes to the GitHub repository.

### 5. Create the tables and start the service

Confirm that `DATABASE_URL` is your own development database. From `backend/`, with the Python environment active, run on both platforms:

```bash
python manage.py migrate --plan --settings=config.settings_neon
python manage.py migrate --settings=config.settings_neon
cd ..
```

Then start the app:

```bash
./start.sh --neon
```

<details>
<summary>Windows PowerShell</summary>

```powershell
.\start.ps1 -Neon
```
</details>

The Neon startup checks the configuration and pending migrations. The database maintainer applies migrations explicitly with the commands above.

**You should see:** migrations marked `OK` (or `No migrations to apply`), then `Starting development server at http://127.0.0.1:8000/`. Leave this terminal running and open [the app](http://127.0.0.1:8000/). The first page is **Log in**.

After pulling new code, rerun the setup script to rebuild the frontend before starting in Neon mode. Follow [Create and save your first project](#create-and-save-your-first-project) to check the editor. On a Markdown save, the content repository records the change under your display name.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `(projects.E001)` with a setting's name | For Neon mode, fill in that value in `.env` as described in step 4 of the optional setup. |
| `The database has unapplied migrations` | In Neon mode, ask the database maintainer to confirm `DATABASE_URL` and apply the migrations in step 5. |
| `Could not read the database` | Replace `DATABASE_URL` with the direct connection string from Neon Connect, including `sslmode=require`, then start again. |
| The merchant example opens without login | Stop the server and run `./start.sh`, or `.\start.ps1` on Windows. |
| `Frontend assets are missing` | Run `./setup.sh`, or `.\setup.ps1` on Windows, then refresh. |
| `Project storage is not available right now` | Correct `GITHUB_REPOSITORY`, `GITHUB_TOKEN`, and `GITHUB_BRANCH` in `.env`. Give the token Contents read and write access. Restart the server and retry Save. Your text stays on the page. This also appears when another save holds the branch for over 15 seconds; then just retry. |
| `You do not belong to a team yet` | Add the account under **Teams > Team memberships** in Django admin, then refresh the home page. |
| `Error: That port is already in use.` | Press `Ctrl+C` in the terminal running the earlier server, then start this service again. |

## Reference

### Settings

| Module | Use |
| --- | --- |
| `config.settings_neon` | Local app with accounts, teams, projects, Neon, and GitHub |
| `config.settings_auth_test` | All automated backend tests with temporary SQLite |
| `config.settings_e2e` | Local startup and browser checks with SQLite and in-memory dialogue storage |
| `config.settings_integration` | Lock checks with a local PostgreSQL and a test branch |
| `config.settings_postgres_test` | Team lock tests with a local PostgreSQL |
| `config.settings` | Old SQLite editor demo; `manage.py` default |

`manage.py` alone starts the old demo, so use the start script to run the full editor locally.

### Main files

| Path | Purpose |
| --- | --- |
| [setup.sh](setup.sh), [setup.ps1](setup.ps1) | Install dependencies and build the frontend |
| [start.sh](start.sh), [start.ps1](start.ps1) | Build and start the local editor, or start the configured Neon app |
| [backend/accounts/](backend/accounts/) | Email accounts, token login, and registration |
| [backend/teams/](backend/teams/) | Teams, membership, and the team pages |
| [backend/projects/](backend/projects/) | Project pages, API, positions, and GitHub storage |
| [backend/config/](backend/config/) | Settings and shared routes |
| [backend/editor/](backend/editor/) | Editor page, assets, and parse endpoint |
| [backend/dialogue_graph/](backend/dialogue_graph/) | Markdown parser and graph validation |
| [frontend/src/main.tsx](frontend/src/main.tsx) | Editor controls and graph edits |
| [frontend/src/project/](frontend/src/project/) | Loading, saving, positions, and unsaved state |
| [frontend/src/components/](frontend/src/components/) | Graph, nodes, and edges |
| [frontend/e2e/](frontend/e2e/) | Browser tests |

### Sign-in and project API

The login page sends the email and password to `POST /api/v1/auth/login`. It returns a token that lasts 8 hours. Because the login page also sends its CSRF token, the reply stores the token in an httpOnly cookie. The pages, `/sync`, and the project API read that cookie; writes from the browser also send the CSRF token. Scripts get the token without a cookie, send it as `Authorization: Bearer <token>`, and need no CSRF token. A Django admin login in the same browser also works for project requests, but not for the pages.

| Request | Result |
| --- | --- |
| `POST /api/v1/auth/login` | Sign in with `email` and `password`; returns `token`, `user`, and `teams` with their projects |
| `POST /api/v1/projects` | Create with `name` and `team_id`; returns `201` |
| `GET /api/v1/projects/<project_id>` | Read Markdown, `revision`, `layout_data`, and `comments` |
| `PUT /api/v1/projects/<project_id>/save` | Send `markdown_source`, `layout_data.nodes`, and `base_revision`; returns the new revision |
| `GET /api/v1/projects/<project_id>/export` | Compile the saved Markdown into an indented JSON AST download; returns `422` with a timestamped error log when the Markdown has errors |
| `POST /api/v1/projects/<project_id>/export` | Same as above, for `markdown_source` sent in the request (unsaved editor text); saves nothing |
| `GET /api/v1/projects/<project_id>/comments` | List the project's review comments, oldest first |
| `POST /api/v1/projects/<project_id>/comments` | Add a comment with `node_id` and `body`; returns `201`, or `404` when the node is not in the saved Markdown |
| `PUT /api/v1/projects/<project_id>/comments/<comment_id>` | Change the `body` of your own comment; sets `edited_at` |
| `DELETE /api/v1/projects/<project_id>/comments/<comment_id>` | Delete your own comment |

Each comment has `comment_id`, `project_id`, `node_id`, `author_id`, `author_name`, `body`, `created_at`, and `edited_at`. Comments never change the Markdown, the revision, or the content repository, and they are left out of the export. Only team members can read or add them; only the author can change or delete one (others get `403`).

A stale save returns `409`. Failed storage reads or writes return `503`, as does waiting too long for another save to the same branch. The editor displays the reason and keeps unsaved text available.

#### Export format and schema version

The export (`GET` or `POST /api/v1/projects/<project_id>/export`) is a JSON file. Its first key is `schema_version`, currently `"1.0"`, so anyone reading the file can check compatibility before using it. The version is the constant `SCHEMA_VERSION` in [backend/dialogue_graph/compiler.py](backend/dialogue_graph/compiler.py). It never changes by itself: change it only when the shape of the export changes.


Before sending the file, the server checks the script (duplicate node IDs, missing jump or choice targets, blank choice text, missing starting nodes), then checks the finished JSON against that schema. If either check fails, no file is created and the server returns `422` with a timestamped error log. Each error that comes from a field includes its path in `field`, and the message names it too:

```json
{
  "ok": false,
  "detected_at": "2026-11-29T17:12:00.000000Z",
  "snapshot_id": "…",
  "diagnostics": [
    {
      "severity": "error",
      "message": "Target node Node_Missing does not exist in this document: the choice \"Go\" points to a missing node. Add '# Node_Missing' or change the target (field: nodes[0].choices[0].target).",
      "line": 4,
      "node_id": "Node_A",
      "field": "nodes[0].choices[0].target"
    }
  ]
}
```

A field that is missing or has the wrong type in the finished JSON is reported the same way. For example, a choice with no `target` returns `422` with `field` set to `nodes[0].choices[0].target`.

Warnings, such as a script with no starting node, do not block the export. They come back in the `X-Dialogue-Warnings` header.

**Changing the export format.** Edit `export_schema.py` and `compiler.py`, then raise `SCHEMA_VERSION`. Regenerate [fixtures/merchant.export.json](fixtures/merchant.export.json), which `backend/tests/test_export_schema.py` compares with the real export, and update the tests that spell out the version. From the repository root:

```bash
cd backend
python - <<'EOF'
import json
from pathlib import Path
from dialogue_graph import compile_to_json, parse_markdown_to_ast
root = Path("..")
markdown = (root / "fixtures" / "merchant.md").read_text(encoding="utf-8")
export, _ = compile_to_json(parse_markdown_to_ast(markdown))
text = json.dumps(export, indent=2, ensure_ascii=False) + "\n"
(root / "fixtures" / "merchant.export.json").write_text(text, encoding="utf-8", newline="\n")
EOF
```

<details>
<summary>Windows PowerShell</summary>

```powershell
cd backend
@'
import json
from pathlib import Path
from dialogue_graph import compile_to_json, parse_markdown_to_ast
root = Path("..")
markdown = (root / "fixtures" / "merchant.md").read_text(encoding="utf-8")
export, _ = compile_to_json(parse_markdown_to_ast(markdown))
text = json.dumps(export, indent=2, ensure_ascii=False) + "\n"
(root / "fixtures" / "merchant.export.json").write_text(text, encoding="utf-8", newline="\n")
'@ | python -
```
</details>

#### Use a token from a terminal

The examples below use the Neon configuration on port 8000. For the local editor, use port 8767 and your local account.

```bash
curl -s -X POST http://127.0.0.1:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "you@example.com", "password": "your-password"}'
```

<details>
<summary>Windows PowerShell</summary>

```powershell
$login = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/v1/auth/login -ContentType "application/json" -Body (@{email="you@example.com"; password="your-password"} | ConvertTo-Json)
$login | ConvertTo-Json -Depth 5
```
</details>

**You should see:** a `token`, your `user` (`id`, `name`, `email`), and your `teams` with their projects. Capitalization in the email does not matter.

Create a project with the token, using a `team_id` from that reply:

```bash
curl -s -X POST http://127.0.0.1:8000/api/v1/projects \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{"name": "Token Demo", "team_id": <team_id>}'
```

<details>
<summary>Windows PowerShell</summary>

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/v1/projects -ContentType "application/json" -Headers @{Authorization="Bearer $($login.token)"} -Body (@{name="Token Demo"; team_id=$login.teams[0].team_id} | ConvertTo-Json)
```
</details>

**You should see:** the new project's `project_id` and `revision` 1. It also appears on your home page.

| Request | Response |
| --- | --- |
| Wrong password, or an email that is not registered | `401`, `Invalid email or password.`, and no token |
| Email or password missing or blank | `400`, naming the missing field |
| Missing, invalid, or expired token on a project request | `401`, no project data |
| Valid token, but the user is not on the project's team | `403` |

### What the content repository holds

Each project is one file, `teams/<team_id>/projects/<project_id>.md`, holding only its Markdown. The path never changes, and renaming a project or team does not move it. Only a change to the text creates a commit:

| Field | Value |
| --- | --- |
| Title | `docs(dialogue): create "Act 1" r2 by Leyan`, or `update` once the project has saved text |
| Author | The saver's display name, with `user-<id>@dialogue.invalid` as a fixed identifier that receives no mail |
| Committer | The GitHub account that owns the token |

The revision in a title can skip numbers, because saving only positions also advances it. A commit is not proof of a successful save: the database's commit SHA decides which version opens. The app does not import direct edits to the repository, and its next save can overwrite them, so do not fix dialogue on GitHub.

### Inspect the latest project in Neon

Run this read-only query in the Neon **SQL Editor**:

```sql
select p.id, p.name, p.revision, p.head_commit_sha, n.node_id, n.x, n.y
from projects_project p
left join projects_nodeposition n on n.project_id = p.id
where p.id = (select id from projects_project order by created_at desc limit 1)
order by n.node_id;
```

**You should see:** one row per saved node, with the project's revision, GitHub commit SHA, and coordinates.

### Django admin

Members are normally added on the team page. Django admin can also edit teams and memberships. From `backend/`, with the Python environment active, run `python manage.py createsuperuser --settings=config.settings_neon` on either platform and enter the requested details.
**You should see:** `Superuser created successfully.` Start with `./start.sh --neon` or `.\start.ps1 -Neon`, then sign in at [Django admin](http://127.0.0.1:8000/admin/).

![Django admin login](docs/images/project-api/admin-login.png)

The other person first registers in the app. Under **Teams > Team memberships**, select their account and your team, then save.
**You should see:** the new membership. That person can now open your team's projects.

![Adding a team membership](docs/images/project-api/admin-team-membership.png)

### Reset an environment's data

These commands run only by hand, and nothing in setup, start, migrate, or the tests calls them. Stop every backend using the environment first. Each command must name its target, and it stops if the loaded `.env` points anywhere else.

From `backend/`, with the Python environment active:

```bash
python manage.py reset_inventory --database-host HOST --database-name NAME --repository OWNER/NAME --branch BRANCH --output PRIVATE/manifest.json --backup PRIVATE/backup.dump --settings=config.settings_neon
python manage.py reset_dialogue_data --database-host HOST --database-name NAME --repository OWNER/NAME --branch BRANCH --manifest PRIVATE/manifest.json --result PRIVATE/result.json --settings=config.settings_neon
```

**You should see:** `reset_inventory` lists the rows and exact files to clear, and changes nothing. `pg_dump` must be installed for the backup. Keep `PRIVATE` outside this repository, because the files list private project data. `reset_dialogue_data` shows what it would do until you add `--execute`. With `--execute`, it refuses a manifest made without `--backup`, or whose backup file is missing or has changed since.

A reset removes the app's files in one ordinary commit, then clears accounts, teams, projects, positions, sessions, and admin logs in one transaction. It keeps the Git history, other files, the schema, migrations, permissions, and ID sequences. It stops if the database or branch changed after the inventory. To recover, restore the backup with `pg_restore` and run `restore_dialogue_files` with the same target and manifest: the two sides must match.

After a reset nobody can sign in. Everyone registers again, and someone must run `createsuperuser` again, as in [Django admin](#django-admin), before anyone can use Django admin.

### Old SQLite demo

From `backend/`, with the Python environment active:

```bash
python manage.py migrate --settings=config.settings && python manage.py runserver 127.0.0.1:8000 --settings=config.settings
```

<details>
<summary>Windows PowerShell</summary>

```powershell
python manage.py migrate --settings=config.settings
python manage.py runserver 127.0.0.1:8000 --settings=config.settings
```
</details>

**You should see:** the merchant editor at port 8000. This old demo will be removed later.

### Current limitations

- The parser uses a regex prototype. The planned Lark parser and full dialogue language are pending.
- Export compiles the last saved revision. With unsaved changes, the editor asks whether to save first or to export the editor text without saving. The JSON has no top-level `variables` list yet, because the dialogue script has no variable declarations. `[set: ...]` lines are exported in each node's `sequence`.
- The export's schema check is a short hand-written checker in `export_schema.py`, not a JSON Schema library. The version is `1.0`; the design document's API example shows `1.0.0`.
- Save stores text and positions without running the parser. Its `diagnostics` stays empty; positions for deleted nodes remain stored.
- Comments stay stored when their node is removed or renamed, and come back if a node with that ID returns. The editor only shows comments for nodes in the graph. Cleanup will be added together with position cleanup. Other people's new comments appear after **Refresh comments** or reopening the project.
- Layout direction resets when a project reopens.
- Browsers do not allow a custom dialog when a tab closes. Only **← Projects** offers save or discard; other ways of leaving use the browser's built-in prompt.
- Write the first node of a new project in Markdown before adding more nodes through the graph.
- **Log out** clears the cookie in that browser only. A token copied elsewhere stays valid until it expires.
- **Add member** tells any signed-in team member whether an email has an account.
- The service targets local development and demos. Registration is open.
