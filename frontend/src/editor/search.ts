import { analyzeLine, classify, type MatchKind } from "./highlight";

export interface SearchMatch {
  node: string;
  line: number | null;
  text: string;
  start: number;
  end: number;
  inGraph: boolean;
  kind: MatchKind;
  speaker: string;
  graphLine: number;
  dialogueIndex?: number;
  graphVersion?: SearchMatch;
}

export interface SearchSelection {
  current: SearchMatch | null;
  hits: SearchMatch[];
}

function occurrences(markdown: string, term: RegExp, graphOnly = false) {
  const hits: (SearchMatch & { fieldKey: string | null })[] = [];
  let dialogueIndex = 0;
  let node = "";
  for (const [index, text] of markdown.split("\n").entries()) {
    const info = analyzeLine(text);
    if (info.nodeId) { node = info.nodeId; dialogueIndex = 0; }
    const metadata = /^@([a-z_][a-z_0-9]*)\s*:/i.exec(text.trim());
    let field = metadata?.[1];
    const speech = info.speaker ? dialogueIndex++ : undefined;
    if (speech !== undefined) field = `dialogue:${speech}`;
    let ordinal = 0;
    for (const match of text.matchAll(term)) {
      const start = match.index!;
      const end = start + match[0].length;
      hits.push({
        node: info.declaredNode ?? node, text, start, end, speaker: info.speaker,
        kind: classify(info.regions, start, end), line: graphOnly ? null : index + 1,
        graphLine: index + 1, inGraph: true, dialogueIndex: speech,
        fieldKey: field ? JSON.stringify([node, field, ordinal++]) : null,
      });
    }
  }
  return hits;
}

export function searchDialogue(source: string, pending: string | null, query: string, matchCase = false): SearchMatch[] {
  if (!query.trim()) return [];
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const term = new RegExp(literal, matchCase ? "gu" : "giu");
  const sourceHits = occurrences(source, term);
  if (pending === null) return sourceHits;

  // Pair individual occurrences. Unchanged lines can move when graph edits rewrite a node.
  const graphHits = occurrences(pending, term, true).filter(hit => hit.node);
  const byLine = new Map<string, SearchMatch[]>();
  const byField = new Map<string, SearchMatch>();
  const identity = (hit: SearchMatch) => JSON.stringify([hit.node, hit.text, hit.start]);
  for (const hit of sourceHits) {
    hit.inGraph = false;
    if (hit.fieldKey) byField.set(hit.fieldKey, hit);
    const key = identity(hit);
    const bucket = byLine.get(key);
    if (bucket) bucket.push(hit);
    else byLine.set(key, [hit]);
  }
  const changed = [];
  for (const hit of graphHits) {
    const sameField = hit.fieldKey ? byField.get(hit.fieldKey) : undefined;
    const bucket = byLine.get(identity(hit));
    while (bucket?.length && bucket[bucket.length - 1].inGraph) bucket.pop();
    const existing = sameField && !sameField.inGraph && sameField.text === hit.text && sameField.start === hit.start
      ? sameField : bucket?.pop();
    if (existing) {
      existing.inGraph = true;
      if (existing.graphLine !== hit.graphLine || existing.dialogueIndex !== hit.dialogueIndex) existing.graphVersion = hit;
    } else changed.push(hit);
  }
  // A changed dialogue or metadata field can still contain an occurrence already shown in the source.
  for (const hit of changed) {
    const existing = hit.fieldKey ? byField.get(hit.fieldKey) : undefined;
    if (existing && !existing.inGraph) {
      existing.inGraph = true;
      existing.graphVersion = hit;
    } else sourceHits.push(hit);
  }
  return sourceHits;
}

export function matchLocation(hit: SearchMatch) {
  return hit.line === null ? "Graph only" : `Ln ${hit.line}, Col ${[...hit.text.slice(0, hit.start)].length + 1}`;
}

export const kindOrder: MatchKind[] = ["Dialogue", "Choices", "Variables", "Nodes"];

export function groupMatches(hits: SearchMatch[]) {
  return kindOrder.flatMap(kind => {
    const matches = hits.filter(hit => hit.kind === kind);
    if (!matches.length) return [];
    const rows = new Map<string, SearchMatch[]>();
    for (const hit of matches) {
      const key = hit.line === null ? "g" + hit.graphLine : String(hit.line);
      const row = rows.get(key);
      if (row) row.push(hit);
      else rows.set(key, [hit]);
    }
    return [{ kind, matches, rows: [...rows.values()] }];
  });
}

export function snippetWindow(hit: SearchMatch, room?: number) {
  const { text, kind, start, end } = hit;
  let left = 0, right = text.length;
  const quoted = kind === "Choices" ? analyzeLine(text).choice : null;
  if (quoted) { left = quoted.start; right = quoted.end; }
  if (kind === "Dialogue" && hit.speaker && start > text.indexOf(":"))
    left = text.indexOf(":") + 1;
  while (left < start && /\s/.test(text[left])) left++;
  const width = Math.max(end - start, room ?? (kind === "Variables" || kind === "Nodes" ? 29 : 38));
  const from = Math.max(left, Math.min(start - Math.floor((width - end + start) / 2), right - width));
  const to = Math.min(right, from + width);
  return { from, to, prefix: from > left, suffix: to < right };
}

export function referenceCounts(source: string) {
  const counts = new Map<string, number>();
  for (const line of source.split("\n")) {
    const { reference } = analyzeLine(line);
    if (reference) counts.set(reference, (counts.get(reference) ?? 0) + 1);
  }
  return counts;
}
