import type { Diagnostic, DialogueGraph } from "../graph/contract";
import type { PlaytestData, PlaytestRun } from "./playtest";

export type ScriptSnapshot = { graph: DialogueGraph; playtest: PlaytestData };

export type PanelState =
  | { kind: "loading" }
  | { kind: "issues"; diagnostics: Diagnostic[] }
  | { kind: "no-start" }
  | { kind: "pick-start"; snapshot: ScriptSnapshot }
  | { kind: "running"; run: PlaytestRun; stale: boolean; errorLine?: string };
