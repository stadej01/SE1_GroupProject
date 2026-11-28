import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { groupMatches, searchDialogue, snippetWindow, type SearchMatch } from "./search";
import { paintedSegments, type MatchKind, type Span } from "./highlight";

export function PaintedText({ text, hits, current, syntax = false, from, to }: {
  text: string; hits: Span[]; current: Span | null; syntax?: boolean; from?: number; to?: number;
}) {
  return <>{paintedSegments(text, hits, current, syntax, from, to).map((p, i) => p.hit
    ? <mark key={i} className={p.current ? "current" : p.color}>{p.text}</mark>
    : <span key={i} className={p.color || undefined}>{p.text}</span>)}</>;
}

function ChoiceSnippet({ hit, hits, current, from, to }: {
  hit: SearchMatch; hits: SearchMatch[]; current: SearchMatch | null; from: number; to: number;
}) {
  return <span className="snippet choice-snippet">
    <span className="choice-before"><bdi><PaintedText text={hit.text} hits={hits} current={current} from={from} to={hit.start}/></bdi></span>
    <mark className={current ? "current" : undefined}>{hit.text.slice(hit.start, hit.end)}</mark>
    <span className="choice-after"><PaintedText text={hit.text} hits={hits} current={current} from={hit.end} to={to}/></span>
  </span>;
}

const symbols = {
  Dialogue: "M21 14a2 2 0 0 1-2 2H9l-5 4V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z",
  Choices: "M5 4v11a3 3 0 0 0 3 3h10m-4-4 4 4-4 4M5 7h13m-4-4 4 4-4 4",
  Variables: "M9 3H7c-2 0-2 2-2 4v2c0 2-1 3-3 3 2 0 3 1 3 3v2c0 2 0 4 2 4h2m6-18h2c2 0 2 2 2 4v2c0 2 1 3 3 3-2 0-3 1-3 3v2c0 2 0 4-2 4h-2",
  Nodes: "M5 5h14v14H5z", graph: "M3 3h6v6H3zM15 15h6v6h-6zM6 9v9h9",
  find: "M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0", close: "m6 6 12 12M18 6 6 18",
  up: "m6 14 6-6 6 6", down: "m6 9 6 6 6-6", refs: "M2 12h13m-5-5 5 5-5 5m9-13v16",
};
export function SearchIcon({ name }: { name: keyof typeof symbols }) {
  return <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={symbols[name]} /></svg>;
}

interface Props {
  open: boolean; source: string; pending: string | null; initialQuery: string;
  paused: boolean; onResume(): void; onClose(): void;
  onReveal(active: SearchMatch | null, hits: SearchMatch[]): void;
}

export function SearchSidebar({ open, source, pending, initialQuery, paused, onResume, onClose, onReveal }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [matchCase, setMatchCase] = useState(false);
  const [picked, setPicked] = useState<SearchMatch | null>(null);
  const [folded, setFolded] = useState<Set<MatchKind>>(new Set());
  const field = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  const groups = useMemo(() => groupMatches(searchDialogue(source, pending, open ? query : "", matchCase)), [source, pending, query, open, matchCase]);
  const hits = useMemo(() => groups.flatMap(g => g.matches), [groups]);
  const same = (h: SearchMatch) => h.node === picked?.node && h.start === picked.start && h.text === picked.text;
  let index = picked ? hits.findIndex(h => same(h) && h.line === picked.line && h.graphLine === picked.graphLine) : -1;
  if (index < 0 && picked?.line === null) index = hits.findIndex(h => same(h) && h.line === picked.graphLine);
  if (index < 0 && picked) index = hits.findIndex(same);
  index = Math.max(index, 0);
  const active = hits[index] ?? null;

  useLayoutEffect(() => { if (open) { field.current?.focus(); field.current?.select(); } }, [open]);
  useLayoutEffect(() => {
    onReveal(paused ? null : active, hits);
    if (!paused) row.current?.scrollIntoView({ block: "nearest" });
  }, [active, hits, paused, onReveal]);

  function toggle(kind: MatchKind) {
    setFolded(prev => { const next = new Set(prev); if (!next.delete(kind)) next.add(kind); return next; });
  }
  function select(hit: SearchMatch) {
    onResume(); setPicked(hit);
    if (folded.has(hit.kind)) toggle(hit.kind);
    if (hit === active) onReveal(hit, hits);
  }
  function move(d: number) { if (hits.length) select(hits[(index + d + hits.length) % hits.length]); }
  function change(text: string) { setQuery(text); setPicked(null); setFolded(new Set()); onResume(); }

  return <section className="search-panel" aria-label="Find in dialogue" onKeyDown={e => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") { e.stopPropagation(); onClose(); }
    if (e.key === "Backspace" || e.key === "Delete") e.stopPropagation();
    if (!e.metaKey && !e.ctrlKey && ((e.key === "Enter" && e.target === field.current) || ["ArrowUp", "ArrowDown"].includes(e.key))) {
      e.preventDefault(); e.stopPropagation(); move(e.shiftKey || e.key === "ArrowUp" ? -1 : 1);
      if ((e.target as HTMLElement).closest(".search-results")) requestAnimationFrame(() => row.current?.focus({ preventScroll: true }));
    }
  }}>
    <div className="search-top"><div className="search-field"><SearchIcon name="find"/>
      <input ref={field} aria-label="Search dialogue" placeholder="Find" autoComplete="off" spellCheck={false} value={query}
        onFocus={onResume} onChange={e => change(e.target.value)}/>
      {query && <button className="search-mini" aria-label="Clear search" title="Clear search" onClick={() => { change(""); field.current?.focus(); }}><SearchIcon name="close"/></button>}
      <button className="search-case" aria-pressed={matchCase} aria-label="Match case" title="Match case" onClick={() => { setMatchCase(!matchCase); setPicked(null); onResume(); }}>Aa</button>
    </div><button className="search-icon" aria-label="Close search" title="Close search (Esc)" onClick={onClose}><SearchIcon name="close"/></button></div>
    <div className="search-summary"><span role="status">{hits.length > 0 && `${index + 1} of ${hits.length}`}</span>
      {hits.length > 1 && <><button className="search-icon" aria-label="Previous match" title="Previous match (Shift+Enter)" onClick={() => move(-1)}><SearchIcon name="up"/></button>
        <button className="search-icon" aria-label="Next match" title="Next match (Enter)" onClick={() => move(1)}><SearchIcon name="down"/></button></>}
    </div>
    <div className="search-results">{!!query.trim() && !hits.length && <p className="search-empty" role="status">No matches</p>}
      {groups.map(({ kind, matches, rows }) => <section className="search-group" data-kind={kind} key={kind}>
        <button className="search-band" aria-expanded={!folded.has(kind)} onClick={() => toggle(kind)}>
          <SearchIcon name={kind}/><span>{kind}</span><b>{matches.length}</b><SearchIcon name="down"/>
        </button>
        {!folded.has(kind) && <div className="search-rows">{rows.map(matches => {
          const current = active && matches.includes(active) && !paused ? active : null;
          const h = current ?? matches[0];
          const code = kind === "Variables" || kind === "Nodes";
          const w = snippetWindow(h, kind === "Choices" ? h.text.length : undefined);
          return <button className="search-result" key={h.line ?? "g" + h.graphLine} ref={current ? row : undefined}
            aria-current={current ? "true" : undefined} onClick={() => select(matches[0])}>
            {kind === "Choices" ? <ChoiceSnippet hit={h} hits={matches} current={current} from={w.from} to={w.to}/> :
              <span className={code ? "snippet code" : "snippet"}>{w.prefix && "…"}<PaintedText text={h.text} hits={matches} current={current} syntax={code} {...w}/>{w.suffix && "…"}</span>}
            <span className="search-location">{h.line === null ? <span role="img" aria-label="Not in the Markdown yet" title="Not in the Markdown yet"><SearchIcon name="graph"/></span> : <><span className="visually-hidden">Line </span>{h.line}</>}</span>
            <span className="search-owner">{h.node || "Markdown"}{kind === "Dialogue" && h.speaker && " · " + h.speaker}</span>
          </button>;
        })}</div>}
      </section>)}
    </div>
  </section>;
}
