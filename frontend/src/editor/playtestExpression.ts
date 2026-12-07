export type Value = string | number | boolean;
export class ExpressionError extends Error {}

export function safeInteger(value: number): number {
  if (!Number.isSafeInteger(value)) throw new ExpressionError("The integer is outside the supported range.");
  return value;
}

const operand = /\s*("(?:[^"\\]|\\.)*"|[+-]?\d+|(?:(?:global|local)\.)?[A-Za-z_][\p{L}\p{N}_]*)/uy;
const comparison = /\s*(==|!=|>=|<=|=|>|<)/y;
const arithmetic = /\s*([+-])/y;

// Operands can be literals or variable names. Integer sums/differences bind
// before a comparison. Each token must be consumed by this dialogue grammar.
export function evaluateExpression(source: string, lookup: (name: string) => Value) {
  let offset = 0;
  const references = new Map<string, Value>();

  function consume(pattern: RegExp) {
    pattern.lastIndex = offset;
    const match = pattern.exec(source);
    if (match) offset = pattern.lastIndex;
    return match?.[1];
  }

  function readOperand(): Value {
    const token = consume(operand);
    if (!token) throw new ExpressionError("Expected a variable or a literal value.");
    if (token.startsWith('"')) {
      try { return JSON.parse(token) as string; }
      catch { throw new ExpressionError("The string literal is invalid."); }
    }
    if (/^[+-]?\d/.test(token)) return safeInteger(Number(token));
    if (/^(true|false)$/i.test(token)) return token.toLowerCase() === "true";
    const value = lookup(token);
    references.set(token, value);
    return value;
  }

  function sum(): Value {
    let value = readOperand();
    for (let op = consume(arithmetic); op; op = consume(arithmetic)) {
      const right = readOperand();
      if (typeof value !== "number" || typeof right !== "number") {
        throw new ExpressionError("Addition and subtraction require two integers.");
      }
      value = safeInteger(op === "+" ? value + right : value - right);
    }
    return value;
  }

  let value = sum();
  const operator = consume(comparison);
  if (operator) {
    const right = sum();
    if (typeof value !== typeof right) throw new ExpressionError("The compared values must have the same type.");
    if (operator === "=" || operator === "==") value = value === right;
    else if (operator === "!=") value = value !== right;
    else {
      if (typeof value !== "number" || typeof right !== "number") {
        throw new ExpressionError("Ordering comparisons require two integers.");
      }
      switch (operator) {
        case ">": value = value > right; break;
        case "<": value = value < right; break;
        case ">=": value = value >= right; break;
        case "<=": value = value <= right; break;
      }
    }
  }
  if (source.slice(offset).trim()) throw new ExpressionError("Unsupported expression syntax.");
  return { value, references };
}
