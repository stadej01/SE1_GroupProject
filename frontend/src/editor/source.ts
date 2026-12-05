import type { Diagnostic } from "../graph/contract";

/** Convert inclusive, one-based source lines into textarea UTF-16 offsets. */
export function sourceRange(source: string, startLine: number, endLine = startLine) {
  const lines = source.split("\n");
  const first = Math.max(0, Math.min(lines.length - 1, startLine - 1));
  const last = Math.max(first, Math.min(lines.length - 1, endLine - 1));
  let start = 0;
  for (let i = 0; i < first; i++) start += lines[i].length + 1;
  const end = start + lines.slice(first, last + 1).join("\n").length;
  return { start, end };
}

/** A line can have several problems. Its marker always shows the most severe one. */
export function diagnosticLines(issues: readonly Diagnostic[]): ReadonlyMap<number, Diagnostic["severity"]> {
  const lines = new Map<number, Diagnostic["severity"]>();
  for (const { line, severity } of issues) {
    if (line && lines.get(line) !== "error") lines.set(line, severity);
  }
  return lines;
}
