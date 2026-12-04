import type { DialogueGraph } from "../graph/contract";
import { evaluateExpression, ExpressionError, safeInteger, type Value } from "./playtestExpression";

export type { Value };
type VariableType = "integer" | "boolean" | "string";

interface VariableDefinition {
  name: string;
  type: VariableType;
  scope: "global" | "local";
  node_id?: string;
  initial_value: Value;
  source_line: number;
}

type SequenceItem =
  | { type: "dialogue"; speaker: string; text: string; source_line: number }
  | { type: "mutation"; op: "set"; var: string; expr: string; source_line: number }
  | { type: "jump"; target: string; condition: string | null; source_line: number };

interface Choice {
  text: string;
  target: string;
  condition: string | null;
  effects: { var: string; op: "subtract"; value: number | string; source_line: number }[];
  source_line: number;
}

interface PlaytestNode {
  id: string;
  sequence: SequenceItem[];
  choices: Choice[];
}

export interface PlaytestData {
  variables: VariableDefinition[];
  nodes: PlaytestNode[];
}

export type PlaytestLogEntry =
  | { kind: "enter"; nodeId: string }
  | { kind: "say"; speaker: string; text: string }
  | { kind: "pick"; text: string }
  | { kind: "set"; name: string; from: Value; to: Value }
  | { kind: "jump" | "skip"; note: string };

export interface PlaytestVariable extends VariableDefinition {
  value: Value;
  fresh?: boolean;
}

export interface PlaytestChoice extends Choice {
  index: number;
  number: number | null;
  edgeId: string;
  locked: boolean;
  now: string;
}

interface Script {
  data: PlaytestData;
  graph: DialogueGraph;
  nodes: Map<string, PlaytestNode>;
  edgeByLine: Map<number, string>;
}

export interface PlaytestRun {
  script: Script;
  startNodeId: string;
  nodeId: string;
  phase: "line" | "choices" | "ended" | "stuck";
  stopReason?: "all-locked" | "expression" | "jump-limit";
  sourceLine: number | null;
  log: PlaytestLogEntry[];
  variables: PlaytestVariable[];
  choices: PlaytestChoice[];
  visitedNodes: Set<string>;
  visitedEdges: Set<string>;
  lastEdgeId: string | null;
  message: string;
  nextItem: number;
}

// Each click produces a new state. Past transcript entries and the parsed
// script can be shared; the current variables and path are private to the run.
function nextState(run: PlaytestRun): PlaytestRun {
  return {
    ...run,
    log: [...run.log],
    variables: run.variables.map(variable => ({ ...variable, fresh: false })),
    lastEdgeId: null,
    visitedNodes: new Set(run.visitedNodes),
    visitedEdges: new Set(run.visitedEdges),
  };
}

function resolveVariable(run: PlaytestRun, reference: string) {
  const [prefix, suffix] = reference.split(".");
  const name = suffix ?? prefix;
  const scope = suffix ? prefix : undefined;
  const local = scope !== "global" && run.variables.find(
    v => v.name === name && v.scope === "local" && v.node_id === run.nodeId,
  );
  const variable = local || (scope !== "local" && run.variables.find(v => v.name === name && v.scope === "global"));
  if (!variable) throw new ExpressionError(`Variable "${reference}" is not declared in this node or globally.`);
  return variable;
}

function evaluate(run: PlaytestRun, expression: string) {
  return evaluateExpression(expression, name => resolveVariable(run, name).value);
}

function condition(run: PlaytestRun, expression: string | null) {
  if (expression === null) return { allowed: true, now: "" };
  const { value, references } = evaluate(run, expression);
  if (typeof value !== "boolean") throw new ExpressionError("The condition must evaluate to a boolean.");
  const now = references.size > 1
    ? [...references].map(([name, current]) => `${name} = ${current}`).join(", ")
    : String([...references.values()][0] ?? value);
  return { allowed: value, now };
}

function setVariable(run: PlaytestRun, variable: PlaytestVariable, value: Value) {
  const expected = { integer: "number", boolean: "boolean", string: "string" }[variable.type];
  if (typeof value !== expected) throw new ExpressionError(`Variable "${variable.name}" requires a value of type ${variable.type}.`);
  run.log.push({ kind: "set", name: variable.name, from: variable.value, to: value });
  variable.value = value;
  variable.fresh = true;
}

function resetVariables(run: PlaytestRun, nodeId?: string) {
  for (const variable of run.variables) {
    if (variable.node_id !== nodeId) continue;
    if (variable.type === "integer" && !Number.isSafeInteger(variable.initial_value)) {
      run.sourceLine = variable.source_line;
      stop(run, "expression", `Line ${variable.source_line}: the initial value for "${variable.name}" is outside the supported integer range.`);
      return;
    }
    variable.value = variable.initial_value;
    variable.fresh = false;
  }
}

function enter(run: PlaytestRun, nodeId: string) {
  run.nodeId = nodeId;
  run.visitedNodes.add(nodeId);
  run.nextItem = 0;
  run.choices = [];
  run.sourceLine = run.script.graph.nodes.find(node => node.id === nodeId)?.source_line ?? null;
  run.log.push({ kind: "enter", nodeId });
  resetVariables(run, nodeId);
}

function followEdge(run: PlaytestRun, edgeId: string, target: string) {
  run.lastEdgeId = edgeId;
  run.visitedEdges.add(edgeId);
  enter(run, target);
}

function stop(run: PlaytestRun, reason: NonNullable<PlaytestRun["stopReason"]>, message: string) {
  run.phase = "stuck";
  run.stopReason = reason;
  run.message = message;
}

function atLine<T>(run: PlaytestRun, line: number, operation: () => T): T | undefined {
  try {
    return operation();
  } catch (error) {
    if (!(error instanceof ExpressionError)) throw error;
    run.sourceLine = line;
    stop(run, "expression", `Line ${line}: ${error.message}`);
    return undefined;
  }
}

function settle(run: PlaytestRun, node: PlaytestNode) {
  if (!node.choices.length) {
    run.phase = "ended";
    if (run.script.graph.end_nodes.includes(node.id)) {
      run.message = `${node.id} is an end node, so the dialogue stops here.`;
    } else if (node.sequence.some(item => item.type === "jump")) {
      run.message = `No jump condition was met in ${node.id}, so the dialogue stops here.`;
    } else {
      run.message = `${node.id} has no choices or jumps, so the dialogue stops here.`;
    }
    return;
  }

  let number = 0;
  const options: PlaytestChoice[] = [];
  for (const [index, choice] of node.choices.entries()) {
    const check = atLine(run, choice.source_line, () => condition(run, choice.condition));
    if (!check) return;
    options.push({
      ...choice, index, number: check.allowed ? ++number : null,
      locked: !check.allowed, now: check.now, edgeId: run.script.edgeByLine.get(choice.source_line)!,
    });
  }
  run.choices = options;
  if (number === 0) {
    stop(run, "all-locked", `Every choice in ${node.id} is locked by a condition, and there is no jump to follow.`);
  } else {
    run.phase = "choices";
  }
}

function advance(run: PlaytestRun): PlaytestRun {
  let jumps = 0;
  while (!run.stopReason) {
    const node = run.script.nodes.get(run.nodeId)!;
    const item = node.sequence[run.nextItem++];
    if (!item) {
      settle(run, node);
      return run;
    }

    if (item.type === "dialogue") {
      run.log.push({ kind: "say", speaker: item.speaker, text: item.text });
      run.sourceLine = item.source_line;
      run.phase = "line";
      if (run.nextItem === node.sequence.length) settle(run, node);
      return run;
    }

    if (item.type === "mutation") {
      atLine(run, item.source_line, () => {
        setVariable(run, resolveVariable(run, item.var), evaluate(run, item.expr).value);
      });
      continue;
    }

    const check = atLine(run, item.source_line, () => condition(run, item.condition));
    if (!check) return run;
    if (!check.allowed) {
      run.log.push({ kind: "skip", note: `${item.condition} is false` });
      continue;
    }
    if (++jumps > 40) {
      run.sourceLine = item.source_line;
      stop(run, "jump-limit", `Line ${item.source_line}: more than 40 consecutive automatic jumps. Check the route through ${node.id}.`);
      return run;
    }
    run.log.push({
      kind: "jump", note: item.condition ? `${item.condition} is true, so jump to ${item.target}` : `to ${item.target}`,
    });
    followEdge(run, run.script.edgeByLine.get(item.source_line)!, item.target);
  }
  return run;
}

export function startPlaytest(data: PlaytestData, graph: DialogueGraph, startNodeId: string): PlaytestRun {
  const script: Script = {
    data, graph, nodes: new Map(data.nodes.map(node => [node.id, node])),
    edgeByLine: new Map(graph.edges.map(edge => [edge.source_line, edge.id])),
  };
  const run: PlaytestRun = {
    script, startNodeId, nodeId: startNodeId, phase: "line", sourceLine: null, log: [],
    variables: data.variables.map(v => ({ ...v, value: v.initial_value })), choices: [], visitedNodes: new Set(),
    visitedEdges: new Set(), lastEdgeId: null, message: "", nextItem: 0,
  };
  resetVariables(run);
  if (!run.stopReason) enter(run, startNodeId);
  return advance(run);
}

export function continuePlaytest(run: PlaytestRun): PlaytestRun {
  return run.phase === "line" ? advance(nextState(run)) : run;
}

export function choosePlaytest(run: PlaytestRun, index: number): PlaytestRun {
  const choice = run.choices[index];
  if (run.phase !== "choices" || !choice || choice.locked) return run;
  const next = nextState(run);
  next.log.push({ kind: "pick", text: choice.text });
  for (const effect of choice.effects) {
    atLine(next, effect.source_line, () => {
      const variable = resolveVariable(next, effect.var);
      if (typeof variable.value !== "number") throw new ExpressionError("Subtraction requires an integer.");
      if (typeof effect.value !== "number") throw new ExpressionError("The integer is outside the supported range.");
      setVariable(next, variable, safeInteger(variable.value - effect.value));
    });
    if (next.stopReason) return next;
  }
  followEdge(next, choice.edgeId, choice.target);
  return advance(next);
}

export function restartPlaytest(run: PlaytestRun): PlaytestRun {
  return startPlaytest(run.script.data, run.script.graph, run.startNodeId);
}
