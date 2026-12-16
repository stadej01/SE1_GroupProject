import { mountSyntaxGuide, practiceSheets } from "./editor/syntaxGuideController";
import { matchLocation, type SearchSelection } from "./editor/search";
import { mountPlaytest } from "./editor/playtestController";
import { mountNewNodeForm } from "./editor/NewNodeForm";
import type { PlaytestRun } from "./editor/playtest";
import type { PlaytestGraphMarks } from "./components/DialogueNode";
import { mountSearch } from "./editor/searchController";
import "vite/modulepreload-polyfill";
import { createRoot } from "react-dom/client";
import type { Diagnostic, DialogueGraph as Graph, GraphNode, GraphEdge } from "./graph/contract";
import { DialogueGraph } from "./components/DialogueGraph";
import { CommentCountContext, EditingNodeContext } from "./components/DialogueNode";
import { sourceRange } from "./editor/source";
import { patchNodeSource } from "./editor/patchNode";
import { appendNode, appendConnection, hasContentAfter, removeConnection, locateNode, setStartNodes, setEndNodes } from "./editor/graphEdits";
import { validateChoiceText } from "./editor/newNode";
import { EXAMPLE_MARKDOWN, canInsertExample, lineCountLabel } from "./editor/example";
import { createStore, initializeEditor } from "./project/store";
import { applyLayout } from "./project/layout";
import { readCsrfToken } from "./project/csrf";
import { isDirty, canApplySubmittedSource } from "./project/dirty";
import { isMembershipDenied, ProjectRequestError, createComment, deleteComment, listComments, updateComment, type NodeComment, type ProjectSnapshot } from "./project/api";
import { COMMENT_MAX_LENGTH, byNode, canModify, commentCounts, commentErrorMessage, commentStore, hasUnsentText, remove, upsert, type CommentOperation } from "./project/comments";
import { projectErrorNotice, type ErrorNotice } from "./project/errors";
import { showErrorNotice } from "./project/status";
import { createRequest } from "./project/request";
import { mountPanelDivider } from "./project/panelDivider";
import { mountToolbarMenus } from "./project/toolbarMenus";
import { GRAPH_TOOLBAR_HTML } from "./editor/graphToolbarMarkup";
import { validateCondition } from "./editor/connectionCondition";
import { mountLeaveDialog, shouldConfirmLeave } from "./project/leaveDialog";
import { deleteSelection, inspectDeletion } from "./editor/deleteSelection";
import { ExportBlockedError, downloadBlob, exportErrorNotice, exportProject } from "./project/export";
import { askExportChoice } from "./project/exportDialog";
import { loadLatest, mountConflictRecovery } from "./project/conflict";
import { confirmDialog, openFormDialog } from "./ui/dialogs";
import { enhanceSelect, enhanceSuggestions } from "./ui/listbox";
import "./styles/tokens.css";
import "./styles/components.css";
import "./editor.css";
import "./editor/search.css";
import "./editor/playtestWorkspace.css";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing editor element: ${id}`);
  return found as T;
}

const app = element("editor");
const workspace = element("workspace");
const source = element<HTMLTextAreaElement>("markdown-source");
const parseButton = element<HTMLButtonElement>("parse-button");
const saveButton = document.querySelector<HTMLButtonElement>("#save-button");
const exportButton = document.querySelector<HTMLButtonElement>("#export-button");
const exportDialog = document.querySelector<HTMLDialogElement>("#export-dialog");
const parseStatus = element("parse-status");
const saveStatus = element("save-status");
const graphCount = element("graph-count");
const lineNumbers = element("line-numbers");
const selection = element("source-selection");
const alertBar = element("editor-alert");
const alertText = element("editor-alert-text");
const graphNotice = element("graph-notice");
const lineMark = document.createElement("div");
lineMark.id = "source-line-mark";
lineMark.className = "source-line-mark";
lineMark.hidden = true;
source.parentElement!.append(lineMark);
let markedLines: { first: number; last: number } | null = null;
const diagnosticPanel = element("diagnostics-panel");
const diagnosticList = createRoot(element("diagnostics"));
const getCsrfToken = () => readCsrfToken(document.cookie, app.dataset.csrfCookie!);
const request = createRequest(getCsrfToken);
const practice = app.hasAttribute("data-tutorial") ? practiceSheets(app.dataset.userId!, () => localStorage) : undefined;
let practiceTimer: number | undefined;
function flushPractice() {
  clearTimeout(practiceTimer);
  practice?.write(pendingMarkdown ?? source.value);
}
function schedulePractice() {
  if (!practice) return;
  clearTimeout(practiceTimer);
  practiceTimer = window.setTimeout(flushPractice, 400);
}
if (practice) window.addEventListener("pagehide", flushPractice);
const store = createStore({ openUrl: app.dataset.openUrl, saveUrl: app.dataset.saveUrl, savePractice: practice?.write, getCsrfToken, request });
const accountTrigger = document.querySelector<HTMLButtonElement>("#account-trigger");
const accountMenu = document.querySelector<HTMLElement>("#editor-account-menu");
function positionAccountMenu() {
  if (!accountMenu || !accountTrigger) return;
  const box = accountTrigger.getBoundingClientRect();
  accountMenu.style.top = `${box.bottom + 5}px`;
  accountMenu.style.right = `${document.documentElement.clientWidth - box.right}px`;
}
accountMenu?.addEventListener("beforetoggle", event => {
  if ((event as ToggleEvent).newState === "open") positionAccountMenu();
});
window.addEventListener("resize", () => {
  if (accountMenu?.matches(":popover-open")) positionAccountMenu();
});
const logoutForm = document.querySelector<HTMLFormElement>("#logout-form");
logoutForm?.addEventListener("submit", () => {
  logoutForm.querySelector<HTMLInputElement>('input[name="csrfmiddlewaretoken"]')!.value = getCsrfToken();
});
const root = createRoot(element("graph-root"));
const searchTrigger = element<HTMLButtonElement>("find-dialogue");
const searchPanel = element("dialogue-search");
const playtestPanel = element("playtest-panel");
const playtestTrigger = element<HTMLButtonElement>("playtest-trigger");
const search = mountSearch({
  trigger: searchTrigger, panel: searchPanel, source, gutter: lineNumbers,
  pendingMarkdown: () => editingGraph ? pendingMarkdown : null,
  onOpen() { accountMenu?.hidePopover(); guide.suspend(); },
  onClose() { if (!playtest.isOpen) guide.resume(); },
  onSelect: revealSearchMatch,
});

function revealSearchMatch({ current: hit }: SearchSelection) {
  if (hit && !hasUnappliedNodeEdits()) { nodePanel.hidden = true; workspace.classList.remove("has-inspector"); }
  if (hit) clearLineMark();
  refreshDeleteButton();
  if (hit) selection.textContent = [matchLocation(hit), hit.node].filter(Boolean).join(" · ");
  else if (!markedLines) updatePosition();
  if (editingGraph) renderGraph();
}

function refreshSearch() {
  parseButton.toggleAttribute("data-pending", pendingMarkdown !== null);
  search.refresh();
  guide.refresh();
}
const positions = new Map<string, { x: number; y: number }>();
let revision = Number(app.dataset.revision);
let savedSource = source.value;
let graphSource: string | null = null;
let generation = 0;
let parseRequest: AbortController | undefined;
let continuityRequest: AbortController | undefined;
let continuityGeneration = 0;
let lastContinuitySource: string | null = null;
let continuityButtonElement: HTMLButtonElement | null = null;
let continuityStatusElement: HTMLElement | null = null;
let playRun: PlaytestRun | null = null;
let playSource = "";
let playSelection: string | null = null;
let playPreview: PlaytestGraphMarks["preview"] = null;
let selectedNode: GraphNode | null = null;
let selectedNodeIds = new Set<string>();
let selectedEdgeIds = new Set<string>();
let editingGraph: Graph | null = null;
let pendingMarkdown: string | null = null;
let selectedNodeId: string | null = null;
let verticalLayout = false;
let rotateLabels = false;
let graphRenderVersion = 0;
let positionVersion = 0;
let savedPositionVersion = 0;
let activeSave: Promise<boolean> | null = null;
let leavingAfterSave = false;
const commentsUrl = app.dataset.openUrl ? app.dataset.commentsUrl : undefined;
const currentUserId = app.dataset.userId ? Number(app.dataset.userId) : null;
let comments = commentStore();
const commentDrafts = { added: new Map<string, string>(), edited: new Map<string, string>() };
let discardingComments = false;
function hasUnsentComment() {
  return hasUnsentText(commentDrafts, comments, editingGraph && new Set(editingGraph.nodes.map(node => node.id)));
}
let projectAccessLost = false;

type UndoSnapshot = {
  graph: Graph;
  markdown: string | null;
  sourceText: string;
  positions: Map<string, { x: number; y: number }>;
};

const undoStack: UndoSnapshot[] = [];

function captureUndoState() {
  if (!editingGraph) return;

  undoStack.push({
    graph: structuredClone(editingGraph),
    markdown: pendingMarkdown,
    sourceText: source.value,
    positions: new Map(
      [...positions].map(([id, pos]) => [id, { ...pos }])
    )
  });

  // Limit history to 50 actions
  if (undoStack.length > 50) {
    undoStack.shift();
  }
}


function undoLastAction() {
  if (playRun || !editingGraph || undoStack.length === 0) return;

  // Don't discard unapplied changes in the node editor
  if (warnAboutUnappliedEdits()) return;

  // Retrieve the most recent snapshot
  const previous = undoStack.pop()!;

  editingGraph = previous.graph;

  // Was the graph already synced before Undo?
  const wasSynced = pendingMarkdown === null;

  if (wasSynced) {
    // Undo after Parse: restore the correct Markdown and graph.
    source.value = previous.markdown ?? previous.sourceText;
    pendingMarkdown = null;
    graphSource = source.value;
  } else {
    // Undo before Parse: preserve manual synchronization.
    source.value = previous.sourceText;
    pendingMarkdown = previous.markdown;
    graphSource = previous.sourceText;
  }

  updateLines();

  // Restore node positions
  positions.clear();
  for (const [id, pos] of previous.positions) {
    positions.set(id, { ...pos });
  }

  // Clear selection and close the node editor
  selectedNodeIds.clear();
  selectedEdgeIds.clear();
  selectedNode = null;
  selectedNodeId = null;
  nodePanel.hidden = true;
  workspace.classList.remove("has-inspector");
  clearLineMark();

  // Refresh the graph
  graphChanged("Last deletion undone");
}


function invalidateContinuity() {
  continuityGeneration++;
  continuityRequest?.abort();
  continuityRequest = undefined;
  if (continuityButtonElement) continuityButtonElement.disabled = false;
  if (continuityStatusElement && lastContinuitySource !== null) {
    continuityStatusElement.textContent = "Markdown changed — check continuity again";
  }
  lastContinuitySource = null;
}

let editorReady = false;
function hasUnsavedChanges() {
  return isDirty({ source: source.value, savedSource, pendingMarkdown, project: store.project,
    positionVersion, savedPositionVersion });
}

// The top bar shows a short state; the explanation of an error goes in the bar below it.
type SaveState = "clean" | "dirty" | "busy" | "error";
function setSaveState(text: string, state: SaveState) {
  saveStatus.textContent = text;
  saveStatus.dataset.state = state;
  saveStatus.dataset.error = String(state === "error");
}
function updateSaveStatus(cleanLabel = "Saved") {
  if (practice) { saveStatus.textContent = "Practice sheet"; saveStatus.dataset.state = "practice"; return; }
  saveStatus.dataset.dirty = String(hasWorkToKeep());
  if (saveStatus.dataset.error === "true") return;
  if (hasWorkToKeep()) setSaveState("Unsaved changes", "dirty");
  else setSaveState(cleanLabel, "clean");
}
function showAlert(notice: ErrorNotice) {
  showErrorNotice(alertText, notice, app.dataset.loginUrl);
  alertBar.hidden = false;
}
function hideAlert() {
  alertBar.hidden = true;
  alertText.replaceChildren();
}

// Graph messages that used to be browser alerts. They never block the page.
function notify(message: string, tone: "error" | "warning" = "error", action?: { label: string; run(): void }) {
  graphNotice.replaceChildren();
  graphNotice.dataset.tone = tone;
  const text = document.createElement("p");
  text.textContent = message;
  graphNotice.append(text);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm";
    button.textContent = action.label;
    button.addEventListener("click", () => { clearNotice(); action.run(); });
    graphNotice.append(button);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.className = "btn btn-ghost btn-sm btn-icon";
  close.setAttribute("aria-label", "Dismiss message");
  close.textContent = "×";
  close.addEventListener("click", clearNotice);
  graphNotice.append(close);
  graphNotice.hidden = false;
}
function clearNotice() {
  graphNotice.hidden = true;
  graphNotice.replaceChildren();
}

function graphChanged(message: string) {
  playtest.refreshSource(pendingMarkdown ?? source.value);
  invalidateContinuity();
  showDiagnostics([]);
  parseStatus.textContent = pendingMarkdown === null ? "In sync" : "Graph edits pending";
  parseStatus.title = message;
  graphRenderVersion++;
  updateSaveStatus();
  refreshSearch();
  renderGraph();
}
function renderGraph(refreshTools = true) {
  if (refreshTools) refreshConnectionOptions();
  const graph = playRun?.script.graph ?? editingGraph;
  if (!graph) return;
  const selected = playSelection && graph.nodes.find(node => node.id === playSelection);
  const selectedFooter = element("playtest-selection");
  const showSelection = !!(selected && playRun && playSource === source.value);
  selectedFooter.textContent = showSelection && selected ? `Selected ${selected.id} · Ln ${selected.source_line}–${selected.source_end_line}` : "";
  selectedFooter.hidden = !showSelection;
  element("graph-summary").hidden = showSelection;
  graphCount.textContent = `${graph.nodes.length} nodes · ${graph.edges.length} connections`;
  const marks = playRun && { run: playRun, selected: playSelection, preview: playPreview };
  root.render(<CommentCountContext.Provider value={commentCounts(comments.values())}><EditingNodeContext.Provider value={nodePanel.hidden ? null : selectedNodeId}><DialogueGraph key={graphRenderVersion + (verticalLayout ? 100000 : 0) + (rotateLabels ? 200000 : 0)} graph={graph} playtest={marks} savedPositions={positions}
  selection={search.selection} graphMarkdown={playRun ? playSource : pendingMarkdown ?? source.value} findReferences={search.open} vertical={verticalLayout} rotateLabels={rotateLabels}
  onSelectEdge={selectEdge}
  onSelectionChange={(nodes, edges) => {
    selectedNodeIds = new Set(nodes);
    selectedEdgeIds = new Set(edges);
    refreshDeleteButton();
  }}
  onPaneClick={() => {
    if (!playRun) { dismissNodeEditor(); return; }
    playSelection = null;
    if (playRun.sourceLine) showPlayLine(playRun.sourceLine);
    renderGraph(false);
  }}
    onSelectNode={selectNode} onMoveNode={(id, position) => {
      if (playRun) return;
      positions.set(id, { ...position });
      positionVersion++;
      updateSaveStatus();
    }}
    onRequestConnection={playRun ? undefined : (from, to) => { void requestConnection(from, to); }} /></EditingNodeContext.Provider></CommentCountContext.Provider>);
}

async function requestConnection(from: string, to: string) {
  if (!editingGraph) return;
  if (from === to && !(await confirmDialog({
    title: `Connect ${from} to itself?`,
    text: "The new connection leads back into the same node.",
    confirmLabel: "Connect",
  }))) return;
  const values = await openFormDialog({
    title: `Connect ${from} to ${to}`,
    fields: [
      { name: "kind", label: "Type", value: "choice",
        options: CONNECTION_KINDS },
      { name: "label", label: "Choice text", value: "Continue", required: true, showWhen: current => current.kind === "choice" },
      { name: "condition", label: "Condition", optional: true, placeholder: "e.g. gold >= 50", help: CONDITION_HELP },
    ],
    submitLabel: values => values.kind === "midJump" ? "Next" : "Connect",
    validate: (current): Record<string, string> => {
      const errors: Record<string, string> = {};
      const label = validateChoiceText(current.kind, current.label);
      if (label) errors.label = label;
      const condition = validateCondition(pendingMarkdown ?? source.value, from, current.condition);
      if (condition) errors.condition = condition;
      return errors;
    },
  });
  if (!values) return;
  await connectByKind(from, to, values.kind as ConnectionKind, values.label, values.condition, notify);
}

const CONDITION_HELP = "Same syntax as [if …] in the Markdown. Leave empty to always allow this connection.";

const CONNECTION_KINDS = [
  { value: "choice", label: "Player choice" },
  { value: "jump", label: "Automatic jump" },
  { value: "midJump", label: "Mid-dialogue jump" },
];
type ConnectionKind = "choice" | "jump" | "midJump";

/** Create a connection; a mid-dialogue jump first asks after which line it goes. */
async function connectByKind(from: string, to: string, kind: ConnectionKind, label: string, condition: string, report: (message: string) => void) {
  try {
    if (kind !== "midJump") {
      createConnection(from, to, kind, kind === "choice" ? label.trim() : "", { condition });
      return;
    }
    const afterLine = await pickJumpLine(from, to);
    if (afterLine !== null) createConnection(from, to, "jump", "", { afterLine, condition });
  } catch (error) { report(error instanceof Error ? error.message : "Cannot connect nodes."); }
}

/** Ask which dialogue line of `from` the jump should follow. Null when cancelled. */
async function pickJumpLine(from: string, to: string): Promise<number | null> {
  const dialogue_lines = locateNode(pendingMarkdown ?? source.value, from).dialogue_lines ?? [];
  if (!dialogue_lines.length) throw new Error(`${from} has no dialogue lines to jump after.`);
  const shorten = (text: string) => text.length > 60 ? `${text.slice(0, 59)}…` : text;
  const values = await openFormDialog({
    title: `Jump from ${from} to ${to}`,
    text: "Choose the line after which the dialogue jumps. Lines after it are skipped when the jump is taken.",
    fields: [{
      name: "line", label: "Jump after", value: String(dialogue_lines[0].source_line),
      options: dialogue_lines.map(line => ({ value: String(line.source_line), label: `Ln ${line.source_line} · ${line.speaker}: ${shorten(line.text)}` })),
    }],
    submitLabel: "Connect",
  });
  return values ? Number(values.line) : null;
}

element("graph-root").addEventListener("pointerdown", event => {
  if (event.shiftKey && event.target instanceof Element && event.target.closest(".react-flow__node, .react-flow__edge")) search.pause();
}, true);
function selectEdge(edge: GraphEdge) {
  search.pause();
  const selector = toolbar.querySelector<HTMLSelectElement>("#connection-delete");
  if (selector) selector.value = edge.id;
  if (!pendingMarkdown && (playRun ? playSource : graphSource) === source.value && edge.source_line > 0) markLines(edge.source_line);
  else clearLineMark();
}
function deleteConnection() {
  if (!editingGraph || graphSource !== source.value) { notify("Parse valid Markdown before editing connections.", "warning"); return; }
  const selector = toolbar.querySelector<HTMLSelectElement>("#connection-delete")!;
  const edge = editingGraph.edges.find(item => item.id === selector.value);
  if (!edge) { notify("Select a connection to delete.", "warning"); return; }
  try {
    const updated = removeConnection(pendingMarkdown ?? source.value, edge);
    pendingMarkdown = updated;
    editingGraph = { ...editingGraph, edges: editingGraph.edges.filter(item => item.id !== edge.id) };
    graphChanged("Connection deleted");
  } catch (error) { notify(error instanceof Error ? error.message : "Unable to delete connection."); }
}

// An empty project offers an example and a first node instead of an error.
function isBlankProject() {
  return !practice && editorReady && canInsertExample(source.value, pendingMarkdown) && !editingGraph;
}
function EmptyStart() {
  return (
    <div className="empty-state empty-start">
      <h3>Start your first scene</h3>
      <p>Write a node in the Markdown, add one from the graph, or insert a short example.</p>
      <div className="empty-actions">
        {app.dataset.tutorialUrl && <a className="btn btn-dark btn-lg" href={app.dataset.tutorialUrl} target="_blank" rel="noopener">Start tutorial</a>}
        <button type="button" className={app.dataset.tutorialUrl ? "btn btn-lg" : "btn btn-dark btn-lg"} onClick={insertExample}>Insert example</button>
        <button type="button" className="btn btn-lg" onClick={newNode}>+ New node</button>
      </div>
    </div>
  );
}


function deleteGraphSelection() {
  if (search.selection.current) return;
  if (!editingGraph || graphSource !== source.value) {
    window.alert("Parse valid Markdown before deleting.");
    return;
  }

  if (warnAboutUnappliedEdits()) return;

  const impact = inspectDeletion(
    editingGraph,
    selectedNodeIds,
    selectedEdgeIds
  );

  if (!impact.nodes.length && !impact.edges.length) return;

  // Confirm when deleting nodes will affect connections.
  if (impact.connected.length || impact.startNodes.length) {
    const message = [
      `Deleting nodes: ${impact.nodes.join(", ")}`,
      "",
      "Connections that will be removed:",
      ...impact.connected.map(edge =>
        `- ${edge.source} → ${edge.target} (${edge.kind})`
      ),
      "",
      "Nodes referencing the deleted nodes:",
      ...[...new Set(impact.incoming.map(edge => edge.source))]
        .map(id => `- ${id}`),
      "",
      "Continue with deletion?"
    ].join("\n");

    if (!window.confirm(message)) return;
  }

  try {
    const result = deleteSelection(
      pendingMarkdown ?? source.value,
      editingGraph,
      selectedNodeIds,
      selectedEdgeIds
    );

    // Save the current state before applying deletion
    captureUndoState();
    pendingMarkdown = result.markdown;
    editingGraph = result.graph;

    for (const id of result.impact.nodes) {
      positions.delete(id);
    }

    selectedNodeIds.clear();
    selectedEdgeIds.clear();
    selectedNode = null;
    selectedNodeId = null;
    nodePanel.hidden = true;
    workspace.classList.remove("has-inspector");
    clearLineMark();

    graphChanged("Selected items deleted");

  } catch (error) {
    window.alert(
      error instanceof Error
        ? error.message
        : "Unable to delete selection."
    );
  }
}

function emptyGraph(message: string, title = "Your story, connected.") {
  graphSource = null;
  selectedNode = null;
  editingGraph = null;
  refreshSearch();
  if (playRun) {
    renderGraph();
    return;
  }
  root.render(isBlankProject() ? <EmptyStart /> : <div className="empty-state"><span className="empty-glyph" aria-hidden="true">↳</span><h3>{title}</h3><p>{message}</p></div>);
  element("playtest-selection").hidden = true;
  element("graph-summary").hidden = false;
  graphCount.textContent = "Not parsed";
  refreshConnectionOptions();
}
function insertExample() {
  if (!canInsertExample(source.value, pendingMarkdown)) return;
  source.value = EXAMPLE_MARKDOWN;
  source.dispatchEvent(new Event("input"));
  parseStatus.textContent = "Example inserted — press Parse to see the graph";
  showPane("source");
  source.focus();
  source.setSelectionRange(0, 0);
}

function updatePosition() {
  const before = source.value.slice(0, source.selectionStart);
  const lines = before.split("\n");
  const documentLines = source.value.split("\n");
  let owner = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    const heading = /^\s*#\s+([^\s]+)\s*$/.exec(documentLines[i]);
    if (heading) { owner = heading[1]; break; }
  }
  selection.textContent = `Ln ${lines.length}, Col ${[...lines[lines.length - 1]].length + 1}${owner ? " · " + owner : ""}`;
}

function updateLines() {
  const count = source.value.split("\n").length;
  if (lineNumbers.children.length !== count) {
    const rows = document.createDocumentFragment();
    for (let i = 1; i <= count; i++) {
      const number = document.createElement("span");
      number.textContent = String(i);
      rows.append(number);
    }
    lineNumbers.replaceChildren(rows);
  }
  element("line-count").textContent = lineCountLabel(count);
  lineNumbers.scrollTop = source.scrollTop;
  clearLineMark();
}

function selectLines(first: number, last = first, label?: string) {
  const range = sourceRange(source.value, first, last);
  source.setSelectionRange(range.start, range.end);
  const lineHeight = parseFloat(getComputedStyle(source).lineHeight);
  source.scrollTop = Math.max(0, (first - 3) * lineHeight);
  lineNumbers.scrollTop = source.scrollTop;
  selection.textContent = `Ln ${first}, Col 1${label ? ` · ${label}` : ""}`;
}

// An error's line takes the user into the Markdown box to fix it.
function jumpToLine(line: number) {
  showPane("source");
  source.focus();
  selectLines(line);
}

// A graph selection only marks its lines. Focus stays out of the Markdown box,
// or the next key press would replace them and become a saved edit.
function markLines(first: number, last = first, label?: string) {
  selectLines(first, last, label);
  (document.activeElement as HTMLElement | null)?.blur();
  markedLines = { first, last };
  positionLineMark();
}

function positionLineMark() {
  lineMark.hidden = markedLines === null;
  if (!markedLines) return;
  const style = getComputedStyle(source);
  const lineHeight = parseFloat(style.lineHeight);
  lineMark.style.top = `${parseFloat(style.paddingTop) + (markedLines.first - 1) * lineHeight - source.scrollTop}px`;
  lineMark.style.height = `${(markedLines.last - markedLines.first + 1) * lineHeight}px`;
}

function clearLineMark() {
  markedLines = null;
  lineMark.hidden = true;
}

function selectNode(node: GraphNode) {
  if (playRun) {
    playSelection = node.id;
    if (source.value === playSource) {
      selectLines(node.source_line, node.source_end_line);
      markedLines = { first: node.source_line, last: node.source_end_line };
      positionLineMark();
      if (playRun.sourceLine) selection.textContent = `Ln ${playRun.sourceLine} · ${playRun.nodeId}`;
    }
    renderGraph(false);
    return;
  }
  // A source span belongs only to the exact snapshot that produced this graph.
  if (graphSource !== source.value) return;
  if (warnAboutUnappliedEdits()) return;
  search.pause();
  selectedNode = node;
  selectedNodeId = node.id;
  if (node.source_line > 0 && !pendingMarkdown) markLines(node.source_line, node.source_end_line, node.id);
  else clearLineMark();
  showNodeEditor(node);
}

function showPlayLine(line: number) {
  if (source.value !== playSource || !playRun) return;
  markedLines = { first: line, last: line };
  const height = parseFloat(getComputedStyle(source).lineHeight);
  const top = (line - 1) * height + parseFloat(getComputedStyle(source).paddingTop);
  if (top < source.scrollTop || top + height > source.scrollTop + source.clientHeight) {
    source.scrollTop = Math.max(0, top - height * 3);
  }
  positionLineMark();
  selection.textContent = `Ln ${line} · ${playRun.nodeId}`;
}

const problemsToggle = element<HTMLButtonElement>("toggle-problems");
function setProblemsOpen(open: boolean) {
  diagnosticPanel.hidden = !open;
  problemsToggle.setAttribute("aria-expanded", String(open));
}
problemsToggle.onclick = () => setProblemsOpen(diagnosticPanel.hidden);
element("hide-problems").onclick = () => { setProblemsOpen(false); problemsToggle.focus(); };

function showDiagnostics(diagnostics: Diagnostic[], mode: "parse" | "continuity" = "parse", snapshot = source.value) {
  const visibleSource = snapshot === source.value;
  search.setDiagnostics(visibleSource ? diagnostics : []);
  problemsToggle.hidden = !diagnostics.length && mode !== "continuity";
  setProblemsOpen(diagnostics.length > 0);
  const errorCount = diagnostics.filter(item => item.severity === "error").length;
  const hasErrors = errorCount > 0;
  if (mode === "parse") {
    const warningCount = diagnostics.length - errorCount;
    const counts: string[] = [];
    if (hasErrors) counts.push(`${errorCount} error${errorCount === 1 ? "" : "s"}`);
    if (warningCount) counts.push(`${warningCount} warning${warningCount === 1 ? "" : "s"}`);
    const summary = counts.join(" · ");
    problemsToggle.textContent = summary;
    element("diagnostics-count").textContent = summary;
  } else {
    problemsToggle.textContent = diagnostics.length ? `${diagnostics.length} issue${diagnostics.length === 1 ? "" : "s"}` : "No continuity issues";
    element("diagnostics-count").textContent = String(diagnostics.length);
  }
  diagnosticPanel.dataset.severity = hasErrors ? "error" : "warning";
  element("diagnostics-heading").textContent = mode === "continuity"
    ? "Continuity"
    : hasErrors ? "Markdown errors" : "Starting node required";
  element("diagnostics-reference").hidden = !(mode === "parse" && hasErrors);
  element("diagnostics-help").textContent = mode === "continuity"
    ? ""
    : hasErrors
      ? practice ? "Fix the errors and click Parse to update the graph." : "You can still save this draft. Fix the errors and click Parse to update the graph."
      : "Select a starting node before validating or playtesting the dialogue.";
  diagnosticList.render(diagnostics.map(({ line, node_id, message, severity }, index) => {
    const content = <>
      <span className="diagnostic-icon" role="img" aria-label={severity}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          <path d="m12 3 10 18H2L12 3Zm0 7v5m0 2v1"/>
        </svg>
      </span>
      <span className="diagnostic-line">{line ? `Line ${line}:` : ""}</span>
      {node_id && <span className="diagnostic-node">{node_id}</span>}
      <span className="diagnostic-message">{message}</span>
    </>;
    const row = { className: "diagnostic-row", "data-severity": severity };
    return <li key={index}>{line
      ? <button {...row} type="button" disabled={!visibleSource} title={visibleSource ? undefined : "Parse to locate this issue in the Markdown."}
          onClick={() => jumpToLine(line)}>{content}</button>
      : <div {...row}>{content}</div>}</li>;
  }));
}

async function syncMarkdown(submittedSource: string, mode: "parse" | "playtest" = "parse", warnAboutStart = mode === "parse") {
  const submittedGeneration = ++generation;
  parseRequest?.abort();
  clearNotice();
  // Nothing to parse yet: show the empty-project start instead of syntax errors.
  if (!submittedSource.trim()) {
    showDiagnostics([]);
    emptyGraph("Parse the Markdown to see dialogue nodes, choices, and jumps.");
    parseStatus.textContent = "Nothing to parse yet";
    return;
  }
  parseRequest = new AbortController();
  parseButton.disabled = true;
  parseButton.setAttribute("aria-busy", "true");
  parseStatus.textContent = "Parsing…";
  showDiagnostics([]);
  try {
    const body = mode === "playtest" ? { markdown_source: submittedSource, include_playtest: true } : { markdown_source: submittedSource };
    const reply = await request(app.dataset.syncUrl!, "POST", body, parseRequest.signal);
    if (submittedGeneration !== generation || submittedSource !== (pendingMarkdown ?? source.value)) return;
    if (reply.status === 401 || reply.status === 403) {
      // /sync checks login and CSRF; it does not check project membership.
      const error = new ProjectRequestError(reply.status, reply.status === 403 ? "CSRF Failed" : reply.detail);
      const notice = projectErrorNotice(error);
      parseStatus.textContent = "Parse failed";
      showAlert(notice);
      return { diagnostics: [{ severity: "error" as const, message: notice.message }] };
    }
    if (!reply.ok || !reply.graph) {
      const diagnostics = reply.diagnostics ?? [{ severity: "error" as const, message: "Parsing failed. Please try again." }];
      const errors = diagnostics.filter(issue => issue.severity === "error");
      const pendingTargets = playtest.isOpen && errors.length > 0 && errors.every(issue => issue.target);
      const title = pendingTargets || !errors.length ? "No graph yet" : `Graph blocked by ${errors.length} Markdown error${errors.length === 1 ? "" : "s"}`;
      emptyGraph("Fix the Markdown errors, then parse again.", title);
      showDiagnostics(diagnostics, "parse", submittedSource);
      parseStatus.textContent = "Graph blocked by errors";
      return { diagnostics };
    }
    const graph = reply.graph;
    if (pendingMarkdown !== null) {
      source.value = submittedSource;
      pendingMarkdown = null;
      schedulePractice();
      updateLines();
    }
    graphSource = submittedSource;
    editingGraph = graph;
    refreshSearch();
    closeNodeEditor();
    parseStatus.textContent = "In sync";
    showDiagnostics(graph.diagnostics);
    updateSaveStatus();
    if (warnAboutStart && graph.start_nodes.length === 0) {
      notify("Starting nodes have not been allocated. Select one or more starting nodes before validating or playtesting the dialogue.",
        "warning", { label: "Choose starting nodes", run: openStartPicker });
    }
    return { graph, playtest: reply.playtest };
  } catch (error) {
    if (submittedGeneration !== generation || submittedSource !== (pendingMarkdown ?? source.value)) return;
    emptyGraph("The graph could not be generated. Your Markdown is still available.");
    const diagnostics = [{ severity: "error" as const, message: error instanceof Error ? error.message : "Request failed." }];
    showDiagnostics(diagnostics);
    parseStatus.textContent = "Parse failed";
    return { diagnostics };
  } finally {
    if (submittedGeneration === generation) {
      parseButton.disabled = false;
      parseButton.removeAttribute("aria-busy");
    }
  }
}

async function parse(warnAboutStart = true) {
  if (!parseButton.disabled) await syncMarkdown(pendingMarkdown ?? source.value, "parse", warnAboutStart);
}

async function checkContinuity() {
  const button = continuityButtonElement;
  const status = continuityStatusElement;
  if (!button || !status || button.disabled) return;

  const submittedSource = pendingMarkdown ?? source.value;
  const requestId = ++continuityGeneration;
  continuityRequest?.abort();
  const controller = new AbortController();
  continuityRequest = controller;
  button.disabled = true;
  status.textContent = "Checking continuity…";

  try {
    const reply = await request(app.dataset.continuityUrl!, "POST", {
      markdown_source: submittedSource,
    }, controller.signal);
    if (requestId !== continuityGeneration) return;
    if ((pendingMarkdown ?? source.value) !== submittedSource) {
      invalidateContinuity();
      return;
    }
    if (reply.status === 401 || reply.status === 403) {
      const error = new ProjectRequestError(reply.status, reply.status === 403 ? "CSRF Failed" : reply.detail);
      showErrorNotice(status, projectErrorNotice(error), app.dataset.loginUrl);
      return;
    }
    if (!reply.ok || !reply.continuity_status || !Array.isArray(reply.issues)) {
      status.textContent = reply.diagnostics?.map(item => item.message).join(" ") || "Continuity check failed.";
      return;
    }

    lastContinuitySource = submittedSource;
    showDiagnostics(reply.issues, "continuity", submittedSource);
    status.textContent = reply.continuity_status === "clean"
      ? "Continuity check passed: no issues"
      : `Continuity check found ${reply.issues.length} issue${reply.issues.length === 1 ? "" : "s"}`;
  } catch (error) {
    if (requestId !== continuityGeneration) return;
    status.textContent = error instanceof Error ? `Continuity check failed: ${error.message}` : "Continuity check failed.";
  } finally {
    if (requestId === continuityGeneration) {
      button.disabled = false;
      continuityRequest = undefined;
    }
  }
}

// A second request joins the save that is already running.
function save(): Promise<boolean> {
  activeSave ??= submitSave().finally(() => { activeSave = null; });
  return activeSave;
}

async function submitSave(): Promise<boolean> {
  if (practice) {
    await store.save(pendingMarkdown ?? source.value, revision, editingGraph, positions, verticalLayout);
    return true;
  }
  if (!saveButton || saveButton.disabled) return false;
  const submittedSource = pendingMarkdown ?? source.value;
  const submittedPositionVersion = positionVersion;
  saveButton.disabled = true;
  saveButton.setAttribute("aria-busy", "true");
  conflict?.setDisabled(true);
  setSaveState("Saving…", "busy");
  try {
    const reply = await store.save(submittedSource, revision, editingGraph, positions, verticalLayout);
    revision = reply.revision;
    savedSource = submittedSource;
    savedPositionVersion = submittedPositionVersion;
    const applySubmittedSource = canApplySubmittedSource(pendingMarkdown, submittedSource);
    if (applySubmittedSource) {
      source.value = submittedSource;
      pendingMarkdown = null;
      schedulePractice();
      updateLines();
      graphSource = submittedSource;
      refreshSearch();
    }
    hideAlert();
    conflict?.hide();
    updateSaveStatus(store.savedLabel);
    if (applySubmittedSource && !leavingAfterSave) void parse();
    return true;
  } catch (error) {
    const notice = store.project ? projectErrorNotice(error)
      : { message: error instanceof Error ? error.message : store.failedLabel };
    if (isMembershipDenied(error)) {
      showAccessLoss();
    } else if (error instanceof ProjectRequestError && error.status === 409 && conflict) {
      setSaveState("Not saved", "error");
      hideAlert();
      conflict.show(notice.message);
    } else {
      setSaveState("Not saved", "error");
      showAlert(notice);
    }
    return false;
  } finally {
    saveButton.disabled = projectAccessLost;
    saveButton.removeAttribute("aria-busy");
    conflict?.setDisabled(false);
  }
}

// Export the saved project. With unsaved changes, ask whether to save first or to
// export the editor text as it is.
async function exportJson() {
  if (!exportButton || exportButton.disabled) return;
  if (activeSave) await activeSave;
  if (projectAccessLost) return;
  let unsaved: string | undefined;
  if (hasUnsavedChanges()) {
    const choice = exportDialog ? await askExportChoice(exportDialog) : "unsaved";
    if (choice === "cancel") return;
    if (choice === "save" && !await save()) return;
    if (choice === "unsaved") unsaved = source.value;
  }
  exportButton.disabled = true;
  saveStatus.dataset.error = "false";
  saveStatus.textContent = "Exporting…";
  try {
    const result = await exportProject(app.dataset.exportUrl!,
      unsaved === undefined ? undefined : { markdown: unsaved, csrf: getCsrfToken() });
    downloadBlob(result.blob, result.filename);
    saveStatus.textContent = unsaved === undefined
      ? `Exported ${result.filename}`
      : `Exported ${result.filename} with unsaved changes`;
    showDiagnostics(result.warnings);
  } catch (error) {
    if (isMembershipDenied(error)) {
      showAccessLoss();
    } else if (error instanceof ExportBlockedError) {
      saveStatus.textContent = "Export blocked by errors";
      showDiagnostics(error.diagnostics);
      element("diagnostics-heading").textContent = "Export blocked";
      element("diagnostics-help").textContent = "No JSON was created. Fix these issues and export again.";
    } else {
      showErrorNotice(saveStatus, exportErrorNotice(error), app.dataset.loginUrl);
    }
  } finally { exportButton.disabled = projectAccessLost; }
}

// A save that was already running may not include the newest edits.
async function saveBeforeLeaving(): Promise<boolean> {
  if (hasUnappliedNodeEdits()) {
    editForm.requestSubmit();
    if (hasUnappliedNodeEdits()) return false;
  }
  leavingAfterSave = true;
  const saved = (!activeSave || await activeSave) && (!hasUnsavedChanges() || await save());
  if (!saved) leavingAfterSave = false;
  return saved;
}

source.addEventListener("input", () => {
  schedulePractice();
  undoStack.length = 0;
  invalidateContinuity();
  generation++;
  parseRequest?.abort();
  parseButton.disabled = false;
  parseButton.removeAttribute("aria-busy");
  pendingMarkdown = null;
  editingGraph = null;
  emptyGraph("Markdown changed. Parse again to refresh the graph.");
  playtest.refreshSource(source.value);
  closeNodeEditor();
  clearNotice();
  showDiagnostics([]);
  parseStatus.textContent = "Edited — parse again";
  updatePosition();
  updateSaveStatus();
  updateLines();
});
source.addEventListener("scroll", () => { lineNumbers.scrollTop = source.scrollTop; positionLineMark(); });
source.addEventListener("selectionchange", () => { if (document.activeElement === source) updatePosition(); });
source.addEventListener("focus", () => { search.pause(); clearLineMark(); });
parseButton.addEventListener("click", () => { void parse(); });
saveButton?.addEventListener("click", () => { void save(); });
exportButton?.addEventListener("click", () => { void exportJson(); });
const backLink = document.querySelector<HTMLAnchorElement>("#back-to-projects");
const leaveDialog = document.querySelector<HTMLDialogElement>("#leave-dialog");
// Ask before the leave dialog opens; saving the project does not send comments.
backLink?.addEventListener("click", event => {
  if (!shouldConfirmLeave(event, hasUnsentComment())) return;
  discardingComments = window.confirm("You have a comment that is not sent. Leave without it?");
  if (!discardingComments) { event.preventDefault(); event.stopImmediatePropagation(); }
});
leaveDialog?.addEventListener("close", () => { discardingComments = false; });
window.addEventListener("pageshow", event => { if (event.persisted) discardingComments = false; });
const leaveGuard = backLink && leaveDialog
  ? mountLeaveDialog({ link: backLink, dialog: leaveDialog, logoutForm, accountTrigger,
      hasUnsavedChanges: hasWorkToKeep, save: saveBeforeLeaving })
  : null;

// After a 409 the user keeps their text and either copies it or loads the latest version.
const conflictPanel = document.querySelector<HTMLElement>("#conflict-panel");
const loadLatestDialog = document.querySelector<HTMLDialogElement>("#load-latest-dialog");
const conflict = conflictPanel && loadLatestDialog ? mountConflictRecovery({
  panel: conflictPanel,
  dialog: loadLatestDialog,
  markdown: () => pendingMarkdown ?? source.value,
  clipboard: () => navigator.clipboard,
  load: loadLatestVersion,
}) : null;
let loadingLatest = false;

function showAccessLoss() {
  projectAccessLost = true;
  if (saveButton) saveButton.disabled = true;
  if (exportButton) exportButton.disabled = true;
  saveStatus.dataset.error = "true";
  saveStatus.textContent = "Not saved";
  leaveGuard?.setAccessLost();
  conflict?.showAccessLoss();
}
// Shortcuts wait while a dialog is open or the latest version is loading.
const shortcutsBlocked = () => Boolean(leaveGuard?.open || loadLatestDialog?.open || loadingLatest || document.querySelector("dialog[open]"));
const dialogOpen = shortcutsBlocked;

function setEditorEnabled(enabled: boolean) {
  playtestTrigger.disabled = searchTrigger.disabled = source.disabled = parseButton.disabled = !enabled;
  guideTrigger.disabled = !enabled;
  if (saveButton) saveButton.disabled = !enabled || projectAccessLost;
  if (exportButton) exportButton.disabled = !enabled || projectAccessLost;
  toolbar.inert = !enabled;
  if (enabled && !editorReady) {
    editorReady = true;
    if (!editingGraph) emptyGraph("Parse the Markdown to see dialogue nodes, choices, and jumps.");
  }
}

// Both opening a project and loading its latest version replace the whole working copy.
function restoreSnapshot(snapshot: ProjectSnapshot) {
  if (playtest.isOpen) playtest.close();
  source.value = snapshot.markdown_source;
  savedSource = source.value;
  pendingMarkdown = null;
  updateLines();
  refreshSearch();
  revision = snapshot.revision;
  positions.clear();
  applyLayout(positions, snapshot.layout_data);
  positionVersion++;
  savedPositionVersion = positionVersion;
  graphRenderVersion++;
  undoStack.length = 0;
  selectedNodeIds.clear();
  selectedEdgeIds.clear();
  refreshDeleteButton();
  comments = commentStore(snapshot.comments ?? []);
}

async function loadLatestVersion(): Promise<boolean> {
  if (activeSave) await activeSave;
  const snapshot = await loadLatest({
    setBusy: busy => {
      loadingLatest = busy;
      setEditorEnabled(!busy);
      workspace.inert = nodePanel.inert = busy;
      conflict?.setDisabled(busy);
      if (busy) setSaveState("Loading the latest version…", "busy");
    },
    open: async () => (await store.open())!,
    apply: latest => {
      generation++;
      parseRequest?.abort();
      editingGraph = null;
      pendingMarkdown = null;
      restoreSnapshot(latest);
      emptyGraph("Parse the Markdown to see dialogue nodes, choices, and jumps.");
      closeNodeEditor();
      clearNotice();
      hideAlert();
      showDiagnostics([]);
      parseStatus.textContent = "Ready to parse";
      updatePosition();
      saveStatus.dataset.error = "false";
      updateSaveStatus(`Loaded version ${latest.revision}`);
    },
    fail: error => {
      if (isMembershipDenied(error)) { showAccessLoss(); return; }
      setSaveState("Not loaded", "error");
      showAlert(projectErrorNotice(error, "load"));
    },
  });
  if (!snapshot) return false;
  if (snapshot.markdown_source.trim()) await parse(false);
  updateSaveStatus(`Loaded the latest version (revision ${snapshot.revision})`);
  return true;
}

document.addEventListener("keydown", (event) => {

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" &&
      !event.altKey && !event.shiftKey && !searchTrigger.disabled && !document.querySelector("dialog[open]")) {
    event.preventDefault();
    search.open();
    return;
  }
  if (event.key === "Escape" && guide.isOpen && !document.querySelector("dialog[open], [popover]:popover-open, details[open]")) {
    guide.close(); return;
  }
  if (event.key === "Escape" && search.isOpen && !document.querySelector("dialog[open], [popover]:popover-open, details[open]")) {
    search.close(); return;
  }
  // Delete or Backspace: remove selected graph items
  if (
    (event.key === "Delete" || event.key === "Backspace") &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.repeat
  ) {
    const active = document.activeElement;

    // Don't delete nodes while typing in an input.
    const isTyping =
      active instanceof HTMLElement &&
      (active.isContentEditable ||
       active.matches("input, textarea, select") ||
       active.closest("[contenteditable]") !== null);

    if (
      !playRun && !isTyping &&
      !shortcutsBlocked() &&
      (selectedNodeIds.size > 0 || selectedEdgeIds.size > 0)
    ) {
      event.preventDefault();
      deleteGraphSelection();
    }

    return;
  }

  // Existing keyboard shortcuts
  if (!(event.ctrlKey || event.metaKey)) return;


  if (
    event.key.toLowerCase() === "z" &&
    !event.shiftKey &&
    !event.altKey
  ) {
    const target = event.target;

    // Preserve normal text editing Undo
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
       target.closest("input, textarea, [contenteditable]"))
    ) return;
    
    event.preventDefault();

    if (!shortcutsBlocked() && undoStack.length > 0) {
      undoLastAction();
    }
    return;
  }


  if (event.key === "Enter") {
    event.preventDefault();
    if (!shortcutsBlocked()) void parse();
  }

  if (event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (!shortcutsBlocked()) void save();
  }
});

window.addEventListener("beforeunload", (event) => {
  if (practice) return;
  if (hasWorkToKeep() && !leaveGuard?.confirmed || hasUnsentComment() && !discardingComments) { event.preventDefault(); event.returnValue = ""; }
});
mountPanelDivider(element("workspace"), element("panel-divider"), searchPanel, playtestPanel, element("syntax-guide"));
updateLines();

// On a phone the Markdown and the graph share the screen through two tabs.
const paneTabs = [...document.querySelectorAll<HTMLButtonElement>("[data-pane-tab]")];
function showPane(name: "source" | "graph") {
  workspace.dataset.pane = name;
  for (const tab of paneTabs) {
    const active = tab.dataset.paneTab === name;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  }
}
for (const tab of paneTabs) {
  tab.addEventListener("click", () => showPane(tab.dataset.paneTab as "source" | "graph"));
  tab.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = paneTabs[(paneTabs.indexOf(tab) + 1) % paneTabs.length];
    showPane(next.dataset.paneTab as "source" | "graph");
    next.focus();
  });
}
showPane("source");

// GUI edits remain in a pending buffer until Parse (or Save) is pressed.
const nodePanel = document.createElement("aside");
nodePanel.className = "node-edit-panel";
nodePanel.hidden = true;
nodePanel.setAttribute("aria-labelledby", "node-edit-title");
nodePanel.innerHTML = `<header class="node-edit-header"><h2 id="node-edit-title" class="truncate">Edit selected node</h2><button type="button" id="dismiss-node-editor" class="btn btn-ghost btn-sm btn-icon" aria-label="Close node details">×</button></header><form id="node-edit-form"><div class="node-edit-fields"><p class="node-edit-help">Changes update the graph immediately. Press Parse to sync them to Markdown.</p><div class="field"><label for="node-edit-id">Node ID</label><input id="node-edit-id" class="input" name="node_id" readonly></div><div class="field"><label for="node-edit-speaker">Speaker<span class="required"> (required)</span></label><input id="node-edit-speaker" class="input" name="speaker" required></div><div class="field"><label for="node-edit-audience">Audience</label><input id="node-edit-audience" class="input" name="audience" aria-describedby="node-edit-audience-help"><p id="node-edit-audience-help" class="field-help">Separate names with commas.</p></div><div class="field"><label for="node-edit-dialogue">Dialogue<span class="required"> (required)</span></label><textarea id="node-edit-dialogue" class="input" name="dialogue" rows="5" required aria-describedby="node-edit-dialogue-help"></textarea><p id="node-edit-dialogue-help" class="field-help">One line per paragraph.</p></div><fieldset class="node-extra"><legend class="field-label">Additional fields</legend><div id="node-extra-fields"></div><button type="button" id="add-node-field" class="btn btn-ghost btn-sm">+ Add field</button></fieldset><p id="node-edit-error" class="field-error" role="alert"></p></div><div class="node-edit-actions"><button type="submit" class="btn btn-dark">Apply to Markdown</button><button type="button" id="close-node-editor" class="btn">Cancel</button></div></form>`;
workspace.append(nodePanel);
const editForm = nodePanel.querySelector<HTMLFormElement>("#node-edit-form")!;
editForm.addEventListener("input", () => updateSaveStatus());
const extras = nodePanel.querySelector<HTMLElement>("#node-extra-fields")!;
const nodeEditError = nodePanel.querySelector<HTMLElement>("#node-edit-error")!;
const nodeEditTitle = nodePanel.querySelector<HTMLElement>("#node-edit-title")!;
let appliedFormValues = "";
function formValues() {
  return JSON.stringify([...editForm.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].map(field => field.value));
}
function fieldInput(name: string, value: string) {
  const row = document.createElement("div"); row.className = "node-extra-row";
  const key = document.createElement("input"); key.className = "input"; key.placeholder = "field_name"; key.value = name; key.setAttribute("aria-label", "Field name");
  const val = document.createElement("input"); val.className = "input"; val.placeholder = "Value"; val.value = value; val.setAttribute("aria-label", name ? `Value of ${name}` : "Field value");
  const remove = document.createElement("button"); remove.type = "button"; remove.className = "btn btn-ghost btn-sm btn-icon"; remove.textContent = "×"; remove.setAttribute("aria-label", name ? `Remove field ${name}` : "Remove field"); remove.addEventListener("click", () => row.remove());
  row.append(key, val, remove); extras.append(row);
}
function closeNodeEditor() {
  const discardedEdits = hasUnappliedNodeEdits();
  nodePanel.hidden = true;
  workspace.classList.remove("has-inspector");
  clearLineMark();
  if (discardedEdits) updateSaveStatus();
  renderGraph();
}
// Clicks on the graph must not lose text the user has not applied yet.
function hasUnappliedNodeEdits() {
  return !nodePanel.hidden && formValues() !== appliedFormValues;
}
function hasWorkToKeep() { return hasUnsavedChanges() || hasUnappliedNodeEdits(); }
function warnAboutUnappliedEdits() {
  if (!hasUnappliedNodeEdits()) return false;
  nodeEditError.textContent = "These changes are not applied. Click Apply to Markdown to keep them, or Cancel to discard them.";
  nodeEditError.scrollIntoView({ block: "nearest" });
  return true;
}
function dismissNodeEditor() {
  if (!warnAboutUnappliedEdits()) closeNodeEditor();
}
function showNodeEditor(node: GraphNode) {
  nodePanel.hidden = false;
  workspace.classList.add("has-inspector");
  nodeEditTitle.textContent = node.id;
  nodeEditTitle.title = node.id;
  const data = node.dialogue_lines ?? [];
  const metadata = node.metadata ?? {};
  (editForm.elements.namedItem("node_id") as HTMLInputElement).value = node.id;
  (editForm.elements.namedItem("speaker") as HTMLInputElement).value = metadata.speaker || data[0]?.speaker || "";
  (editForm.elements.namedItem("audience") as HTMLInputElement).value = metadata.audience || "";
  (editForm.elements.namedItem("dialogue") as HTMLTextAreaElement).value = data.map(d => d.text).join("\n");
  extras.replaceChildren();
  for (const [k, v] of Object.entries(metadata)) if (k !== "speaker" && k !== "audience") fieldInput(k, v);
  nodeEditError.textContent = "";
  appliedFormValues = formValues();
  if (commentsNodeId !== node.id) {
    commentsNodeId = node.id;
    newCommentInput.value = commentDrafts.added.get(node.id) ?? "";
    commentError.textContent = "";
  }
  renderComments();
  renderGraph();
}
nodePanel.querySelector("#add-node-field")!.addEventListener("click", () => fieldInput("", ""));
nodePanel.querySelector("#close-node-editor")!.addEventListener("click", closeNodeEditor);
nodePanel.querySelector("#dismiss-node-editor")!.addEventListener("click", closeNodeEditor);
nodePanel.addEventListener("keydown", event => {
  if (event.key === "Escape" && !dialogOpen()) { event.preventDefault(); dismissNodeEditor(); }
});
editForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!selectedNode || !editingGraph || graphSource !== source.value) return;
  const fields: Record<string, string> = {};
  for (const name of ["node_id", "speaker", "audience"]) fields[name] = (editForm.elements.namedItem(name) as HTMLInputElement).value;
  for (const row of extras.querySelectorAll(".node-extra-row")) {
    const inputs = row.querySelectorAll("input");
    const key = inputs[0].value.trim();
    if (!key && !inputs[1].value.trim()) continue;
    if (!key || key in fields) { nodeEditError.textContent = "Field names must be nonempty and unique."; return; }
    fields[key] = inputs[1].value;
  }
  try {
    const current = pendingMarkdown ?? source.value;
    const located = locateNode(current, selectedNode.id);
    pendingMarkdown = patchNodeSource(current, { ...selectedNode, ...located }, fields, (editForm.elements.namedItem("dialogue") as HTMLTextAreaElement).value);
    const updated = locateNode(pendingMarkdown, selectedNode.id);
    const firstLine = updated.dialogue_lines?.[0];
    const metadata = Object.fromEntries(Object.entries(fields).filter(([k]) => k !== "node_id" && k !== "speaker"));
    if (Object.hasOwn(selectedNode.metadata ?? {}, "speaker")) metadata.speaker = fields.speaker.trim();
    editingGraph = { ...editingGraph, nodes: editingGraph.nodes.map(n => n.id !== selectedNode!.id ? n : {
      ...n, metadata, category: metadata.category ?? n.category, color: metadata.color ?? n.color,
      ...updated, preview: firstLine ? `${firstLine.speaker}: ${firstLine.text}` : n.preview
    }) };
    selectedNode = editingGraph.nodes.find(n => n.id === selectedNodeId)!;
    graphChanged("Node edited");
    nodeEditError.textContent = "";
    appliedFormValues = formValues();
  } catch (error) { nodeEditError.textContent = error instanceof Error ? error.message : "Unable to edit node"; }
});

// review comments are below the form so "Apply to Markdown" never submits them.
// Bodies are written with textContent: they come from other users.
const commentSection = document.createElement("section");
commentSection.id = "node-comments";
commentSection.className = "node-comments";
commentSection.setAttribute("aria-labelledby", "node-comments-heading");
commentSection.hidden = !commentsUrl;
commentSection.innerHTML = `<header class="node-comments-header"><h4 id="node-comments-heading">Comments</h4><button type="button" id="refresh-comments" class="btn btn-ghost btn-sm">Refresh comments</button></header><ul id="node-comment-list" class="node-comment-list"></ul><p id="node-comments-empty" class="node-comments-empty">No comments on this node yet.</p><div class="field"><label for="new-comment">Add a comment</label><textarea id="new-comment" class="input" rows="3" maxlength="${COMMENT_MAX_LENGTH}"></textarea></div><div class="node-comment-form-actions"><button type="button" id="add-comment" class="btn btn-sm">Add comment</button></div><p id="node-comment-error" aria-live="assertive"></p>`;
nodePanel.append(commentSection);
const commentList = commentSection.querySelector<HTMLUListElement>("#node-comment-list")!;
const commentsEmpty = commentSection.querySelector<HTMLElement>("#node-comments-empty")!;
const newCommentInput = commentSection.querySelector<HTMLTextAreaElement>("#new-comment")!;
const addCommentButton = commentSection.querySelector<HTMLButtonElement>("#add-comment")!;
const refreshCommentsButton = commentSection.querySelector<HTMLButtonElement>("#refresh-comments")!;
const commentError = commentSection.querySelector<HTMLElement>("#node-comment-error")!;
let commentsNodeId: string | null = null;

function commentsChanged(next: typeof comments) {
  comments = next;
  renderComments();
  renderGraph();
}

function commentItem(comment: NodeComment) {
  const item = document.createElement("li");
  item.className = "node-comment";
  item.dataset.commentId = comment.comment_id;
  const meta = document.createElement("div");
  meta.className = "node-comment-meta";
  const author = document.createElement("strong");
  author.textContent = comment.author_name;
  const time = document.createElement("time");
  time.dateTime = comment.created_at;
  time.textContent = new Date(comment.created_at).toLocaleString();
  meta.append(author, time);
  if (comment.edited_at) {
    const edited = document.createElement("span");
    edited.className = "node-comment-edited";
    edited.textContent = "(edited)";
    edited.title = `Edited ${new Date(comment.edited_at).toLocaleString()}`;
    meta.append(edited);
  }
  item.append(meta);

  const own = canModify(comment, currentUserId);
  const draft = commentDrafts.edited.get(comment.comment_id);
  if (own && draft !== undefined) {
    const input = document.createElement("textarea");
    input.className = "input";
    input.rows = 3;
    input.maxLength = COMMENT_MAX_LENGTH;
    input.value = draft;
    input.setAttribute("aria-label", "Edit comment");
    input.addEventListener("input", () => { commentDrafts.edited.set(comment.comment_id, input.value); });
    const actions = document.createElement("div");
    actions.className = "node-comment-actions";
    const saveEdit = commentButton("Save", () => void submitCommentEdit(comment.comment_id, saveEdit));
    const cancel = commentButton("Cancel", () => { commentDrafts.edited.delete(comment.comment_id); commentError.textContent = ""; renderComments(); });
    actions.append(saveEdit, cancel);
    item.append(input, actions);
    return item;
  }

  const body = document.createElement("p");
  body.className = "node-comment-body";
  body.textContent = comment.body;
  item.append(body);
  if (own) {
    const actions = document.createElement("div");
    actions.className = "node-comment-actions";
    actions.append(
      commentButton("Edit", () => {
        commentDrafts.edited.set(comment.comment_id, comment.body);
        commentError.textContent = "";
        renderComments();
        commentList.querySelector<HTMLTextAreaElement>(`[data-comment-id="${comment.comment_id}"] textarea`)?.focus();
      }),
      commentButton("Delete", button => void removeComment(comment.comment_id, button)),
    );
    item.append(actions);
  }
  return item;
}

function commentButton(label: string, onClick: (button: HTMLButtonElement) => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-ghost btn-sm";
  button.textContent = label;
  button.addEventListener("click", () => onClick(button));
  return button;
}

function renderComments() {
  if (!commentsUrl || commentsNodeId === null) return;
  const list = byNode(comments.values()).get(commentsNodeId) ?? [];
  commentList.replaceChildren(...list.map(commentItem));
  commentsEmpty.hidden = list.length > 0;
}

// A late reply must not show its error under another node.
function showCommentError(nodeId: string | null, error: unknown, operation: CommentOperation) {
  if (commentsNodeId === nodeId) commentError.textContent = commentErrorMessage(error, operation);
}

async function addComment() {
  const nodeId = commentsNodeId;
  const body = newCommentInput.value;
  if (!commentsUrl || nodeId === null) return;
  if (!body.trim()) { commentError.textContent = "Write a comment before adding it."; return; }
  addCommentButton.disabled = true;
  commentError.textContent = "";
  try {
    const created = await createComment(commentsUrl, getCsrfToken(), nodeId, body);
    // Keep anything typed while the request was running.
    if (commentDrafts.added.get(nodeId) === body) {
      commentDrafts.added.delete(nodeId);
      if (commentsNodeId === nodeId) newCommentInput.value = "";
    }
    commentsChanged(upsert(comments, created));
  } catch (error) {
    showCommentError(nodeId, error, "add");
  } finally { addCommentButton.disabled = false; }
}

async function submitCommentEdit(commentId: string, button: HTMLButtonElement) {
  const nodeId = commentsNodeId;
  const body = commentDrafts.edited.get(commentId);
  if (!commentsUrl || body === undefined) return;
  if (!body.trim()) { commentError.textContent = "Write a comment before saving it."; return; }
  button.disabled = true;
  commentError.textContent = "";
  try {
    const updated = await updateComment(commentsUrl, getCsrfToken(), commentId, body);
    if (commentDrafts.edited.get(commentId) === body) commentDrafts.edited.delete(commentId);
    commentsChanged(upsert(comments, updated));
  } catch (error) {
    showCommentError(nodeId, error, "edit");
    button.disabled = false;
  }
}

async function removeComment(commentId: string, button: HTMLButtonElement) {
  const nodeId = commentsNodeId;
  if (!commentsUrl || !window.confirm("Delete this comment? This cannot be undone.")) return;
  button.disabled = true;
  commentError.textContent = "";
  try {
    await deleteComment(commentsUrl, getCsrfToken(), commentId);
    commentsChanged(remove(comments, commentId));
  } catch (error) {
    showCommentError(nodeId, error, "delete");
    button.disabled = false;
  }
}

async function refreshComments() {
  const nodeId = commentsNodeId;
  if (!commentsUrl) return;
  refreshCommentsButton.disabled = true;
  commentError.textContent = "";
  try {
    commentsChanged(commentStore(await listComments(commentsUrl)));
  } catch (error) {
    showCommentError(nodeId, error, "refresh");
  } finally { refreshCommentsButton.disabled = false; }
}

newCommentInput.addEventListener("input", () => {
  if (commentsNodeId !== null) commentDrafts.added.set(commentsNodeId, newCommentInput.value);
});
addCommentButton.addEventListener("click", () => void addComment());
refreshCommentsButton.addEventListener("click", () => void refreshComments());

// Graph editing toolbar. All operations use the same pending Markdown buffer.
const toolbar = document.createElement("div");
toolbar.className = "graph-edit-toolbar";
toolbar.innerHTML = GRAPH_TOOLBAR_HTML;
toolbar.insertAdjacentHTML(
  "beforeend",
  `<button type="button" id="delete-graph-selection" class="btn btn-sm btn-icon" title="Delete selected (Delete / Backspace)" disabled>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/></svg><span class="visually-hidden">Delete selected</span></button>`
);

function refreshDeleteButton() {
  const button = toolbar.querySelector<HTMLButtonElement>(
    "#delete-graph-selection"
  );

  if (!button) return;

  const count = playRun || search.selection.current ? 0 : selectedNodeIds.size + selectedEdgeIds.size;

  button.disabled = count === 0;
  button.querySelector("span")!.textContent = count
    ? `Delete selected (${count})`
    : "Delete selected";
}

toolbar.querySelector(".starting-node-picker")!.insertAdjacentHTML("afterend", `<details class="toolbar-menu end-node-picker"><summary id="end-node-summary" data-short="End" title="End nodes">End nodes (none)</summary><fieldset id="end-node-list" class="toolbar-panel"><legend>Select valid dialogue endings</legend></fieldset></details>`);
function refreshConnectionOptions() {
  const from = toolbar.querySelector<HTMLInputElement>("#connection-from")!;
  const to = toolbar.querySelector<HTMLInputElement>("#connection-to")!;
  const datalist = toolbar.querySelector<HTMLDataListElement>("#graph-node-options")!;
  const ids = (editingGraph?.nodes ?? []).map(node => node.id);
  datalist.replaceChildren(...ids.map(id => {
    const option = document.createElement("option"); option.value = id; return option;
  }));
  const startList = toolbar.querySelector<HTMLFieldSetElement>("#starting-node-list")!;
  const startNodes = new Set(editingGraph?.start_nodes ?? []);
  startList.querySelectorAll("label, .toolbar-empty").forEach(item => item.remove());
  if (!ids.length) {
    const empty = document.createElement("p");
    empty.className = "toolbar-empty";
    empty.textContent = "Parse the Markdown to list its nodes.";
    startList.append(empty);
  }
  startList.append(...ids.map(id => {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = id;
    checkbox.checked = startNodes.has(id);
    label.append(checkbox, document.createTextNode(id));
    return label;
  }));
  toolbar.querySelector<HTMLElement>("#starting-node-summary")!.dataset.count = String(startNodes.size);
  toolbar.querySelector<HTMLElement>("#starting-node-summary .toolbar-caption")!.textContent =
    `Starting nodes (${startNodes.size || "none"})`;
  const endList = toolbar.querySelector<HTMLFieldSetElement>("#end-node-list")!;
  const endNodes = new Set(editingGraph?.end_nodes ?? []);
  endList.replaceChildren(...ids.map(id => {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = id;
    checkbox.checked = endNodes.has(id);
    label.append(checkbox, document.createTextNode(id));
    return label;
  }));
  toolbar.querySelector<HTMLElement>("#end-node-summary")!.dataset.count = String(endNodes.size);
  toolbar.querySelector<HTMLElement>("#end-node-summary .toolbar-caption")!.textContent =
    `End nodes (${endNodes.size || "none"})`;
  if (!ids.includes(from.value)) from.value = ids[0] ?? "";
  if (!ids.includes(to.value)) to.value = ids.find(id => id !== from.value) ?? ids[0] ?? "";
  const del = toolbar.querySelector<HTMLSelectElement>("#connection-delete")!;
  const old = del.value;
  del.replaceChildren(...(editingGraph?.edges ?? []).map(edge => {
    const option = document.createElement("option");
    option.value = edge.id;
    option.textContent = `${edge.source} → ${edge.target} (${edge.kind}${edge.label ? `: ${edge.label}` : ""})`;
    return option;
  }));
  if ((editingGraph?.edges ?? []).some(edge => edge.id === old)) del.value = old;
  toolbar.querySelector<HTMLElement>("#connections-summary")!.dataset.count = String(editingGraph?.edges.length ?? 0);
  toolbar.querySelector<HTMLElement>("#connections-summary .toolbar-caption")!.textContent =
    `Connections (${editingGraph?.edges.length ?? 0})`;
  layoutToolbar();
}
function createConnection(from: string, to: string, kind: "choice" | "jump", label: string,
  { afterLine, condition = "" }: { afterLine?: number; condition?: string } = {}) {
  if (!editingGraph) throw new Error("Parse Markdown before connecting nodes.");
  if (!editingGraph.nodes.some(n => n.id === from) || !editingGraph.nodes.some(n => n.id === to)) {
    throw new Error("Both source and target must exist.");
  }
  const before = pendingMarkdown ?? source.value;
  pendingMarkdown = appendConnection(before, from, to, kind, label, { afterLine, condition });
  // Solid lines mark the jump that ends a node. A connection added at the end of
  // the node takes that place from any jump that ended it before.
  const atEnd = afterLine === undefined;
  const ends_node = kind === "jump" && (atEnd || !hasContentAfter(before, from, afterLine));
  const edges = atEnd
    ? editingGraph.edges.map(edge => edge.source === from && edge.ends_node ? { ...edge, ends_node: false } : edge)
    : editingGraph.edges;
  editingGraph = { ...editingGraph, edges: [...edges, {
    id: `gui_${Date.now()}_${editingGraph.edges.length}`, source: from, target: to,
    kind, label: kind === "choice" ? label : null, condition: condition.trim() || null, source_line: 0, ends_node,
  }] };
  graphChanged("Connection added");
}
function openStartPicker() {
  const picker = toolbar.querySelector<HTMLDetailsElement>(".starting-node-picker")!;
  picker.open = true;
  picker.querySelector<HTMLInputElement>("input")?.focus();
}
element("graph-panel-header").append(toolbar);
const graphHeader = element("graph-panel-header");
new ResizeObserver(() => app.style.setProperty("--graph-header-height", `${graphHeader.offsetHeight}px`)).observe(graphHeader);
const layoutToolbar = mountToolbarMenus(toolbar);
const editMenus = toolbar.querySelectorAll<HTMLDetailsElement>("details.toolbar-menu:not(.view-menu)");
const graphLayout = element<HTMLSelectElement>("graph-layout");
function setGraphReadOnly(readOnly: boolean) {
  graphLayout.disabled = readOnly;
  for (const menu of editMenus) {
    if (readOnly) menu.open = false;
    menu.querySelector<HTMLElement>(".toolbar-panel")!.inert = readOnly;
    menu.querySelector("summary")!.ariaDisabled = readOnly ? "true" : null;
  }
}
// Native summaries have no disabled attribute. Keyboard activation also sends a click.
toolbar.addEventListener("click", event => {
  if (event.target instanceof Element && event.target.closest('summary[aria-disabled="true"]')) event.preventDefault();
});
toolbar.querySelectorAll<HTMLSelectElement>("select.input").forEach(enhanceSelect);
toolbar.querySelectorAll<HTMLInputElement>("input[list]").forEach(enhanceSuggestions);
const connectionKind = toolbar.querySelector<HTMLSelectElement>("#connection-kind")!;
const connectionLabel = toolbar.querySelector<HTMLInputElement>("#connection-label")!;
const connectionError = toolbar.querySelector<HTMLElement>("#connection-error")!;
const connectionCondition = toolbar.querySelector<HTMLInputElement>("#connection-condition")!;
const syncConnectionLabel = () => {
  toolbar.querySelector<HTMLElement>("#connection-label-row")!.hidden = connectionKind.value !== "choice";
  connectionError.textContent = "";
  connectionLabel.removeAttribute("aria-invalid");
  connectionCondition.removeAttribute("aria-invalid");
};
connectionKind.addEventListener("change", syncConnectionLabel);
connectionLabel.addEventListener("input", syncConnectionLabel);
connectionCondition.addEventListener("input", syncConnectionLabel);
syncConnectionLabel();
continuityButtonElement = toolbar.querySelector<HTMLButtonElement>("#check-continuity-button")!;
continuityStatusElement = element("continuity-status");
continuityButtonElement.addEventListener("click", () => { void checkContinuity(); });
toolbar.querySelector<HTMLButtonElement>("#add-graph-connection")!.addEventListener("click", async () => {
  const from = toolbar.querySelector<HTMLInputElement>("#connection-from")!.value;
  const to = toolbar.querySelector<HTMLInputElement>("#connection-to")!.value;
  const kind = connectionKind.value as ConnectionKind;
  if (!from || !to) { connectionError.textContent = "Create at least one node before connecting."; return; }
  const problem = validateChoiceText(kind, connectionLabel.value);
  if (problem) { connectionError.textContent = problem; connectionLabel.setAttribute("aria-invalid", "true"); connectionLabel.focus(); return; }
  const conditionProblem = validateCondition(pendingMarkdown ?? source.value, from, connectionCondition.value);
  if (conditionProblem) {
    connectionError.textContent = conditionProblem;
    connectionCondition.setAttribute("aria-invalid", "true");
    connectionCondition.focus();
    return;
  }
  if (from === to && !(await confirmDialog({ title: `Connect ${from} to itself?`, text: "The new connection leads back into the same node.", confirmLabel: "Connect" }))) return;
  await connectByKind(from, to, kind, connectionLabel.value, connectionCondition.value, message => { connectionError.textContent = message; });
});
toolbar.querySelector<HTMLButtonElement>("#delete-graph-connection")!.addEventListener("click", deleteConnection);
toolbar.querySelector<HTMLButtonElement>("#delete-graph-selection")!.addEventListener("click", deleteGraphSelection);
toolbar.querySelector<HTMLFieldSetElement>("#starting-node-list")!.addEventListener("change", event => {
  if (!editingGraph || graphSource !== source.value) return;
  const starts = [...toolbar.querySelectorAll<HTMLInputElement>("#starting-node-list input:checked")].map(input => input.value);
  try {
    pendingMarkdown = setStartNodes(pendingMarkdown ?? source.value, starts);
    editingGraph = { ...editingGraph, start_nodes: starts };
    clearNotice();
    graphChanged(starts.length ? `${starts.length} starting node${starts.length === 1 ? "" : "s"} selected` : "Starting nodes cleared");
  } catch (error) {
    notify(error instanceof Error ? error.message : "Unable to update starting node.");
    refreshConnectionOptions();
  }
});
toolbar.querySelector<HTMLFieldSetElement>("#end-node-list")!.addEventListener("change", () => {
  if (!editingGraph || graphSource !== source.value) return;
  const ends = [...toolbar.querySelectorAll<HTMLInputElement>("#end-node-list input:checked")].map(input => input.value);
  try {
    pendingMarkdown = setEndNodes(pendingMarkdown ?? source.value, ends);
    editingGraph = { ...editingGraph, end_nodes: ends };
    graphChanged(ends.length ? `${ends.length} end node${ends.length === 1 ? "" : "s"} selected` : "End nodes cleared");
  } catch (error) {
    notify(error instanceof Error ? error.message : "Unable to update end nodes.");
    refreshConnectionOptions();
  }
});
const newNodeMenu = toolbar.querySelector<HTMLDetailsElement>(".new-node-menu")!;
mountNewNodeForm(newNodeMenu, {
  canAdd: () => Boolean(editingGraph && graphSource === source.value),
  exists: id => Boolean(editingGraph?.nodes.some(node => node.id === id)),
  add({ id, speaker, dialogue }) {
    if (!editingGraph) return;
    pendingMarkdown = appendNode(pendingMarkdown ?? source.value, id, speaker, dialogue);
    editingGraph = { ...editingGraph, nodes: [...editingGraph.nodes, {
      id, category: null, color: null, preview: `${speaker}: ${dialogue}`, metadata: { speaker },
      dialogue_lines: [{ speaker, text: dialogue, source_line: 0 }], source_line: 0, source_end_line: 0,
    }] };
    graphChanged("Node added");
    showPane("graph");
  },
});
// An empty project may start from the graph: its first node needs no parse.
let startedEmpty = false;
newNodeMenu.addEventListener("toggle", () => {
  if (newNodeMenu.open || !startedEmpty) return;
  startedEmpty = false;
  if (editingGraph && !editingGraph.nodes.length) { editingGraph = null; graphSource = null; }
});
function newNode() {
  if (!editingGraph && canInsertExample(source.value, pendingMarkdown)) {
    editingGraph = { snapshot_id: "empty", start_nodes: [], end_nodes: [], nodes: [], edges: [], diagnostics: [] };
    graphSource = source.value;
    startedEmpty = true;
  }
  showPane("graph");
  newNodeMenu.open = true;
}
graphLayout.addEventListener("change", event => {
  verticalLayout = (event.target as HTMLSelectElement).value === "vertical";
  positions.clear();
  positionVersion++;
  updateSaveStatus();
  renderGraph();
});
toolbar.querySelector<HTMLInputElement>("#rotate-edge-labels")!.addEventListener("change", event => {
  rotateLabels = (event.target as HTMLInputElement).checked;
  renderGraph();
});

const playtest = mountPlaytest({
  panel: playtestPanel, trigger: playtestTrigger, getSource: () => pendingMarkdown ?? source.value,
  onOpenChange(open) {
    if (open) guide.suspend();
    else if (!search.isOpen) guide.resume();
  },
  async prepare(markdown: string) {
    if (hasUnappliedNodeEdits()) return { diagnostics: [{ severity: "error", message: "Apply or cancel your node edits before starting the playtest." }] };
    if (search.isOpen) search.close();
    const result = await syncMarkdown(markdown, "playtest");
    if (result?.graph && result.playtest) {
      playSource = markdown;
      return { graph: result.graph, playtest: result.playtest };
    }
    return { diagnostics: result?.diagnostics ?? [{ severity: "error", message: "Could not load this version of the dialogue. Check again." }] };
  },
  onPreview(choice) {
    playPreview = choice;
    renderGraph(false);
  },
  onRun(run) {
    const wasRunning = playRun !== null;
    playRun = run;
    if (wasRunning !== (run !== null)) setGraphReadOnly(run !== null);
    playPreview = null;
    playSelection = null;
    clearLineMark();
    selectedNodeIds.clear();
    selectedEdgeIds.clear();
    refreshDeleteButton();
    if (!run) updatePosition();
    if (wasRunning && !run) graphRenderVersion++;
    if (run || editingGraph) renderGraph(false);
    else if (wasRunning) emptyGraph("Markdown changed. Parse again to refresh the graph.");
  },
  onSourceLine: showPlayLine, onDiagnosticLine: jumpToLine,
  onStartingNodes() {
    const menu = toolbar.querySelector<HTMLDetailsElement>(".starting-node-picker")!;
    menu.open = true;
    (menu.querySelector<HTMLInputElement>("input") ?? element("starting-node-summary")).focus();
  },
});

const guideTrigger = element<HTMLButtonElement>("syntax-guide-trigger");
const guide = mountSyntaxGuide({
  panel: element("syntax-guide"), trigger: guideTrigger, source, sheets: practice,
  tutorialUrl: app.dataset.tutorialUrl, homeUrl: backLink?.href ?? "",
  parsed: () => Boolean(editingGraph && graphSource === source.value && pendingMarkdown === null),
  pending: () => pendingMarkdown,
  onOpen() { if (search.isOpen) search.close(); accountMenu?.hidePopover(); },
  loadSheet(text) {
    positions.clear();
    selectedNodeIds.clear();
    selectedEdgeIds.clear();
    graphRenderVersion++;
    source.value = text;
    source.dispatchEvent(new Event("input"));
    // Closing Playtest resumes the guide and evaluates the newly selected lesson.
    if (playtest.isOpen) playtest.close();
    source.setSelectionRange(0, 0);
    source.scrollTop = source.scrollLeft = 0;
    if (text.trim()) void parse(false);
    else {
      emptyGraph("Parse the Markdown to see dialogue nodes, choices, and jumps.");
      parseStatus.textContent = "Ready to parse";
    }
  },
});
element("diagnostics-reference").addEventListener("click", () => guide.open("reference"));
emptyGraph("Parse the Markdown to see dialogue nodes, choices, and jumps.");
if (practice) source.value = practice.text;
void initializeEditor(store, {
  setEnabled: setEditorEnabled,
  restore: restoreSnapshot,
  setStatus: (message, error, signIn) => {
    if (error) {
      setSaveState("Could not open", "error");
      showAlert({ message, signIn });
    } else {
      saveStatus.dataset.error = "false";
      updateSaveStatus(message);
    }
  },
  parse: () => parse(),
}).then(() => {
  if (!practice) return;
  updateLines();
  updateSaveStatus();
  guide.open("learn");
  if (source.value.trim()) void parse(false);
});
