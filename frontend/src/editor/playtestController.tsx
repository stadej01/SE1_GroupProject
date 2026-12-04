import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import type { Diagnostic, DialogueGraph } from "../graph/contract";
import {
  choosePlaytest, continuePlaytest, restartPlaytest, startPlaytest,
  type PlaytestChoice, type PlaytestData, type PlaytestRun,
} from "./playtest";
import type { PanelState } from "./PlaytestPanel";
import "../styles/ui.css";
import "./playtest.css";

const PlaytestPanel = lazy(() => import("./PlaytestPanel"));

type ScriptSnapshot = { graph: DialogueGraph; playtest: PlaytestData };
export type PlaytestPreparation = ScriptSnapshot | { diagnostics: Diagnostic[] };

export interface PlaytestChange {
  run: PlaytestRun | null;
  preview: { edgeId: string; target: string } | null;
  progressed: boolean;
}

interface Options {
  panel: HTMLElement;
  trigger: HTMLButtonElement;
  getSource(): string;
  prepare(source: string): Promise<PlaytestPreparation>;
  onChange(change: PlaytestChange): void;
  onSourceLine(line: number): void;
  onDiagnosticLine?(line: number): void;
  onStartingNodes(): void;
}

export function mountPlaytest(options: Options) {
  const { panel, trigger } = options;
  const root = createRoot(panel);
  let state: PanelState = { kind: "loading" };
  let snapshot: ScriptSnapshot | null = null;
  let sourceAtStart = "";
  let requestNumber = 0;
  let previewedEdge: string | null = null;

  function render() {
    root.render(<Suspense fallback={<p role="status">Loading playtest…</p>}>
      <PlaytestPanel state={state} actions={actions}/>
    </Suspense>);
    const label = trigger.querySelector("[data-playtest-label]");
    if (label) label.textContent = state.kind === "running" ? "Stop playtest" : "Playtest";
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
    options.onChange({ run, preview: null, progressed: true });
    if (run.sourceLine !== null && !stale) options.onSourceLine(run.sourceLine);
  }

  function next() {
    if (state.kind !== "running" || state.run.phase !== "line") return;
    panel.focus({ preventScroll: true });
    setRun(continuePlaytest(state.run));
  }

  function choose(index: number) {
    if (state.kind !== "running" || state.run.phase !== "choices") return;
    panel.focus({ preventScroll: true });
    setRun(choosePlaytest(state.run, index));
  }

  function start(id: string) {
    if (!snapshot) return;
    setRun(startPlaytest(snapshot.playtest, snapshot.graph, id));
  }

  async function check() {
    const request = ++requestNumber;
    const previousStart = state.kind === "running" ? state.run.startNodeId : null;
    sourceAtStart = options.getSource();
    snapshot = null;
    state = { kind: "loading" };
    previewedEdge = null;
    panel.hidden = false;
    panel.focus({ preventScroll: true });
    render();
    options.onChange({ run: null, preview: null, progressed: true });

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
      snapshot = result;
      const starts = result.graph.start_nodes;
      const startId = starts.length === 1 ? starts[0] : starts.find(id => id === previousStart);
      if (startId) {
        start(startId);
        return;
      }
      state = starts.length ? { kind: "pick-start", starts } : { kind: "no-start" };
    }
    render();
  }

  function close() {
    if (panel.hidden) return;
    requestNumber++;
    previewedEdge = null;
    snapshot = null;
    state = { kind: "loading" };
    panel.hidden = true;
    render();
    options.onChange({ run: null, preview: null, progressed: true });
    trigger.focus({ preventScroll: true });
  }

  const actions = {
    close, check, next, choose,
    start(id: string) {
      panel.focus({ preventScroll: true });
      start(id);
    },
    restart() {
      if (state.kind !== "running") return;
      panel.focus({ preventScroll: true });
      setRun(restartPlaytest(state.run));
    },
    preview(choice: PlaytestChoice | null) {
      if (state.kind !== "running" || state.run.phase !== "choices") return;
      const edge = choice?.edgeId ?? null;
      if (edge === previewedEdge) return;
      previewedEdge = edge;
      options.onChange({ run: state.run, preview: choice ? { edgeId: choice.edgeId, target: choice.target } : null, progressed: false });
    },
    showLine: options.onDiagnosticLine ?? options.onSourceLine,
    openStartingNodes() { close(); options.onStartingNodes(); },
  };

  trigger.addEventListener("click", () => panel.hidden ? void check() : close());
  panel.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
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
        choose(choice.index);
      }
    } else if ((key === "enter" || key === " ") && state.run.phase === "line"
        && !(event.target instanceof Element && event.target.closest("button, [role=button]"))) {
      event.preventDefault();
      next();
    }
  });

  return {
    get isOpen() { return !panel.hidden; },
    open: check,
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
