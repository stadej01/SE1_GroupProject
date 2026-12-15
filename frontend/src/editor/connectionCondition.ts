// Checks a connection's `[if …]` condition before it is written to Markdown.
import { evaluateExpression, ExpressionError, type Value } from "./playtestExpression";

type VariableType = "integer" | "boolean" | "string";
interface Declaration { name: string; type: VariableType; scope: "global" | "local"; nodeId: string | null }

// Same patterns as backend/dialogue_graph/stub_parser.py.
const HEADER = /^#\s+(\w+)\s*$/;
const VARIABLE = /^\[var:\s*(global|local)\s+(boolean|integer|string)\s+([A-Za-z_]\w*)\s*=\s*[^\]]+?\s*\]$/;

/** The `[var: …]` declarations in a Markdown draft, with the node each local belongs to. */
export function declaredVariables(markdown: string): Declaration[] {
  const declarations: Declaration[] = [];
  let nodeId: string | null = null;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    const header = HEADER.exec(line);
    if (header) { nodeId = header[1]; continue; }
    const match = VARIABLE.exec(line);
    if (match) declarations.push({ scope: match[1] as "global" | "local", type: match[2] as VariableType, name: match[3], nodeId });
  }
  return declarations;
}

const SAMPLE: Record<VariableType, Value> = { integer: 0, boolean: false, string: "" };

/**
 * An error message for a condition on a connection leaving `nodeId`, or "" when
 * it is fine. An empty condition is fine: the connection is unconditional.
 */
export function validateCondition(markdown: string, nodeId: string, condition: string): string {
  const text = condition.trim();
  if (!text) return "";
  if (/^\[?if\b/i.test(text)) return "Enter only the condition, without [if …]. For example: gold >= 50";
  if (/[\]\n]/.test(text)) return "Leave out ] and line breaks; the condition goes inside [if …].";
  const declarations = declaredVariables(markdown);
  const lookup = (reference: string): Value => {
    const [prefix, suffix] = reference.split(".");
    const name = suffix ?? prefix;
    const scope = suffix ? prefix : undefined;
    const local = scope !== "global"
      ? declarations.find(v => v.name === name && v.scope === "local" && v.nodeId === nodeId) : undefined;
    const variable = local ?? (scope !== "local" ? declarations.find(v => v.name === name && v.scope === "global") : undefined);
    if (!variable) {
      throw new ExpressionError(scope === "local"
        ? `"${name}" is not a local variable of ${nodeId}.`
        : `Variable "${reference}" is not declared in ${nodeId} or globally. Declare it first, e.g. [var: global integer ${name} = 0].`);
    }
    return SAMPLE[variable.type];
  };
  try {
    const { value } = evaluateExpression(text, lookup);
    if (typeof value !== "boolean") return "The condition must be true or false, for example gold >= 50.";
    return "";
  } catch (error) {
    if (error instanceof ExpressionError) return error.message;
    throw error;
  }
}
