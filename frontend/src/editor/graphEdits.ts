import type { GraphNode, GraphEdge, EdgeKind } from "../graph/contract";

export const lineIdSuffix = /\s*<!--\s*#line:[\w-]+\s*-->\s*$/;

/** Locate a node by stable ID in the current pending snapshot. */
export function locateNode(source: string, id: string): Pick<GraphNode, "source_line" | "source_end_line" | "dialogue_lines"> {
  const lines = source.split("\n");
  const header = /^#\s+([\p{L}\p{N}_]+)\s*$/u;
  const start = lines.findIndex(line => header.exec(line.trim())?.[1] === id);
  if (start < 0) throw new Error(`Node ${id} not found in the current draft.`);
  let end = start + 1;
  while (end < lines.length && !header.test(lines[end].trim())) end++;
  const dialogue_lines = lines.slice(start, end).flatMap((line, i) => {
    const content = line.trim().replace(lineIdSuffix, "");
    if (/^jump:\s*[\p{L}\p{N}_]+$/u.test(content)) return [];
    const match = /^([\p{L}\p{N}_][\p{L}\p{N}_ ]*?):\s+(.+)$/u.exec(content);
    return match ? [{ speaker: match[1], text: match[2], source_line: start + i + 1 }] : [];
  });
  return { source_line: start + 1, source_end_line: end, dialogue_lines };
}

export function appendNode(source: string, id: string, speaker: string, dialogue: string): string {
  const node = `# ${id}\n${speaker}: ${dialogue}\n`;
  // An empty project's first node starts at the top of the Markdown.
  return source.trim() ? `${source.trimEnd()}\n\n${node}` : node;
}

/** Replace the document-level starting node directives. */
export function setStartNodes(source: string, ids: string[]): string {
  const lines = source.split("\n");
  const retainedLines = lines.filter(line => !/^\s*<!--\s*start:\s*\w+\s*-->\s*$/.test(line));
  const uniqueIds = [...new Set(ids)];
  for (const id of uniqueIds) {
    if (!/^\w+$/.test(id)) throw new Error("Starting node ID must contain only letters, numbers, or underscores.");
    if (!lines.some(line => line.trim() === `# ${id}`)) throw new Error(`Starting node ${id} does not exist in the current draft.`);
  }
  return [...uniqueIds.map(id => `<!-- start: ${id} -->`), ...retainedLines].join("\n");
}

/** Replace the document-level end-node directives. */
export function setEndNodes(source: string, ids: string[]): string {
  const lines = source.split("\n");
  const retainedLines = lines.filter(line => !/^\s*<!--\s*end:\s*\w+\s*-->\s*$/.test(line));
  const uniqueIds = [...new Set(ids)];
  for (const id of uniqueIds) {
    if (!/^\w+$/.test(id)) throw new Error("End node ID must contain only letters, numbers, or underscores.");
    if (!lines.some(line => line.trim() === `# ${id}`)) throw new Error(`End node ${id} does not exist in the current draft.`);
  }
  return [...uniqueIds.map(id => `<!-- end: ${id} -->`), ...retainedLines].join("\n");
}

/** Add a connection inside the source node, before the next header.
 * With `afterLine`, a jump goes right after that line instead, so the rest of the node follows it.
 * A `condition` is written as `[if condition]`; check it with validateCondition first.
 */
export function appendConnection(
  source: string, from: string, to: string, kind: EdgeKind, label: string,
  { afterLine, condition = "" }: { afterLine?: number; condition?: string } = {},
): string {
  if (!locateNode(source, to)) throw new Error("Target node does not exist.");
  const node = locateNode(source, from);
  if (kind === "choice" && (!label.trim() || label.includes('"') || label.includes("\n"))) {
    throw new Error("A choice requires a label without quotation marks or newlines.");
  }
  const test = condition.trim();
  if (/[\]\n]/.test(test)) throw new Error("A condition cannot contain ] or line breaks.");
  const guard = test ? `[if ${test}] ` : "";
  const syntax = kind === "choice" ? `* ${guard}"${label.trim()}" -> ${to}` : `${guard}<<jump: ${to}>>`;
  const lines = source.split("\n");
  if (afterLine !== undefined) {
    if (kind !== "jump") throw new Error("Only a jump can be placed after a dialogue line.");
    if (!node.dialogue_lines?.some(line => line.source_line === afterLine)) {
      throw new Error(`Line ${afterLine} is not a dialogue line of ${from}.`);
    }
    lines.splice(afterLine, 0, syntax);
    return lines.join("\n");
  }
  let insert = node.source_end_line;
  while (insert > node.source_line && !lines[insert - 1].trim()) insert--;
  lines.splice(insert, 0, syntax);
  return lines.join("\n");
}

/**
 * The backend marks a jump `ends_node` only when nothing follows it.
 */
export function hasContentAfter(source: string, id: string, line: number): boolean {
  const node = locateNode(source, id);
  const lines = source.split("\n");
  for (let i = line; i < node.source_end_line; i++) {
    const text = (lines[i] ?? "").trim().replace(lineIdSuffix, "");
    if (/^\*\s/.test(text) || /^\[set:/.test(text) || /^(?:\[if\s[^\]]*\]\s*)?(?:<<jump:|jump:)/.test(text) ||
        /^\w[\w ]*?:\s+\S/.test(text)) return true;
  }
  return false;
}

/** Remove exactly one source connection, including its optional condition.
 * Match within the originating node so identical choices elsewhere remain untouched.
 */
export function removeConnection(source: string, edge: GraphEdge): string {
  const span = locateNode(source, edge.source);
  const lines = source.split("\n");
  const candidates: number[] = [];
  for (let i = span.source_line; i < span.source_end_line; i++) {
    const line = lines[i]?.trim() ?? "";
    if (edge.kind === "choice") {
      const match = /^\*\s*(?:\[if\s+([^\]]+?)\]\s*)?"([^"]*)"\s*->\s*(\w+)\s*(?:<!--.*-->)?$/.exec(line);
      if (match && match[2] === (edge.label ?? "") && match[3] === edge.target &&
          (match[1] ?? null) === (edge.condition ?? null)) candidates.push(i);
    } else {
      const match = /^(?:\[if\s+([^\]]+?)\]\s*)?(?:<<jump:\s*(\w+)\s*>>|jump:\s*(\w+))\s*$/.exec(line);
      if (match && (match[2] ?? match[3]) === edge.target && (match[1] ?? null) === (edge.condition ?? null)) candidates.push(i);
    }
  }
  if (!candidates.length) throw new Error(`Connection ${edge.source} → ${edge.target} was not found in the pending Markdown.`);
  // Prefer original line when it still points to the same connection.
  const preferred = candidates.includes(edge.source_line - 1) ? edge.source_line - 1 : candidates[0];
  lines.splice(preferred, 1);
  return lines.join("\n");
}
