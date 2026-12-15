import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import type { Diagnostic } from "../graph/contract";
import {
  choosePlaytest, continuePlaytest, restartPlaytest, startPlaytest,
  type PlaytestChoice, type PlaytestRun,
} from "./playtest";
import type { PanelState, ScriptSnapshot } from "./playtestPanelState";
import "../styles/ui.css";
import "./playtest.css";

const PlaytestPanel = lazy(() => import("./PlaytestPanel"));

type PlaytestPreparation = ScriptSnapshot | { diagnostics: Diagnostic[] };

interface Options {
  panel: HTMLElement;
  trigger: HTMLButtonElement;
  getSource(): string;
  onOpenChange(open: boolean): void;
  prepare(source: string): Promise<PlaytestPreparation>;
  onRun(run: PlaytestRun | null): void;
  onPreview(choice: PlaytestChoice | null): void;
  onSourceLine(line: number): void;
  onDiagnosticLine(line: number): void;
  onStartingNodes(): void;
}

export function mountPlaytest(options: Options) {
  const { panel, trigger } = options;
  const root = createRoot(panel);
  const label = trigger.querySelector<HTMLElement>("[data-playtest-label]")!;
  let state: PanelState = { kind: "loading" };
  let sourceAtStart = "";
  let requestNumber = 0;
  let previewedEdge: string | null = null;

  function render() {
    root.render(<Suspense fallback={<p role="status">Loading playtest…</p>}>
      <PlaytestPanel state={state} actions={actions}/>
    </Suspense>);
    label.textContent = state.kind === "running" ? "Stop playtest" : "Playtest";
    trigger.dataset.running = String(state.kind === "running");
    trigger.setAttribute("aria-expanded", String(!panel.hidden));
    trigger.setAttribute("aria-pressed", String(!panel.hidden));
  }

  function setRun(run: PlaytestRun) {
    previewedEdge = null;
    const stale = options.getSource() !== sourceAtStart;
    const errorLine = run.stopReason === "expression" && run.sourceLine
      ? sourceAtStart.split(/\r?\n/)[run.sourceLine - 1] : undefined;
    state = { kind: "running", run, stale, errorLine };
    render();
    options.onRun(run);
    if (run.sourceLine !== null && !stale) options.onSourceLine(run.sourceLine);
  }

  function start(snapshot: ScriptSnapshot, id: string) {
    setRun(startPlaytest(snapshot.playtest, snapshot.graph, id));
  }

  function interact(step: (run: PlaytestRun) => PlaytestRun) {
    if (state.kind !== "running") return;
    const next = step(state.run);
    if (next === state.run) return;
    panel.focus({ preventScroll: true });
    setRun(next);
  }

  function resetPanel(open: boolean) {
    previewedEdge = null;
    state = { kind: "loading" };
    panel.hidden = !open;
    options.onOpenChange(open);
    (open ? panel : trigger).focus({ preventScroll: true });
    render();
    options.onRun(null);
  }

  async function check() {
    const request = ++requestNumber;
    const previousStart = state.kind === "running" ? state.run.startNodeId : null;
    sourceAtStart = options.getSource();
    resetPanel(true);

    let result: PlaytestPreparation;
    try {
      result = await options.prepare(sourceAtStart);
    } catch (error) {
      result = { diagnostics: [{ severity: "error", message: error instanceof Error ? error.message : "Couldn't check the Markdown. Try again." }] };
    }
    if (request !== requestNumber) return;
    if ("diagnostics" in result) {
      const diagnostics = result.diagnostics.filter(issue => issue.severity === "error");
      diagnostics.sort((first, second) => (first.line ?? Infinity) - (second.line ?? Infinity));
      state = { kind: "issues", diagnostics };
    } else {
      const starts = result.graph.start_nodes;
      const startId = starts.length === 1 ? starts[0] : starts.find(id => id === previousStart);
      if (startId) return start(result, startId);
      state = starts.length ? { kind: "pick-start", snapshot: result } : { kind: "no-start" };
    }
    render();
  }

  function close() {
    if (panel.hidden) return;
    requestNumber++;
    resetPanel(false);
  }

  const actions = {
    close, check,
    start(id: string) {
      if (state.kind !== "pick-start") return;
      panel.focus({ preventScroll: true });
      start(state.snapshot, id);
    },
    next: () => interact(continuePlaytest),
    choose: (index: number) => interact(run => choosePlaytest(run, index)),
    restart: () => interact(restartPlaytest),
    preview(choice: PlaytestChoice | null) {
      if (state.kind !== "running" || state.run.phase !== "choices") return;
      const edge = choice?.edgeId ?? null;
      if (edge === previewedEdge) return;
      previewedEdge = edge;
      options.onPreview(choice);
    },
    showLine: options.onDiagnosticLine,
    openStartingNodes() { close(); options.onStartingNodes(); },
  };

  trigger.addEventListener("click", () => panel.hidden ? void check() : close());
  panel.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    // Let the browser handle Space here before React Flow's page-wide pan shortcut.
    if (event.key === " ") event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (state.kind !== "running") return;
    const key = event.key.toLowerCase();
    if (key === "r") {
      event.preventDefault();
      actions.restart();
    } else if (/^[1-9]$/.test(key)) {
      const choice = state.run.choices.find(item => item.number === Number(key));
      if (choice && state.run.phase === "choices") {
        event.preventDefault();
        actions.choose(choice.index);
      }
    } else if (key === "enter" && state.run.phase === "line"
        && !(event.target instanceof Element && event.target.closest("button, [role=button]"))) {
      event.preventDefault();
      actions.next();
    }
  });

  return {
    get isOpen() { return !panel.hidden; },
    close,
    refreshSource(source: string) {
      if (state.kind !== "running") return;
      const stale = source !== sourceAtStart;
      if (stale !== state.stale) {
        state = { ...state, stale };
        render();
      }
    },
  };
}
