import type { DialogueGraph, GraphEdge, GraphNode } from "../graph/contract";
import { analyzeLine } from "./highlight";
import type { SearchMatch, SearchSelection } from "./search";

export interface GraphSearch {
  byNode: Map<string, SearchMatch[]>;
  byEdge: Map<string, SearchMatch[]>;
  current: SearchMatch | null;
  currentEdge: string | undefined;
  graphOnly: Set<string>;
}

function choiceLines(graph: DialogueGraph, graphMarkdown: string) {
  const lines = new Map<string, number>();
  const buckets = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    if (edge.kind !== "choice") continue;
    const key = JSON.stringify([edge.source, edge.target, edge.label, edge.condition || ""]);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(edge); else buckets.set(key, [edge]);
  }
  let owner = "";
  for (const [i, line] of graphMarkdown.split("\n").entries()) {
    const info = analyzeLine(line);
    if (info.nodeId) owner = info.nodeId;
    if (!info.choice) continue;
    const key = JSON.stringify([owner, info.reference, line.slice(info.choice.start, info.choice.end), info.condition]);
    const edge = buckets.get(key)?.shift();
    if (edge) lines.set(edge.id, i + 1);
  }
  return lines;
}

export function searchOnGraph(selection: SearchSelection, graph: DialogueGraph, graphMarkdown: string): GraphSearch {
  const byNode = new Map<string, SearchMatch[]>();
  for (const hit of selection.hits) {
    if (!hit.inGraph || !hit.node) continue;
    const shown = hit.graphVersion ?? hit;
    const items = byNode.get(shown.node);
    if (items) items.push(shown); else byNode.set(shown.node, [shown]);
  }
  const current = selection.current?.inGraph ? selection.current.graphVersion ?? selection.current : null;

  const lines = choiceLines(graph, graphMarkdown);
  const byEdge = new Map<string, SearchMatch[]>();
  for (const edge of graph.edges) {
    const line = lines.get(edge.id);
    const hits = byNode.get(edge.source)?.filter(h => h.kind === "Choices" && h.graphLine === line);
    if (hits?.length) byEdge.set(edge.id, hits);
  }
  const currentEdge = current?.kind === "Choices"
    ? [...lines].find(([, line]) => line === current.graphLine)?.[0] : undefined;

  const graphOnly = new Set(selection.hits.filter(h => h.line === null).map(h => h.node));
  return { byNode, byEdge, current, currentEdge, graphOnly };
}

export function cardField(node: GraphNode, match: SearchMatch) {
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
