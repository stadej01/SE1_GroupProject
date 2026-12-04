import { createContext, useContext } from "react";
import { Check, Play } from "lucide-react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { DialogueNodeData } from "../graph/toFlow";
import { type SearchMatch, snippetWindow } from "../editor/search";
import { cardField } from "../editor/graphSearch";
import { PaintedText } from "../editor/PaintedText";
import { SearchIcon } from "../editor/SearchIcon";

export interface PlaytestGraphMarks {
  current: string;
  lastEdgeId: string | null;
  step: number;
  visited: ReadonlySet<string>;
  edges: ReadonlySet<string>;
  selected: string | null;
  preview: { edgeId: string; target: string } | null;
}
export const PlaytestGraphContext = createContext<PlaytestGraphMarks | null>(null);
export const EditingNodeContext = createContext<string | null>(null);
export const SearchMatchContext = createContext<{
  byNode: Map<string, SearchMatch[]>; current: SearchMatch | null; references: Map<string, number>;
  graphOnly: Set<string>; findReferences(id: string): void; hovering: string | null; sources: Set<string>;
}>({ byNode: new Map(), current: null, references: new Map(), graphOnly: new Set(), findReferences() {}, hovering: null, sources: new Set() });

// review comment counts by node ID. Kept out of the node data, because
// that data is turned back into Markdown.
export const CommentCountContext = createContext<ReadonlyMap<string, number>>(new Map());

// A speech bubble drawn in the text color, so it looks the same on every system.
// Decorative only: the badge's text says how many comments there are.
function CommentIcon() {
  return (
    <svg className="dlg-node__comments-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5v-2.5h-.5a1 1 0 0 1-1-1z"
        fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
      />
    </svg>
  );
}

const SWATCH: Record<string, string> = { blue: "#3d5a80", red: "#b23a48", green: "#4f7942", purple: "#6b4e9b" };

export function DialogueNode({ data, selected }: NodeProps<Node<DialogueNodeData, "dialogue">>) {
  const search = useContext(SearchMatchContext);
  const commentCount = useContext(CommentCountContext).get(data.id) ?? 0;
  const hits = search.byNode.get(data.id) ?? [];
  const current = search.current?.node === data.id ? search.current : null;
  const inline = hits.map(h => cardField(data, h)).filter(h => h !== null);
  const paint = (field: string, text: string) => {
    const ranges = inline.filter(i => i.field === field);
    return <PaintedText text={text} hits={ranges} current={ranges.find(i => i.match === current) ?? null}/>;
  };
  const extra = current && current.kind !== "Choices" && !inline.some(i => i.match === current) ? current : null;
  const w = extra && snippetWindow(extra, 28);
  const editing = useContext(EditingNodeContext);
  const playtest = useContext(PlaytestGraphContext);
  const playing = playtest?.current === data.id;
  const visited = !playing && playtest?.visited.has(data.id);
  const chosen = playtest ? playtest.selected === data.id : editing === null ? !search.current && selected : editing === data.id;
  const vertical = document.querySelector<HTMLSelectElement>("#graph-layout")?.value === "vertical";
  const hovered = search.hovering === data.id;
  const muted = search.hovering ? (!hovered && !search.sources.has(data.id) ? "hover-fade" : "") : search.byNode.size && !hits.length ? "search-dim" : "";
  const exits = data.exits;
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  const details = [count(data.dialogue_lines?.length ?? 0, "line")];
  if (exits?.choices) details.push(count(exits.choices, "choice"));
  if (exits?.jumps) details.push(count(exits.jumps, "jump"));
  const refs = search.references.get(data.id) ?? 0;
  const endpoints = <>
    {data.is_start && <span className="dlg-node__start">START</span>}
    {data.is_end && <span className="dlg-node__end">END</span>}
  </>;
  return <div className={["dlg-node", playing && "play-current", visited && "play-visited", playtest?.preview?.target === data.id && "play-preview", current && "search-node", chosen && "selected-node", hovered && "hover-node", muted].filter(Boolean).join(" ")}
    style={{ borderLeftColor: SWATCH[data.color ?? ""] ?? "#7f8fa1" }}>
    <Handle type="target" position={vertical ? Position.Top : Position.Left} id="in"/>
    {hits.length > 0 && <span className="node-hit-count">{hits.length}</span>}
    {playtest && <div className="dlg-node__play-flags">
      {endpoints}
      {playing && <span className="dlg-node__current-flag"><Play aria-hidden="true" />CURRENT</span>}
      {visited && <span className="dlg-node__visited-flag"><Check aria-hidden="true" />Visited</span>}
    </div>}
    <div className="dlg-node__heading"><div className="dlg-node__id" title={data.id}>{paint("id", data.id)}</div>
      <div className="dlg-node__markers">
        {commentCount > 0 && (
          <span className="dlg-node__comments" title={count(commentCount, "comment")}>
            <CommentIcon />
            {commentCount}
            <span className="visually-hidden"> comment{commentCount === 1 ? "" : "s"}</span>
          </span>
        )}
        {!playtest && endpoints}
      </div>
    </div>
    <div className="dlg-node__preview">{data.dialogue_lines?.length ? data.dialogue_lines.map((line, i) =>
      <div key={i} className="dlg-node__line"><strong>{paint("speaker-" + i, line.speaker)}:</strong>{" "}{paint("speech-" + i, line.text)}</div>) : (data.preview || "No dialogue lines")}</div>
    {extra && w && <div className="search-node-extra" title={extra.text}>{w.prefix && "…"}<PaintedText text={extra.text}
      hits={hits.filter(h => h.graphLine === extra.graphLine)} current={extra} syntax {...w}/>{w.suffix && "…"}</div>}
    <div className="node-meta"><span>{data.category && <>{paint("category", data.category)} · </>}{details.join(" · ")}</span>
      {refs > 0 && <button type="button" className="node-refs nodrag nopan" title={`Find references to ${data.id}`}
        aria-label={`${refs} ${refs === 1 ? "reference" : "references"} · Find references to ${data.id}`}
        onClick={e => { e.stopPropagation(); search.findReferences(data.id); }}><SearchIcon name="refs"/>{refs}</button>}</div>
    {search.graphOnly.has(data.id) && <div className="node-not-parsed">Not parsed</div>}
    <Handle type="source" position={vertical ? Position.Bottom : Position.Right} id="out"/>
  </div>;
}
