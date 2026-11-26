import { createContext, useContext } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { DialogueNodeData } from "../graph/toFlow";
import type { GraphNode } from "../graph/contract";
import { type SearchMatch, snippetWindow } from "../editor/search";
import { PaintedText, SearchIcon } from "../editor/SearchSidebar";

export const EditingNodeContext = createContext<string | null>(null);
export const SearchMatchContext = createContext<{
  byNode: Map<string, SearchMatch[]>; current: SearchMatch | null; references: Map<string, number>;
  graphOnly: Set<string>; findReferences(id: string): void; hovering: string | null; sources: Set<string>;
}>({ byNode: new Map(), current: null, references: new Map(), graphOnly: new Set(), findReferences() {}, hovering: null, sources: new Set() });

const SWATCH: Record<string, string> = { blue: "#3d5a80", red: "#b23a48", green: "#4f7942", purple: "#6b4e9b" };

function inlineField(node: GraphNode, match: SearchMatch) {
  const position = (field: string, value: string, offset: number) => {
    if (offset < 0 || match.start < offset || match.end > offset + value.length) return null;
    return { field, start: match.start - offset, end: match.end - offset, match };
  };
  if (/^\s*#\s+/.test(match.text)) return position("id", node.id, match.text.indexOf(node.id));
  const i = match.dialogueIndex;
  const speech = i === undefined ? null : node.dialogue_lines?.[i];
  if (speech) {
    return position("speech-" + i, speech.text, match.text.indexOf(speech.text, match.text.indexOf(":") + 1))
      ?? position("speaker-" + i, speech.speaker, match.text.indexOf(speech.speaker));
  }
  const category = /(?:^\s*@|<!--\s*|,\s*)category\s*:\s*([^,\s>]+)/i.exec(match.text);
  if (category && category[1] === node.category)
    return position("category", category[1], category.index + category[0].lastIndexOf(category[1]));
  return null;
}

export function DialogueNode({ data, selected }: NodeProps<Node<DialogueNodeData, "dialogue">>) {
  const search = useContext(SearchMatchContext);
  const hits = search.byNode.get(data.id) ?? [];
  const current = search.current?.node === data.id ? search.current : null;
  const inline = hits.map(h => inlineField(data, h)).filter(h => h !== null);
  const paint = (field: string, text: string) => {
    const ranges = inline.filter(i => i.field === field);
    return <PaintedText text={text} hits={ranges} current={ranges.find(i => i.match === current) ?? null}/>;
  };
  const extra = current && current.kind !== "Choices" && !inline.some(i => i.match === current) ? current : null;
  const w = extra && snippetWindow(extra, 28);
  const editing = useContext(EditingNodeContext);
  const chosen = editing === null ? !search.current && selected : editing === data.id;
  const vertical = document.querySelector<HTMLSelectElement>("#graph-layout")?.value === "vertical";
  const hovered = search.hovering === data.id;
  const muted = search.hovering ? (!hovered && !search.sources.has(data.id) ? "hover-fade" : "") : search.byNode.size && !hits.length ? "search-dim" : "";
  const exits = data.exits;
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  const details = [count(data.dialogue_lines?.length ?? 0, "line")];
  if (exits?.choices) details.push(count(exits.choices, "choice"));
  if (exits?.jumps) details.push(count(exits.jumps, "jump"));
  const refs = search.references.get(data.id) ?? 0;
  return <div className={["dlg-node", current && "search-node", chosen && "selected-node", hovered && "hover-node", muted].filter(Boolean).join(" ")}
    style={{ borderLeftColor: SWATCH[data.color ?? ""] ?? "#7f8fa1" }}>
    <Handle type="target" position={vertical ? Position.Top : Position.Left} id="in"/>
    {hits.length > 0 && <span className="node-hit-count">{hits.length}</span>}
    <div className="dlg-node__heading"><div className="dlg-node__id" title={data.id}>{paint("id", data.id)}</div>
      <div className="dlg-node__markers">
        {data.is_start && <span className="dlg-node__start">START</span>}
        {data.is_end && <span className="dlg-node__end">END</span>}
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
