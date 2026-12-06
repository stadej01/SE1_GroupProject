import "vite/modulepreload-polyfill";
import { createRoot } from "react-dom/client";
import type { DialogueGraph as Graph, GraphNode, GraphEdge } from "./graph/contract";
import { DialogueGraph } from "./components/DialogueGraph";

// The log-in page shows part of the merchant sample in the editor's own graph.
// Nodes can be dragged; nothing is saved.

function node(id: string, color: string | null, lines: [string, string][], start = false): GraphNode {
  return {
    id, category: color ? "shop" : null, color, preview: `${lines[0][0]}: ${lines[0][1]}`,
    is_start: start, metadata: color ? { category: "shop", color } : {},
    dialogue_lines: lines.map(([speaker, text], i) => ({ speaker, text, source_line: i + 1 })),
    source_line: 1, source_end_line: 1,
  };
}
function edge(id: string, source: string, target: string, kind: "choice" | "jump", label: string | null, endsNode = true): GraphEdge {
  return { id, source, target, kind, label, condition: null, source_line: 1, ends_node: endsNode };
}

export const SAMPLE: Graph = {
  snapshot_id: "showcase",
  start_nodes: ["Node_Merchant_Greeting"],
  end_nodes: ["Node_Exit"],
  nodes: [
    node("Node_Merchant_Greeting", "blue", [["Merchant", "Ah, welcome back, traveler!"], ["Merchant", "What can I do for you today?"]], true),
    node("Node_Buy_Dagger", "green", [["Merchant", "A fine choice. Anything else?"]]),
    node("Node_Browse_Shop", "blue", [["Merchant", "Take your time."]]),
    node("Node_Merchant_Annoyed", "red", [["Merchant", "You again? Buy something or leave."]]),
    node("Node_Exit", null, [["Merchant", "Safe travels."]]),
  ],
  edges: [
    edge("e1", "Node_Merchant_Greeting", "Node_Buy_Dagger", "choice", "I'll buy the dagger"),
    edge("e2", "Node_Merchant_Greeting", "Node_Browse_Shop", "choice", "Just browsing"),
    edge("e3", "Node_Merchant_Greeting", "Node_Merchant_Annoyed", "jump", null, false),
    edge("e4", "Node_Buy_Dagger", "Node_Exit", "choice", "That's all."),
    edge("e5", "Node_Merchant_Annoyed", "Node_Exit", "jump", null),
  ],
  diagnostics: [],
};

const mount = document.getElementById("showcase-graph");
if (mount) {
  createRoot(mount).render(
    <DialogueGraph graph={SAMPLE} focusable={false} selection={{ current: null, hits: [] }} graphMarkdown="" findReferences={() => {}} onSelectNode={() => {}} onMoveNode={() => {}} />
  );
}
