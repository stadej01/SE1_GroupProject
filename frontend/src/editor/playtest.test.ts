import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import type { DialogueGraph } from "../graph/contract";
import {
  choosePlaytest, continuePlaytest, restartPlaytest, startPlaytest,
  type PlaytestData,
} from "./playtest";

type Node = PlaytestData["nodes"][number];
type Variable = PlaytestData["variables"][number];
const coins: Variable = { name: "coins", type: "integer", scope: "global", initial_value: 5, source_line: 1 };

function say(text: string, source_line: number): Node["sequence"][number] {
  return { type: "dialogue", speaker: "Narrator", text, source_line };
}
function set(name: string, expr: string, source_line: number): Node["sequence"][number] {
  return { type: "mutation", op: "set", var: name, expr, source_line };
}
function jump(target: string, condition: string | null, source_line: number): Node["sequence"][number] {
  return { type: "jump", target, condition, source_line };
}
function choice(text: string, target: string, condition: string | null, source_line: number): Node["choices"][number] {
  return { text, target, condition, source_line, effects: [] };
}

// Model the graph's own edge IDs; multiple choices can share a target.
function run(nodes: Node[], variables: Variable[] = [], start = nodes[0].id, end: string[] = []) {
  const graph: DialogueGraph = {
    snapshot_id: "test", diagnostics: [], start_nodes: [start], end_nodes: end,
    nodes: nodes.map(({ id }) => ({
      id, category: null, color: null, preview: "", source_line: 1, source_end_line: 9,
    })),
    edges: nodes.flatMap(node => [
      ...node.sequence.filter(item => item.type === "jump")
        .map(item => ({ ...item, source: node.id, kind: "jump" as const, label: null, id: "edge-" + item.source_line })),
      ...node.choices.map(item => ({
        ...item, source: node.id, kind: "choice" as const, label: item.text, id: "edge-" + item.source_line,
      })),
    ]),
  };
  return startPlaytest({ nodes, variables }, graph, start);
}

test("an enabled choice applies its effect before the destination and restart restores the chosen start", () => {
  const spend = choice("Buy the map", "Exit", "coins >= 5", 6);
  spend.effects = [{ op: "subtract", var: "coins", value: 5, source_line: 7 }];
  const ready = run([
    { id: "Other", sequence: [], choices: [] },
    { id: "Shop", sequence: [say("Welcome", 4), say("What do you need?", 5)], choices: [
      choice("Buy the book", "Exit", "coins >= 10", 8), spend,
    ] },
    { id: "Exit", sequence: [say("Goodbye", 10)], choices: [] },
  ], [coins], "Shop", ["Exit"]);
  assert.equal(ready.phase, "line");
  const options = continuePlaytest(ready);
  assert.deepEqual(options.choices.map(c => [c.number, c.locked, c.now]), [[null, true, "5"], [1, false, "5"]]);
  assert.equal(choosePlaytest(options, 0), options);
  const end = choosePlaytest(options, 1);
  assert.equal(end.phase, "ended");
  assert.equal(end.sourceLine, 10);
  assert.match(end.message, /Exit is an end node/);
  assert.deepEqual(end.log.slice(-4), [
    { kind: "pick", text: "Buy the map" }, { kind: "set", name: "coins", from: 5, to: 0 },
    { kind: "enter", nodeId: "Exit" }, { kind: "say", speaker: "Narrator", text: "Goodbye" },
  ]);
  assert.deepEqual([...end.visitedEdges], ["edge-6"]);
  assert.deepEqual([...end.visitedNodes], ["Shop", "Exit"]);
  assert.equal(end.variables[0].initial_value, 5);
  assert.equal(end.variables[0].value, 0);
  assert.deepEqual(restartPlaytest(end), ready);
  assert.equal(options.variables[0].value, 5);
});

test("set and conditional jump execute in source order, including a false jump", () => {
  const initial = run([
    { id: "A", sequence: [
      say("First", 2), set("coins", "coins + 2", 3), jump("Exit", "coins < 7", 4),
      say("Second", 5), jump("Exit", "coins == 7", 6), say("Skipped", 7),
    ], choices: [] },
    { id: "Exit", sequence: [say("Done", 9)], choices: [] },
  ], [coins]);
  const second = continuePlaytest(initial);
  assert.equal(second.sourceLine, 5);
  assert.deepEqual(second.log.map(x => x.kind), ["enter", "say", "set", "skip", "say"]);
  const last = continuePlaytest(second);
  assert.equal(last.nodeId, "Exit");
  assert.match(last.message, /has no choices or jumps/);
  assert.deepEqual([...last.visitedEdges], ["edge-6"]);
});

test("a local variable shadows a global and reinitializes on every entry, including a self-loop", () => {
  const initial = run([{
    id: "A", sequence: [set("coins", "coins - 1", 4)], choices: [
      choice("Again", "A", "coins = 1", 5), choice("Exit", "B", "global.coins == 5", 6),
    ],
  }, { id: "B", sequence: [], choices: [choice("Finish", "B", "coins == 5", 8)] }],
  [coins, { ...coins, scope: "local", node_id: "A", initial_value: 2 }]);
  const again = choosePlaytest(initial, 0);
  assert.deepEqual(again.variables.map(v => v.value), [5, 1]);
  assert.deepEqual(again.log.at(-1), { kind: "set", name: "coins", from: 2, to: 1 });
  const b = choosePlaytest(again, 1);
  assert.equal(b.choices[0].locked, false);
});

test("when all choices are locked the run stops and restart remains possible", () => {
  const initial = run([{ id: "Shop", sequence: [], choices: [choice("Buy", "Shop", "coins > 5", 3)] }], [coins]);
  assert.equal(initial.stopReason, "all-locked");
  assert.equal(initial.choices[0].number, null);
  assert.equal(choosePlaytest(initial, 0), initial);
  assert.deepEqual(restartPlaytest(initial), initial);
});

test("the runner reports the source line for unsupported syntax, scope, types, and overflow", () => {
  for (const expression of ["coins()", "missing == 1", 'coins == "5"', "coins + 1", "9007199254740992 == 1"]) {
    const state = run([{ id: "Bad", sequence: [jump("Bad", expression, 6)], choices: [] }], [coins]);
    assert.equal(state.stopReason, "expression");
    assert.equal(state.sourceLine, 6);
    assert.match(state.message, /^Line 6: /);
  }
  const wrongAssignment = run([{ id: "Bad", sequence: [set("coins", "true", 4)], choices: [] }], [coins]);
  assert.match(wrongAssignment.message, /requires a value of type integer/);
  const invalidLocal = run([{ id: "B", sequence: [set("coins", "1", 5)], choices: [] }],
    [{ ...coins, scope: "local", node_id: "A" }]);
  assert.match(invalidLocal.message, /not declared/);
});

test("an automatic cycle stops at 40 jumps, but an interactive cycle can keep running", () => {
  const state = run([{ id: "A", sequence: [jump("A", null, 3)], choices: [] }]);
  assert.equal(state.stopReason, "jump-limit");
  assert.equal(state.sourceLine, 3);
  assert.equal(state.log.filter(e => e.kind === "jump").length, 40);
  let interactive = run([{ id: "A", sequence: [say("Again", 2), jump("A", null, 3)], choices: [] }]);
  for (let i = 0; i < 45; i++) interactive = continuePlaytest(interactive);
  assert.equal(interactive.phase, "line");
});

test("an unmarked ending explains why its existing jump was skipped", () => {
  const ended = run([{ id: "A", sequence: [jump("A", "false", 2)], choices: [] }]);
  assert.equal(ended.phase, "ended");
  assert.equal(ended.log.at(-1)?.kind, "skip");
  assert.match(ended.message, /no jump condition was met/i);
});

test("an out-of-range local integer stops play only on entry to its own node", () => {
  const huge = { ...coins, scope: "local" as const, node_id: "B", initial_value: "9007199254740993", source_line: 6 };
  const ready = run([
    { id: "A", sequence: [say("Ready.", 3)], choices: [choice("Enter B", "B", null, 4)] },
    { id: "B", sequence: [say("Too late.", 7)], choices: [] },
  ], [huge]);
  assert.equal(ready.phase, "choices");
  const stopped = choosePlaytest(ready, 0);
  assert.equal(stopped.nodeId, "B");
  assert.equal(stopped.stopReason, "expression");
  assert.equal(stopped.sourceLine, 6);
  assert.ok(!stopped.log.some(entry => entry.kind === "say" && entry.text === "Too late."));
  assert.deepEqual(restartPlaytest(stopped), ready);
});

test("only the last edge and the exact variable written in this interaction are highlighted", () => {
  const local = { ...coins, scope: "local" as const, node_id: "A" };
  const first = run([
    { id: "A", sequence: [set("coins", "coins - 1", 3), say("A", 4)], choices: [
      choice("Repeat", "A", null, 5), choice("Next", "B", null, 6),
    ] },
    { id: "B", sequence: [set("coins", "coins + 1", 8), jump("C", null, 9)], choices: [] },
    { id: "C", sequence: [say("First", 11), say("Final", 12)], choices: [] },
  ], [coins, local]);
  assert.equal(first.lastEdgeId, null);
  assert.deepEqual(first.variables.filter(v => v.fresh).map(v => v.scope), ["local"]);
  const repeated = choosePlaytest(choosePlaytest(first, 0), 0);
  assert.equal(repeated.lastEdgeId, "edge-5");
  const moved = choosePlaytest(repeated, 1);
  assert.equal(moved.lastEdgeId, "edge-9");
  assert.deepEqual(moved.variables.filter(v => v.fresh).map(v => v.scope), ["global"]);
  const last = continuePlaytest(moved);
  assert.equal(last.lastEdgeId, null);
  assert.deepEqual(last.variables.filter(v => v.fresh), []);
  assert.deepEqual([...last.visitedEdges], ["edge-5", "edge-6", "edge-9"]);
});

test("all two-node binary-choice graphs preserve the path, local entry count and restart state", () => {
  const ids = ["A", "B"];
  const visits: Variable = { ...coins, name: "visits", initial_value: 0 };
  const locals: Variable[] = ids.map(node_id => ({
    ...coins, name: "attempt", scope: "local", node_id, initial_value: 0,
  }));

  // Four independent destinations, each A or B, enumerate all 16 labelled graphs.
  for (let graphBits = 0; graphBits < 16; graphBits++) {
    const destination = (node: number, reply: number) => (graphBits >> (node * 2 + reply)) & 1;
    const nodes = ids.map((id, node) => {
      const line = 10 * (node + 1);
      return { id, sequence: [set("visits", "visits + 1", line), set("attempt", "attempt + 1", line + 1)],
        choices: [0, 1].map(reply => choice(String(reply), ids[destination(node, reply)], null, line + 2 + reply)) };
    });
    const initial = run(nodes, [visits, ...locals]);
    // Every four-click path, including self-loops and returning to a previous node.
    for (let pathBits = 0; pathBits < 16; pathBits++) {
      const path = new Set<string>();
      const seen = new Set(["A"]);
      let current = 0;
      let state = initial;
      for (let depth = 0; depth < 4; depth++) {
        const reply = (pathBits >> depth) & 1;
        const edge = "edge-" + (10 * (current + 1) + 2 + reply);
        path.add(edge);
        current = destination(current, reply);
        seen.add(ids[current]);
        state = choosePlaytest(state, reply);
        const witness = `graph=${graphBits} choices=${pathBits} step=${depth + 1}`;
        assert.equal(state.nodeId, ids[current], witness);
        assert.equal(state.variables[0].value, depth + 2, witness);
        assert.equal(state.variables.find(v => v.node_id === state.nodeId)?.value, 1, witness);
        assert.equal(state.lastEdgeId, edge, witness);
        assert.deepEqual(state.visitedEdges, path, witness);
        assert.deepEqual(state.visitedNodes, seen, witness);
      }
      assert.deepEqual(restartPlaytest(state), initial);
    }
  }
});

test("an uninterrupted chain takes exactly min(length, 40) automatic jumps", () => {
  for (let length = 0; length <= 44; length++) {
    const nodes = Array.from({ length: length + 1 }, (_, i) => ({
      id: String(i), sequence: i < length ? [jump(String(i + 1), null, 2 * i + 2)] : [], choices: [],
    }));
    const state = run(nodes);
    const hops = Math.min(length, 40);
    assert.equal(state.phase, length > 40 ? "stuck" : "ended", `length=${length}`);
    assert.equal(state.visitedEdges.size, hops);
    assert.equal(state.nodeId, String(hops));
    assert.equal(state.lastEdgeId, hops === 0 ? null : "edge-" + 2 * hops);
  }
});

test("generated payments, revisits and restarts use the active variable scope", () => {
  const scenario = fc.record({
    wallet: fc.integer({ min: 0, max: 30 }),
    allowance: fc.integer({ min: 0, max: 15 }),
    fare: fc.integer({ min: 1, max: 10 }),
    moves: fc.array(fc.constantFrom("pay", "cross", "stay", "restart"), { minLength: 1, maxLength: 50 }),
  });
  fc.assert(fc.property(scenario, ({ wallet, allowance, fare, moves }) => {
    const nodes = ["Road", "Shop"].map((id, index) => {
      const line = 10 * (index + 1);
      const other = id === "Road" ? "Shop" : "Road";
      const pay = choice("Pay", other, `coins >= ${fare}`, line);
      pay.effects.push({ op: "subtract", var: "coins", value: fare, source_line: line + 1 });
      return { id, sequence: [], choices: [pay, choice("Cross", other, null, line + 2), choice("Stay", id, null, line + 3)] };
    });
    const initial = run(nodes, [
      { ...coins, initial_value: wallet },
      { ...coins, initial_value: allowance, scope: "local", node_id: "Shop" },
    ]);
    let state = initial;
    let atShop = false;
    let globalBalance = wallet;
    let localBalance = allowance;
    for (const move of moves) {
      const canPay: boolean = (atShop ? localBalance : globalBalance) >= fare;
      assert.equal(state.choices[0].locked, !canPay);
      if (move === "restart") {
        state = restartPlaytest(state);
        atShop = false;
        globalBalance = wallet;
        localBalance = allowance;
        assert.deepEqual(state, initial);
      } else {
        const before = state;
        state = choosePlaytest(state, move === "pay" ? 0 : move === "cross" ? 1 : 2);
        if (move === "pay" && !canPay) {
          assert.equal(state, before);
          continue;
        }
        if (move === "pay") {
          if (atShop) localBalance -= fare;
          else globalBalance -= fare;
        }
        if (move !== "stay") atShop = !atShop;
        if (atShop) localBalance = allowance;
      }
      assert.equal(state.nodeId, atShop ? "Shop" : "Road");
      assert.deepEqual(state.variables.map(variable => variable.value), [globalBalance, localBalance]);
    }
  }), { seed: 20261203, numRuns: 300 });
});
