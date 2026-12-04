import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, ChevronDown, LockKeyhole, Play, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Button } from "../components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../components/ui/collapsible";
import { RadioGroup, RadioGroupItem } from "../components/ui/radio-group";
import type { Diagnostic } from "../graph/contract";
import type { PlaytestChoice, PlaytestLogEntry, PlaytestRun } from "./playtest";

export type PanelState =
  | { kind: "loading" }
  | { kind: "issues"; diagnostics: Diagnostic[] }
  | { kind: "no-start" }
  | { kind: "pick-start"; starts: string[] }
  | { kind: "running"; run: PlaytestRun; stale: boolean; errorLine?: string };

interface Actions {
  close(): void;
  check(): void;
  start(startNodeId: string): void;
  next(): void;
  choose(index: number): void;
  restart(): void;
  preview(choice: PlaytestChoice | null): void;
  showLine(line: number): void;
  openStartingNodes(): void;
}

function Variables({ run }: { run: PlaytestRun }) {
  return <Collapsible defaultOpen className="pt-variables">
    <CollapsibleTrigger className="pt-variable-trigger">
      Variables <span>{run.variables.length}</span><ChevronDown aria-hidden="true" />
    </CollapsibleTrigger>
    <CollapsibleContent>
      <div className="pt-variable-list">
        {run.variables.map(variable => {
          const changed = variable.value !== variable.initial_value;
          return <div className="pt-variable" data-fresh={variable.fresh || undefined} key={JSON.stringify([variable.node_id, variable.name])}>
            <span className="pt-var-name" title={[variable.node_id, variable.name].filter(Boolean).join(" · ")}>
              {variable.name}<small>{variable.type}</small>
            </span>
            <span className="pt-value" data-changed={changed}>
              {changed && <s>{String(variable.initial_value)}</s>}
              <strong>{String(variable.value)}</strong>
            </span>
          </div>;
        })}
      </div>
    </CollapsibleContent>
  </Collapsible>;
}

function LogRow({ entry, live }: { entry: PlaytestLogEntry; live: boolean }) {
  switch (entry.kind) {
    case "enter":
      return <div className="pt-enter"><b>{entry.nodeId}</b></div>;
    case "say":
      return <div className={live ? "pt-say is-live animate-in fade-in slide-in-from-bottom-1" : "pt-say"}>
        <strong>{entry.speaker}</strong><p>{entry.text}</p>
      </div>;
    case "pick":
      return <div className="pt-player-choice">{entry.text}</div>;
    case "set":
      return <div className="pt-event"><span className="pt-event-tag" data-kind="set">Set</span>
        <span>{entry.name}</span><s>{String(entry.from)}</s><span>→</span><b>{String(entry.to)}</b>
      </div>;
    case "jump":
    case "skip":
      return <div className="pt-event"><span className="pt-event-tag" data-kind={entry.kind}>
        {entry.kind === "jump" ? "Jump" : "No jump"}
      </span><span>{entry.note}</span></div>;
  }
}

function Transcript({ log }: { log: PlaytestLogEntry[] }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [log]);
  let lastSay = log.length - 1;
  while (lastSay >= 0 && log[lastSay].kind !== "say") lastSay--;
  return <div className="pt-transcript" role="log" aria-label="Dialogue transcript" ref={box} tabIndex={0}>
    {log.map((entry, index) => <LogRow key={index} entry={entry} live={index === lastSay} />)}
  </div>;
}

function Replies({ choices, actions }: { choices: PlaytestChoice[]; actions: Actions }) {
  const hovered = useRef<PlaytestChoice | null>(null);
  const focused = useRef<PlaytestChoice | null>(null);
  return <>
    <h3>Choose a reply</h3>
    {choices.map(choice =>
      <Button key={choice.index} className="pt-reply" variant="outline" disabled={choice.locked}
        onClick={() => actions.choose(choice.index)}
        onMouseEnter={() => { hovered.current = choice; actions.preview(choice); }}
        onMouseLeave={() => { hovered.current = null; actions.preview(focused.current); }}
        onFocus={() => { focused.current = choice; actions.preview(choice); }}
        onBlur={() => { focused.current = null; actions.preview(hovered.current); }}>
        <span className="pt-shortcut">{choice.locked ? <LockKeyhole aria-label="Locked" /> : choice.number}</span>
        <span>{choice.text}{choice.locked && <small>Needs {choice.condition} · now {choice.now}</small>}</span>
      </Button>)}
  </>;
}

function RunActions({ run, actions, errorLine }: { run: PlaytestRun; actions: Actions; errorLine?: string }) {
  if (run.phase === "line") return <div className="pt-actions pt-continue">
    <Button className="pt-primary" onClick={actions.next}>Continue <ArrowRight aria-hidden="true" /></Button>
    <span className="pt-hint"><kbd>Enter</kbd> or <kbd>Space</kbd></span>
  </div>;
  const allLocked = run.stopReason === "all-locked";
  const ended = run.phase === "ended";
  return <div className="pt-actions">
    {(run.phase === "choices" || allLocked) && <Replies choices={run.choices} actions={actions} />}
    {run.phase !== "choices" && <div className="pt-result" data-warning={!ended}>
      <h3 role="status">{ended ? <CheckCircle2 aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
        {ended ? "Dialogue ended" : allLocked ? "No choice is available here" : "Playtest stopped"}
      </h3>
      <p>{run.message}</p>
      {errorLine && <pre>{errorLine}</pre>}
      <div className="pt-row">
        <Button className="pt-primary" onClick={actions.restart}>{ended ? "Play again" : "Restart"}</Button>
        {ended && <Button variant="outline" className="pt-secondary" onClick={actions.close}>Close</Button>}
      </div>
    </div>}
  </div>;
}

function StartingNodePicker({ starts, start }: { starts: string[]; start(id: string): void }) {
  const [selected, setSelected] = useState(starts[0]);
  return <div className="pt-state">
    <span className="pt-disc"><Play aria-hidden="true" /></span>
    <h2>Ready to play</h2>
    <p>This dialogue has {starts.length} starting nodes. Pick where this playtest begins.</p>
    <RadioGroup className="pt-starts" aria-label="Start from" value={selected}
      onValueChange={value => { if (typeof value === "string") setSelected(value); }}>
      {starts.map((id, index) =>
        <label key={id} className="pt-start" data-selected={selected === id}>
          <RadioGroupItem value={id} aria-label={id} /><span>{id}</span>{index === 0 && <small>listed first</small>}
        </label>)}
    </RadioGroup>
    <Button className="pt-primary pt-go" onClick={() => start(selected)}>Start playtest</Button>
    <div className="pt-keys" aria-label="Keyboard shortcuts">
      <span><kbd>Enter</kbd> continue</span><span><kbd>1</kbd>–<kbd>9</kbd> choose</span>
      <span><kbd>R</kbd> restart</span><span><kbd>Esc</kbd> stop</span>
    </div>
  </div>;
}

function Blocked({ diagnostics, actions }: { diagnostics?: Diagnostic[]; actions: Actions }) {
  const missing = diagnostics?.filter(d => d.target && d.transition_kind) ?? [];
  const onlyTargets = missing.length > 0 && missing.length === diagnostics?.length;
  const sameKind = onlyTargets && missing.every(d => d.transition_kind === missing[0].transition_kind);
  const kind = sameKind ? missing[0].transition_kind : "link";
  let description = diagnostics?.some(issue => issue.line)
    ? "Fix the errors in the Markdown, then check again."
    : "Check the message below, then try again.";
  if (onlyTargets) {
    const count = missing.length;
    description = `The continuity check found ${count} ${kind}${count === 1 ? "" : "s"} that ${count === 1 ? "points" : "point"} to a node that doesn't exist. Fix ${count === 1 ? "it" : "them"} in the Markdown, then check again.`;
  }
  return <div className="pt-state">
    <span className="pt-disc is-error"><TriangleAlert aria-hidden="true" /></span>
    <h2 role="alert">{diagnostics ? "Playtest can't start" : "Choose a starting node first"}</h2>
    <p>{diagnostics ? description : "A playtest begins at a starting node, and this dialogue has none yet."}</p>
    {diagnostics && <div className="pt-issues">
      {diagnostics.map((issue, index) =>
        <Button key={index} className="pt-issue" variant="outline" disabled={!issue.line}
          onClick={() => { if (issue.line) actions.showLine(issue.line); }}>
          <span className="pt-line">{issue.line ? `Line ${issue.line}` : "Error"}</span>
          {issue.transition_kind && issue.target ?
            <span>{issue.transition_kind === "choice" ? `Choice "${issue.choice_text ?? ""}"` : "Jump"} → <b>{issue.target}</b></span> :
            <span>{issue.message}</span>}
          {(issue.node_id || issue.target) && <small>
            {issue.node_id && `In ${issue.node_id}. `}{issue.target && `No node has the ID ${issue.target}.`}
          </small>}
        </Button>)}
    </div>}
    {diagnostics
      ? <Button variant="outline" className="pt-secondary pt-go" onClick={actions.check}>Check again</Button>
      : <Button className="pt-primary pt-go" onClick={actions.openStartingNodes}>Open Starting nodes</Button>}
  </div>;
}

export default function PlaytestPanel({ state, actions }: { state: PanelState; actions: Actions }) {
  const run = state.kind === "running" ? state.run : null;
  const failed = state.kind === "issues" || state.kind === "no-start" || run?.phase === "stuck";
  const chip = run ? (run.phase === "ended" ? `Ended at ${run.nodeId}` : run.nodeId)
    : state.kind === "issues" ? "Can't start" : state.kind === "no-start" ? "No starting node"
    : state.kind === "loading" ? "Checking…" : "Not started";
  const nodeCount = run?.script.data.nodes.length ?? 0;
  const picks = run?.log.filter(entry => entry.kind === "pick").length ?? 0;
  return <>
    <header className="pt-header">
      <div className="pt-row"><h2>Playtest</h2>
        <span className="pt-chip" title={chip} data-state={failed ? "error" : run?.phase === "ended" ? "done" : "active"}><i />{chip}</span>
      </div>
      <div className="pt-row">
        {run && <Button variant="ghost" size="sm" className="pt-ghost" onClick={actions.restart}><RotateCcw aria-hidden="true" />Restart</Button>}
        <Button variant="ghost" size="icon-sm" className="pt-ghost pt-close" aria-label="Close playtest" onClick={actions.close}><X aria-hidden="true" /></Button>
      </div>
    </header>
    {state.kind === "loading" && <div className="pt-state" role="status">Checking the Markdown…</div>}
    {state.kind === "pick-start" && <StartingNodePicker starts={state.starts} start={actions.start} />}
    {state.kind === "issues" && <Blocked diagnostics={state.diagnostics} actions={actions} />}
    {state.kind === "no-start" && <Blocked actions={actions} />}
    {state.kind === "running" && <>
      {state.stale && <div className="pt-banner" role="status">
        <TriangleAlert aria-hidden="true" /><span>The Markdown changed after this playtest started. You are still playing the earlier text.</span>
        <Button variant="outline" size="sm" className="pt-secondary" onClick={actions.check}>Restart with changes</Button>
      </div>}
      <Variables run={state.run} />
      <Transcript log={state.run.log} />
      <RunActions run={state.run} errorLine={state.errorLine} actions={actions} />
    </>}
    <footer className="pt-footer">
      <span>{run && `${run.visitedNodes.size} of ${nodeCount} ${nodeCount === 1 ? "node" : "nodes"} visited · ${picks} ${picks === 1 ? "choice" : "choices"} made`}</span>
      <span className="pt-hint"><kbd>Esc</kbd> {run ? "stop" : "close"}</span>
    </footer>
  </>;
}
