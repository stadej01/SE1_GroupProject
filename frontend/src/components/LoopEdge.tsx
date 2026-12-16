import { useContext } from "react";
import { BaseEdge, EdgeLabelRenderer, useNodes, type EdgeProps, type Edge } from "@xyflow/react";
import { BESIDE_GAP, alongRun, labelMaxWidth } from "../graph/labels";
import { EdgeLabelContext } from "./edgeLabels";
import { EdgeLabelText } from "./EdgeLabelText";
import { TraversalTrail } from "./TraversalTrail";
import { NODE_H, NODE_W, loopClearance, loopPath, selfLoopObstacles, verticalLoopPath } from "../graph/toFlow";

type LoopData = { kind: "choice" | "jump"; condition: string | null; backEdge: boolean; lane: number; rotateLabels?: boolean; labelClass?: string; vertical?: boolean; traversal?: number };

/**
 * US-29 AC2. Clearance is computed from the nodes' *current* positions, so the
 * loop's bottom segment stays below nodes in its span after dragging. Side
 * gutters are not a general obstacle router; see README for that limitation.
 */
export function LoopEdge(props: EdgeProps<Edge<LoopData, "loop">>) {
  const { id, source, target, sourceX, sourceY, targetX, targetY, style, markerEnd, label, data } = props;
  const lane = data?.lane ?? 0;

  const nodes = useNodes();
  const all = nodes.map((n) => ({
    x: n.position.x,
    y: n.position.y,
    width: n.measured?.width ?? n.width ?? NODE_W,
    height: n.measured?.height ?? n.height ?? NODE_H,
  }));
  // A node's loop back to itself clears only that node and close neighbours, so it follows the node when dragged.
  const own = source === target ? all[nodes.findIndex(n => n.id === source)] : undefined;
  const boxes = own ? selfLoopObstacles(all, own, Boolean(data?.vertical), lane) : all;
  const { path, points } = data?.vertical
    ? verticalLoopPath(boxes, sourceX, sourceY, targetX, targetY, lane)
    : loopPath(sourceX, sourceY, targetX, targetY, loopClearance(boxes, targetX, sourceX, lane), lane);
  const placement = useContext(EdgeLabelContext).get(id);
  const point = alongRun(points, placement?.step ?? 0.5);
  const beside = Boolean(data?.vertical && !data?.rotateLabels);
  const transform = beside
    ? `translate(0, -50%) translate(${point.x + BESIDE_GAP}px, ${point.y}px)`
    : `translate(-50%, -50%) translate(${point.x}px, ${point.y}px)${data?.rotateLabels ? " rotate(-90deg)" : ""}`;

  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
      {data?.traversal !== undefined && <TraversalTrail key={data.traversal} path={path} />}
      {label && (
        <EdgeLabelRenderer>
          <div
            data-edge-id={id}
            className={`dlg-edge-label nodrag nopan ${data?.labelClass ?? ""}`}
            style={{ maxWidth: labelMaxWidth(Boolean(data?.vertical), Boolean(data?.rotateLabels)), transform }}
          >
            <EdgeLabelText label={label} condition={data?.condition} />
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
