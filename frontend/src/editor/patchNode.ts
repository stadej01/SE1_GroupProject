import { lineIdSuffix } from "./graphEdits";
import type { GraphNode } from "../graph/contract";

// Remove every older declaration of a changed key. The parser applies both
// @fields and metadata comments in source order, so leaving one can undo an edit.
function withoutChangedMetadata(line: string, changed: ReadonlyMap<string, string>): string | null {
  if (!changed.size) return line;
  const field = /^\s*@([a-z_][a-z_0-9]*)\s*:/.exec(line);
  if (field && changed.has(field[1])) return null;
  const comment = /^(\s*)<!--(.*?)-->(\s*)$/.exec(line);
  if (!comment) return line;
  const parts = comment[2].split(",");
  const kept: string[] = [];
  for (const part of parts) {
    const pair = /^\s*([a-z_]+)\s*:\s*[\w-]+\s*$/.exec(part);
    if (!pair) return line; // All pairs must be metadata; otherwise this is an ordinary comment.
    if (!changed.has(pair[1])) kept.push(part.trim());
  }
  if (kept.length === parts.length) return line;
  return kept.length ? `${comment[1]}<!-- ${kept.join(", ")} -->${comment[3]}` : null;
}

/** Replace only the selected node's metadata and dialogue lines. Preserve choices,
 * jumps, comments and other syntax exactly. Uses the source snapshot line span. */
export function patchNodeSource(markdown: string, node: GraphNode, fields: Record<string, string>, dialogue: string): string {
  const lines = markdown.split("\n");
  const first = node.source_line - 1;
  const last = node.source_end_line;
  if (first < 0 || last > lines.length || !/^#\s+\w+\s*$/.test(lines[first])) throw new Error("Node source location is no longer valid. Parse again.");
  const current = lines.slice(first, last);
  const originalId = node.id;
  const nextId = fields.node_id?.trim() || originalId;
  if (!/^\w+$/.test(nextId)) throw new Error("Node ID must contain only letters, numbers, or underscores.");
  if (nextId !== originalId) throw new Error("Renaming node IDs is not supported yet because incoming links must also be updated.");
  const speaker = fields.speaker?.trim();
  if (!speaker || !/^\w[\w ]*$/.test(speaker)) throw new Error("Speaker is required (letters, numbers, spaces, underscores).");
  if (!dialogue.trim()) throw new Error("Dialogue cannot be empty.");
  const edited = dialogue.split("\n");
  if (edited.some(line => !line.trim())) throw new Error("Dialogue lines cannot be blank.");
  const metadata = node.metadata ?? {};
  const original = node.dialogue_lines ?? [];
  const originalSpeaker = original[0]?.speaker.trim();
  const conflict = original.find(line => line.speaker.trim() !== originalSpeaker);
  if (conflict) {
    throw new Error(`Node ${node.id} uses "${originalSpeaker}", but line ${conflict.source_line} uses "${conflict.speaker.trim()}". Use one speaker per node or move this dialogue to another node in Markdown.`);
  }
  if (originalSpeaker !== undefined && metadata.speaker !== undefined && metadata.speaker.trim() !== originalSpeaker) {
    throw new Error(`Make the declared speaker match "${originalSpeaker}" in Markdown before editing node ${node.id}.`);
  }
  const changed = new Map<string, string>();
  for (const [key, rawValue] of Object.entries(fields)) {
    if (key === "node_id" || (key === "speaker" && !Object.hasOwn(metadata, key))) continue;
    if (!/^[a-z_][a-z_0-9]*$/.test(key)) throw new Error(`Invalid metadata field: ${key}`);
    if (/[\n\r]/.test(rawValue)) throw new Error(`Field ${key} must be one line.`);
    const value = rawValue.trim();

    // US-19: Validate node color
    if (key === "color" && !["blue", "red", "green", "purple"].includes(value)) {
      throw new Error("Invalid color. Use blue, red, green, or purple.");
    }

    if (value !== (metadata[key] ?? "")) changed.set(key, value);
  }
  for (const key of Object.keys(metadata)) {
    if (!Object.hasOwn(fields, key)) changed.set(key, "");
  }
  const newMetadata = [...changed].filter(([, value]) => value).map(([key, value]) => `@${key}: ${value}`);
  const renamed = speaker !== originalSpeaker;
  // If the count changed, anchor the common tail to its original instructions and IDs.
  let tail = 0;
  const delta = edited.length - original.length;
  while (delta && tail < Math.min(original.length, edited.length)
         && original[original.length - 1 - tail].text === edited[edited.length - 1 - tail]) tail++;
  const oldSplit = original.length - tail;
  const newSplit = edited.length - tail;
  const slots = new Map(original.map((line, i) => [line.source_line - node.source_line, i]));
  // Extra lines go before the preserved tail or directly after the final dialogue.
  // A node with no dialogue starts with the new lines, ahead of any exits.
  const insertAt = tail ? original[oldSplit].source_line - node.source_line
    : (original.at(-1)?.source_line ?? node.source_line) - node.source_line + 1;
  const result = [current[0], ...newMetadata];
  for (let i = 1; i <= current.length; i++) {
    if (delta > 0 && i === insertAt) {
      for (const text of edited.slice(oldSplit, newSplit)) result.push(`${speaker}: ${text}`);
    }
    if (i === current.length) break;
    const line = current[i];
    const slot = slots.get(i);
    if (slot === undefined) {
      const kept = withoutChangedMetadata(line, changed);
      if (kept !== null) result.push(kept);
    } else if (slot < newSplit || slot >= oldSplit) {
      const text = edited[slot >= oldSplit ? slot + delta : slot];
      const annotation = line.match(lineIdSuffix)?.[0] ?? "";
      const author = renamed ? speaker : original[slot].speaker;
      result.push(`${author}: ${text}${annotation}`);
    }
  }
  lines.splice(first, last - first, ...result);
  return lines.join("\n");
}
