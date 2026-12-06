# UX redesign integration (US-39)

This branch brings the Sprint 4 UX redesign (`ux-redesign/code`) onto the current `development` branch (`0e035f0`, after US-08 playtest).

The redesign was built on `b87ad23`. Thirteen commits have landed on `development` since then, including playtest, password reset and line IDs. Each redesign file was merged three ways: the `b87ad23` base, `development`, and the redesign. 59 of the 66 files applied without conflicts. The other 7 were resolved by hand, as listed under [Merge decisions](#merge-decisions).

## Visual design

- **Colors:** navy ink (`#0e1822`), sky (`#6bb4ee`) and signal orange (`#ff5a1f`) replace the old blue (`#245c9a`). All colors, sizes, radii and shadows are tokens in `frontend/src/styles/tokens.css`.
- **Fonts:** Hanken Grotesk for the interface and Courier Prime for the Markdown script. Both are bundled through `@fontsource`, so nothing loads from Google Fonts.
- **Shared components:** buttons, fields, notices, menus, dialogs and avatars are defined once in `frontend/src/styles/components.css` and used on every page.
  - Button variants: primary, dark, danger, quiet danger, ghost, and small, large, block and icon sizes.
  - Disabled controls stay readable at 4.5:1 contrast.
- **Custom dropdowns:** `frontend/src/ui/listbox.ts` replaces the browser's native `<select>` and `<datalist>` popups with styled lists. The native elements stay in the page, so forms and existing code still work.
- **Brand mark:** a node-and-branches logo appears on the sign-in pages, the sidebar and the editor header.

## Sign-in pages

- **New layout:** log-in and register use a split screen (`accounts/auth.html`). The left side shows "Write the scene. Map every branch." above a live merchant sample graph, drawn by the editor's own graph component (`showcase.tsx`); you can drag its nodes. The form is on the right.
- **Log in:** redesigned, and it keeps everything `development` added:
  - "Forgot password?" link
  - show-password toggle
  - "Password changed" notice after a reset
  - email-format check, errors that clear as you type, and the password field clearing after a wrong password
- **Login script:** moved from inline in the template into the bundled `site.ts`.
- **Password-reset pages:** now share the redesigned layout. `reset.css` was rewritten to use the redesign's tokens.
- **`base.html`:** loads the Vite stylesheet instead of about 90 lines of inline CSS. It keeps the `extra_head` block that the reset pages need.

## Project library (home page)

- **Sidebar:** a team sidebar on every workspace page holds the logo, project search, **Recent**, the team list with project counts, a **New team** (+) button and an account menu. On narrow screens it folds into a **Menu** button.
- **Project cards:** projects appear as cards with a thumbnail of the dialogue graph (`projects/preview.py`), plus who saved last and when. Each card has **Rename** and **Delete** in a menu.
- **New pages:** **Recent** (`/recent/`) and **Search** (`/search/`).
- **Team view:** each team (`/?team=<id>`) has **Projects** and **Members** tabs. The **Members** tab replaces the old "Manage members" link.
- **Dialogs:** **New project** and **New team** open in in-app dialogs. New project pre-selects the team you're viewing.
- **Empty states:** "Create your first team" and "Start the first project".

## Team members page

- **Layout:** rebuilt on the sidebar layout, with the team name as the page title and a member list with avatars and a **You** badge.
- **Add members dialog:** accepts several emails at once, typed or pasted, separated by commas, semicolons or spaces. It keeps **From your other teams** suggestions and **Copy sign-up link** for unregistered emails.
- **Confirmations:** **Remove** and **Leave team** confirm in in-app dialogs.

## Editor

- **Header:** new single-row header with the logo, a breadcrumb (← Projects / team / project), Find, Playtest, save status, Export JSON, **Save** in orange, and an account button showing your avatar and name.
- **Toolbar:** uses the new button styles. **Connections** now has a **Choice text** field with inline errors.
- **Panels:**
  - The Markdown panel uses Courier Prime and shows a placeholder example when empty.
  - The problems panel sits inside the Markdown panel.
  - A notice area sits above the graph.
- **Phone layout:** Markdown and the graph share the screen through two tabs.
- **Empty project:** shows "Start your first scene" with **Insert example** and **+ New node**, so you can start from the graph without parsing first.
- **Dialogs:** connecting nodes by dragging opens an in-app dialog to pick player choice or automatic jump, instead of the browser's `confirm` and `prompt`. Errors now appear as in-app notices instead of `alert`.
- **Start-node warning:** parsing a dialogue with no starting node shows a warning notice with a **Choose starting nodes** action.
- **Graph styles:** nodes, connections, labels and the legend are restyled in `dialogue-graph.css` and `editor.css`.

## Backend changes that support the redesign

- **Database:** migration `projects/0003_project_saved_at_saved_by_preview` adds `Project.saved_at`, `Project.saved_by` and `Project.preview`. Saving a project now records who saved it and stores the thumbnail data.
- **New modules:**
  - `projects/library.py`: card lists, one query each
  - `projects/preview.py`: thumbnail graphs
  - `projects/templatetags/workspace.py`: sidebar
  - `editor/templatetags/ui.py`: initials, team colors, and the Vite tags `vite_styles` and `vite_script`
- **Build:** `editor/assets.py` and `vite.config.ts` now build three entries: `main.tsx` (editor), `site.ts` (account, team and project pages) and `showcase.tsx` (log-in graph).
- **Templates:** account, project and team templates were rebuilt. New partials: `_sidebar`, `_team_tabs`, `_thumbnail`, `_saved_by`, `workspace`.
- **New tests:** `test_library`, `test_preview`, `test_sidebar`, `test_migrations`, `test_concurrency`, plus updated page tests.

## Merge decisions

These files needed manual merging. Where both branches had solved the same problem, I kept `development`'s working behavior and gave it the redesign's styling.

| File | Resolution |
| --- | --- |
| `frontend/package.json`, `package-lock.json` | Kept both sets of dependencies: `development`'s Tailwind and UI components, and the redesign's fonts. Regenerated the lockfile. |
| `components/DialogueGraph.tsx` | Kept `development`'s read-only graph during playtest and the redesign's connection dialog and `focusable` option. |
| `accounts/base.html` | Used the redesign version and kept the `extra_head` block. |
| `accounts/login.html` | Used the redesign layout and added back `development`'s password-reset features. Its newer client-side checks moved into `site.ts`, since keeping both scripts would have submitted every login twice. |
| `accounts/reset/base.html`, `reset.css` | Moved the reset pages into the redesign's sign-in layout and restyled them with its tokens. These files weren't in the redesign. |
| `editor/index.html` | Used the redesign header and panels. Added back `development`'s Playtest button, its newer problems panel (count, hide and toggle buttons), and the playtest and continuity status areas in the graph footer. |
| `main.tsx` (9 conflicts) | **New node:** kept `development`'s inline New node form, which has browser tests, instead of the redesign's dialog, and styled it to the redesign. The empty-project **+ New node** button opens that form. **Connections:** used the redesign's dialog, turned off during playtest. **Toolbar:** used `development`'s layout with the redesign's classes, keeping the short "Start" and "Links" labels that stop it wrapping, with continuity status in the footer. **Parsing:** kept `development`'s parse results for playtest and added the redesign's error notices and start-node warning. |
| `styles/ui.css` | Pointed `development`'s Tailwind colors, used by the playtest panel and the New node form, at the redesign's tokens instead of the old blue. |
| `projects/test_pages.py`, `teams/test_pages.py` | Three assertions checked old page markup. The redesign's README listed them as still failing. They now check the same facts in the new markup: the team list, member count, Members link and current team. |

## Other changes made during integration

- **A node's loop to itself follows the node when dragged.** Before, a node's loop back to itself (such as "Keep browsing." on `Node_Browse_Shop`) was routed under every node in its column. Dragging the node up or down left the loop and its label behind. Now it clears only its own node and any neighbor too close to fit the loop and its label (`selfLoopObstacles` in `graph/toFlow.ts`, used by `LoopEdge.tsx` and `graph/labels.ts`). The auto layout looks the same; once a node is dragged clear, its loop hugs it and moves with it. A unit test covers this in `graph/toFlow.test.ts`. Loops between two different nodes still route around everything in their span.
- **Hidden buttons stay hidden.** The redesign's `.btn` style sets `display: inline-flex`, which overrode the `hidden` attribute. After a member lost access to a project, **Load latest version** still showed even though it could not work. `components.css` now hides `.btn[hidden]`.
- **Login returns 204 again.** The bundled login script now sends `Prefer: return=minimal`, as `development`'s inline script did, so a successful login gets an empty 204 response.
- **Browser tests updated for the new pages.** No test was removed; each one checks the same behavior through the new markup.
  - Field labels are "Email" and "Password", without colons.
  - After sign-up, the tests check for the **Workspace** sidebar instead of the old "Your projects" heading. They open the **New project** dialog before filling in the name.
  - Log out is in the **Account** menu.
  - `team.spec.ts` was rewritten for the new team pages:
    - teams are created in the **New team** dialog and opened from the sidebar;
    - members are reached through the **Members** tab and added through the **Add members** dialog, by searching and picking a person;
    - "Copy sign-up link", "From your other teams" and "Already a member" are checked inside the dialog;
    - the team pre-selected in New project is checked in the custom Team dropdown.
  - `us19.spec.ts` (node colours, merged from `development` after the redesign) got the same sign-up and New project fixes.
  - Wording follows the redesign: "Dialogue (required)", "Enter your email.", and the new conflict message.
  - Error messages for loading and signing out are checked in the editor's notice bar, where they now appear.

- **Node comments restyled.** The comments block under the node details had no side padding, a label beside its text box, plain browser buttons and doubled divider lines. It now uses the same inset, fields and buttons as the node form, shows comments as cards, and scrolls on its own so it doesn't squash the form.

## Known gaps

These come from the redesign's own README and are still open:

- The Find button still uses the old styles.
- Three browser confirm boxes remain: deleting a graph selection, discarding an unsent comment, and deleting a comment.
- `validateNewNode` in `editor/newNode.ts` is tested but no longer used, because the editor kept `development`'s New node form.

## Test results

- Backend: 441 tests, all passing (9 skipped).
- Frontend: typecheck clean, 214 unit tests passing, build succeeds.
- Browser tests: 87 passing, including the 4 US-19 tests (`npm run build`, then `npm run test:e2e`).
- Backend tests run with `--settings=config.settings_auth_test`. The default settings leave out the teams app.

## Running it

```bash
cd frontend && npm install
cd ../backend && python manage.py migrate
cd .. && ./start.sh
```
