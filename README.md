# Dialogue Scripting Tool

Write branching game dialogue in Markdown or edit it as a node graph. Playtest different paths in your browser, then export validated JSON for your game engine.

[Open the editor on AWS](https://dialogue-scripting-tool.rg0re63n82xy0.us-east-2.cs.amazonlightsail.com/) to log in or create an account.

| Final Project | Group 6 |
| --- | --- |
| **Members** | Shutong Ji, Swarna Sweth, Aryan Navin, Leyan Huang, Jay Stadelman |
| **Course** | CS-GY 6063 Software Engineering I, Section I2, Fall 2026 |
| **Instructor** | Raz Saremi |
| **Date** | December 15, 2026 |

## AI-use disclosure

| Project stage | How we used AI |
| --- | --- |
| Requirements | Gemini took meeting notes. ChatGPT flagged duplicate user stories. Claude Opus 5.5 counted stories by priority, checked the totals against the backlog, and summarized them in the review log. |
| Design | Claude Sonnet 5.5 helped us find references on file storage for Markdown and JSON, and on database transactions in Django. |
| Implementation and testing | ChatGPT helped us debug the Markdown parser, implement keyboard shortcuts for delete and undo, and troubleshoot Playwright tests. Claude Opus 5.5 helped us fix a bug that made nodes disappear after parsing. |
| Final project | ChatGPT 6.2 Astra helped us research how to limit each node to one speaker. GPT 6.3 Astra helped us build the Markdown tutorial and link completed stories to automated tests in the final report. |

## Quick start

### Before you start

Install Git, Python 3.12, and Node.js 22.12 or later with npm. On Windows, include the Python launcher (`py`).

Local mode uses SQLite and keeps dialogue in memory. You can run the demo without an `.env` file, a Neon account, or a GitHub token.

### Run locally

If you already have a local copy, open the repository root in a terminal. Otherwise, clone the repository.

```sh
git clone https://github.com/stadej01/SE1_GroupProject.git
cd SE1_GroupProject
```

| Platform | Start the app from the repository root |
| --- | --- |
| macOS or Linux | `./start.sh` |
| Windows PowerShell | `.\start.ps1` |

If PowerShell blocks the script, run `powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1` for this launch.

The script installs the [Python dependencies](backend/requirements.txt) and [frontend dependencies](frontend/package.json), builds the editor, and creates the database. When Django starts, open [the local editor](http://127.0.0.1:8767/). Keep the terminal open.

### Try the sample dialogue

1. Click **Create an account** and complete the form. The app opens your team page.
2. Click **New project**, enter `Merchant`, and click **Create project**.
3. Click **Insert example**, then **Parse**. The graph shows `Node_Greeting` and `Node_Shop` with two connections.
4. Click **Save**. When the status reads **Saved**, refresh the page. Both nodes and the Markdown should reappear.
5. Click **Export JSON** to download the dialogue.

For a longer scene, open [the merchant dialogue](fixtures/merchant-playtest.md) in a text editor. Paste the Markdown into an empty project and click **Playtest**.

**Export your work before you stop the server.** Pressing `Ctrl+C` clears local accounts and projects.

## Run the tests

Open a new terminal in the repository root. If you followed [Quick start](#quick-start), skip the setup column. Activate the Python environment so Playwright can start Django.

| Platform | Set up the project | Activate the Python environment |
| --- | --- | --- |
| macOS or Linux | `./setup.sh` | `source backend/.venv/bin/activate` |
| Windows PowerShell | `.\setup.ps1` | `.\backend\.venv\Scripts\Activate.ps1` |

Leave ports `8765` and `8766` free for Playwright. On Linux, use `npx playwright install --with-deps chromium` for the Chromium installation step.

Run all three suites in the same terminal.

```sh
cd backend
python manage.py test --settings=config.settings_auth_test
cd ../frontend
npm test
npx playwright install chromium
npm run test:e2e
```

| Suite | What it checks |
| --- | --- |
| [Django](backend/projects/tests.py) | Team access, project saves, revision conflicts, and blocked exports for missing targets |
| [Frontend unit tests](frontend/src/editor/) | Graph edits, search, and Playtest conditions |
| [Playwright](frontend/e2e/) | Account creation, project reloads, undo, the tutorial, Playtest, and JSON downloads |

The default setup skips eight concurrency tests that need PostgreSQL and one access log test that needs Gunicorn. [GitHub Actions](.github/workflows/ci.yml) runs the full suite.

<details>
<summary>Run the full backend suite with local PostgreSQL</summary>

Use a local PostgreSQL server and a role that can create databases. Django creates and drops a separate test database. Keep the Python environment active and start in `backend/`.

Set `INTEGRATION_DATABASE_URL` to your local connection URL. Replace `USER` with your PostgreSQL role.

| Platform | Set the database URL |
| --- | --- |
| macOS or Linux | `export INTEGRATION_DATABASE_URL=postgresql://USER@127.0.0.1:5432/postgres` |
| Windows PowerShell | `$env:INTEGRATION_DATABASE_URL = "postgresql://USER@127.0.0.1:5432/postgres"` |

```sh
python -m pip install -r requirements-deploy.txt
python manage.py test --settings=config.settings_postgres_test
```

</details>

<details>
<summary>Optional setup for Neon and GitHub</summary>

For persistent storage, use your own Neon database and a private GitHub repository with an initial commit on `main`. Never commit `.env` or run tests with `config.settings_neon`.

1. Run the setup script and activate the Python environment as described in [Run the tests](#run-the-tests).
2. If you have no `.env` file, copy [`.env.example`](.env.example) to `.env` in the repository root.
3. For a new environment, run `python -c "import secrets; print(secrets.token_urlsafe(50))"` once. Set `DJANGO_SECRET_KEY` to the output.
4. Set `DATABASE_URL` to the direct Neon connection URL with `sslmode=require`.
5. Set `GITHUB_REPOSITORY` to `owner/name`. Set `GITHUB_TOKEN` to a token with **Contents** read and write access to that repository only.
6. Run `python backend/manage.py migrate --settings=config.settings_neon` from the repository root.
7. On macOS or Linux, run `./start.sh --neon`. In Windows PowerShell, run `.\start.ps1 -Neon`.
8. Open [the editor with persistent storage](http://127.0.0.1:8000/).

</details>
