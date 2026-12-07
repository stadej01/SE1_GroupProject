import type { ReactNode } from "react";

/**
 * The `[if …]` prefix of a connector label: bold, on a line of its own, with a
 * rule under it separating it from the choice text or "jump".
 */
export function ConditionText({ condition }: { condition: string }) {
  return <strong className="dlg-edge-condition">[if {condition}]</strong>;
}

/**
 * Show a connector label with its condition in bold. Labels stay plain strings in
 * the graph data (label layout measures them), so the prefix is split off here.
 */
export function EdgeLabelText({ label, condition }: { label: ReactNode; condition?: string | null }) {
  const prefix = condition ? `[if ${condition}]` : "";
  if (!prefix || typeof label !== "string" || !label.startsWith(prefix)) return <>{label}</>;
  return <><ConditionText condition={condition!} />{label.slice(prefix.length).trimStart()}</>;
}
