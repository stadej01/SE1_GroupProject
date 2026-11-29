import { paintedSegments, type Span } from "./highlight";

export function PaintedText({ text, hits, current, syntax = false, from, to }: {
  text: string; hits: Span[]; current: Span | null; syntax?: boolean; from?: number; to?: number;
}) {
  return <>{paintedSegments(text, hits, current, syntax, from, to).map((p, i) => p.hit
    ? <mark key={i} className={p.current ? "current" : p.color}>{p.text}</mark>
    : <span key={i} className={p.color || undefined}>{p.text}</span>)}</>;
}
