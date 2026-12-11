import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import type { GuideTab } from "./SyntaxGuidePanel";
import { addedLines, insertSnippet, lessonAnswer, lessonProgress, lessonStart } from "./syntaxGuide";
import { practiceSheets, type PracticeSheets } from "./practiceSheets";
import "./syntaxGuide.css";

const SyntaxGuide = lazy(() => import("./SyntaxGuidePanel"));
export { practiceSheets };

interface Options {
  panel: HTMLElement;
  trigger: HTMLButtonElement;
  source: HTMLTextAreaElement;
  sheets?: PracticeSheets;
  tutorialUrl?: string;
  homeUrl: string;
  parsed(): boolean;
  pending(): string | null;
  onOpen(): void;
  loadSheet(text: string): void;
}

export function mountSyntaxGuide(options: Options) {
  const { source, sheets, panel, trigger } = options;
  const root = createRoot(panel);
  let wanted = Boolean(sheets);
  let tab: GuideTab = sheets ? "learn" : "reference";
  let usedSource = false;
  let marks: { line: number; element: HTMLElement }[] = [];
  let markTimer: number | undefined;

  function clearMarks() {
    clearTimeout(markTimer);
    for (const mark of marks) mark.element.remove();
    marks = [];
  }
  function positionMarks() {
    if (!marks.length) return;
    const style = getComputedStyle(source);
    const height = parseFloat(style.lineHeight);
    for (const mark of marks) {
      mark.element.style.top = (parseFloat(style.paddingTop) + (mark.line - 1) * height - source.scrollTop) + "px";
      mark.element.style.height = height + "px";
    }
  }
  function markLines(lines: number[]) {
    clearMarks();
    marks = lines.map(line => {
      const element = document.createElement("div");
      element.className = "source-line-mark is-new";
      element.setAttribute("aria-hidden", "true");
      source.parentElement!.append(element);
      return { line, element };
    });
    if (lines.length) source.scrollTop = Math.max(0, lines[0] - 3) * parseFloat(getComputedStyle(source).lineHeight);
    positionMarks();
    markTimer = window.setTimeout(clearMarks, 2400);
  }
  function refresh() {
    const index = sheets?.index ?? 0;
    const goals = sheets ? lessonProgress(index, source.value, options.parsed()) : [];
    if (sheets && goals.every(goal => goal.done)) sheets.complete();
    if (panel.hidden) return;
    root.render(<Suspense fallback={<p role="status">Loading syntax guide…</p>}>
      <SyntaxGuide index={index} tab={tab} goals={goals} practice={Boolean(sheets)}
        completed={sheets?.completed ?? []} blocked={options.pending() !== null}
        atStart={Boolean(sheets && source.value === lessonStart(index))}
        tutorialUrl={options.tutorialUrl} homeUrl={options.homeUrl}
        onTab={next => { tab = next; refresh(); }} onClose={close}
        onLesson={next => {
          if (!sheets || next === sheets.index) return;
          sheets.write(options.pending() ?? source.value);
          sheets.open(next);
          usedSource = false;
          options.loadSheet(sheets.text);
        }}
        onAnswer={() => {
          if (!sheets || options.pending() !== null) return;
          options.loadSheet(lessonAnswer(index));
          markLines(addedLines(index));
        }}
        onReset={() => {
          if (sheets && options.pending() === null) options.loadSheet(lessonStart(index));
        }}
        onInsert={(sample, top) => {
          if (options.pending() !== null || source.disabled) return;
          const inserted = insertSnippet(source.value, sample, usedSource ? source.selectionStart : null, top);
          source.value = inserted.text;
          source.dispatchEvent(new Event("input"));
          source.focus();
          source.setSelectionRange(inserted.caret, inserted.caret);
          markLines([inserted.line]);
        }} />
    </Suspense>);
  }
  function show(visible: boolean) {
    panel.hidden = !visible;
    trigger.setAttribute("aria-expanded", String(visible));
    trigger.setAttribute("aria-pressed", String(visible));
    refresh();
  }
  function open(nextTab = tab) {
    wanted = true;
    tab = nextTab;
    options.onOpen();
    show(true);
  }
  function close() {
    wanted = false;
    show(false);
    trigger.focus();
  }

  source.addEventListener("input", clearMarks);
  source.addEventListener("focus", () => { usedSource = true; });
  source.addEventListener("scroll", positionMarks);
  trigger.addEventListener("click", () => panel.hidden ? open() : close());
  return {
    refresh, open, close,
    suspend() { if (!panel.hidden) show(false); },
    resume() { if (sheets && wanted) show(true); },
    get isOpen() { return !panel.hidden; },
  };
}
