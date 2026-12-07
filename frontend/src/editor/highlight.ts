export type MatchKind = "Dialogue" | "Choices" | "Variables" | "Nodes";
export interface Span { start: number; end: number }
interface Token extends Span { color: string }
interface Region extends Span { kind: MatchKind }

const identifier = "[\\p{L}\\p{N}_]+";
const heading = new RegExp("^\\s*#\\s+(" + identifier + ")\\s*$", "u");
const nodeDirective = new RegExp("^\\s*<!--\\s*(start|end):\\s*(" + identifier + ")\\s*-->\\s*$", "u");
const target = new RegExp("^\\s*(" + identifier + ")", "u");

export function analyzeLine(text: string) {
  const tokens: Token[] = [];
  const regions: Region[] = [];
  let nodeId = "", reference = "", speaker = "", condition = "";
  let choice: Span | undefined;
  const field = /^\s*@([a-z_][a-z_0-9]*)\s*:/i.exec(text)?.[1] ?? "";
  const token = (start: number, end: number, color: string) => tokens.push({ start, end, color });
  const region = (start: number, end: number, kind: MatchKind) => regions.push({ start, end, kind });
  const directive = nodeDirective.exec(text);
  if (directive) {
    const declaredNode = directive[2];
    if (directive[1] === "start") reference = declaredNode;
    const at = text.indexOf(declaredNode, text.indexOf(":") + 1);
    token(0, at, "comment"); token(at, at + declaredNode.length, "node"); token(at + declaredNode.length, text.length, "comment");
    region(at, at + declaredNode.length, "Nodes");
  } else {
    let afterQuote = 0;
    const h = heading.exec(text);
    const bareJump = /^\s*jump:\s*[\p{L}\p{N}_]+\s*(?:<!--.*)?$/u.test(text);
    const speech = bareJump ? null : /^(\s*)([\p{L}\p{N}_][\p{L}\p{N}_ ]*?):\s+/u.exec(text);
    if (h) {
      nodeId = h[1];
      const at = text.indexOf(nodeId, text.indexOf("#") + 1);
      token(text.indexOf("#"), at + nodeId.length, "heading");
      region(at, at + nodeId.length, "Nodes");
    } else if (speech) {
      speaker = speech[2];
      token(speech[1].length, text.indexOf(":") + 1, "speaker");
    } else {
      const instruction = /^(\s*)(\*\s*)?(\[(?:if|set)\b[^\]]*\]\s*)?/i.exec(text)!;
      const [, space, bullet = "", command = ""] = instruction;
      let at = instruction[0].length;
      if (bullet) token(space.length, space.length + 1, "variable");
      if (command) {
        condition = /^\[if\s+([^\]]+)\]/.exec(command)?.[1].trim() ?? "";
        const offset = space.length + bullet.length;
        region(offset, offset + command.trimEnd().length, "Variables");
        for (const m of command.matchAll(/\b(?:if|set|true|false)\b|[\p{L}_][\p{L}\p{N}_]*|\d+(?:\.\d+)?|[=!<>+*/-]+/gu)) {
          const value = m[0];
          const color = /^\d/.test(value) ? "number" : /^(if|set|true|false)$|^[=!<>+*/-]/.test(value) ? "keyword" : "variable";
          token(offset + m.index!, offset + m.index! + value.length, color);
        }
      }
      const quoted = bullet && /^"([^"]*)"/.exec(text.slice(at));
      if (quoted) {
        token(at, at + quoted[0].length, "choice");
        choice = { start: at + 1, end: at + quoted[0].length - 1 };
        region(choice.start, choice.end, "Choices");
        at += quoted[0].length;
        afterQuote = at;
      }
      const link = (quoted ? /^(\s*)(->)/ : /^(\s*)(<<jump:|jump:)/i).exec(text.slice(at));
      if (link) {
        const kw = at + link[1].length;
        const angled = link[2].startsWith("<<");
        at += link[0].length;
        token(quoted ? kw : angled ? kw + 2 : kw, quoted ? at : at - 1, "keyword");
        if (!quoted) region(kw, at, "Variables");
        const id = target.exec(text.slice(at));
        if (id) {
          reference = id[1];
          const end = at + id[0].length;
          token(end - reference.length, end, "node");
          region(end - reference.length, end, "Nodes");
        }
      }
    }
    for (const m of text.slice(afterQuote).matchAll(/<!--.*?(?:-->|$)/g)) {
      const at = afterQuote + m.index!;
      token(at, at + m[0].length, "comment");
    }
  }
  return { tokens, regions, nodeId, reference, speaker, choice, condition, field, declaredNode: directive?.[2] };
}

export function classify(regions: Region[], start: number, end: number): MatchKind {
  return regions.find(r => start >= r.start && end <= r.end)?.kind ?? "Dialogue";
}

export function paintedSegments(text: string, hits: Span[], current: Span | null, syntax = true, from = 0, to = text.length) {
  const tokens = syntax ? analyzeLine(text).tokens : [];
  const points = new Set([from, to]);
  for (const span of [...tokens, ...hits]) {
    if (span.start > from && span.start < to) points.add(span.start);
    if (span.end > from && span.end < to) points.add(span.end);
  }
  const sorted = [...points].sort((a, b) => a - b);
  const segments = [];
  let t = 0, h = 0;
  const ordered = [...hits].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length - 1; i++) {
    const pos = sorted[i];
    while (tokens[t]?.end <= pos) t++;
    while (ordered[h]?.end <= pos) h++;
    const color = tokens[t]?.start <= pos ? "tok-" + tokens[t].color : "";
    const hit = ordered[h]?.start <= pos ? ordered[h] : null;
    segments.push({ text: text.slice(pos, sorted[i + 1]), color, hit, current: Boolean(hit && hit === current) });
  }
  return segments;
}
