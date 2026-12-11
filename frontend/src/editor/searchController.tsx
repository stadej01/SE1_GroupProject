import { diagnosticLines } from "./source";
import type { Diagnostic } from "../graph/contract";
import { createRoot } from "react-dom/client";
import { SearchSidebar } from "./SearchSidebar";
import type { SearchMatch, SearchSelection } from "./search";
import { mountSearchHighlight } from "./searchHighlight";

export function mountSearch(options: {
  trigger: HTMLButtonElement;
  panel: HTMLElement;
  source: HTMLTextAreaElement;
  gutter: HTMLElement;
  pendingMarkdown(): string | null;
  onOpen(): void;
  onClose(): void;
  onSelect(selection: SearchSelection): void;
}) {
  const { trigger, panel, source } = options;
  const root = createRoot(panel);
  const highlight = mountSearchHighlight(source, options.gutter);
  let selection: SearchSelection = { current: null, hits: [] };
  let problems = diagnosticLines([]);
  let paused = false;
  let request = 0;
  let initialQuery = "";

  function select(current: SearchMatch | null, hits: SearchMatch[]) {
    selection = { current, hits };
    highlight(current, hits, problems);
    options.onSelect(selection);
  }
  function refresh() {
    root.render(<SearchSidebar key={request} initialQuery={initialQuery} open={!panel.hidden} source={source.value}
      paused={paused} onResume={resume} pending={options.pendingMarkdown()} onClose={close} onReveal={select} />);
  }
  function resume() {
    if (!paused) return;
    paused = false;
    refresh();
  }
  function setOpen(open: boolean) {
    panel.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    trigger.setAttribute("aria-pressed", String(open));
  }
  function close() {
    setOpen(false);
    refresh();
    trigger.focus();
    options.onClose();
  }
  trigger.addEventListener("click", () => panel.hidden ? controller.open() : close());

  const controller = {
    get isOpen() { return !panel.hidden; },
    get selection() { return selection; },
    setDiagnostics(issues: readonly Diagnostic[]) {
      if (!problems.size && !issues.length) return;
      problems = diagnosticLines(issues);
      highlight(selection.current, selection.hits, problems);
    },
    open(query?: string) {
      if (query !== undefined) { initialQuery = query; request++; }
      options.onOpen();
      paused = false;
      setOpen(true);
      refresh();
      const field = panel.querySelector("input");
      field?.focus();
      field?.select();
    },
    close,
    pause() {
      if (panel.hidden || paused) return;
      paused = true;
      refresh();
    },
    refresh,
  };
  return controller;
}
