import { useContext } from "react";
import { BaseEdge, EdgeLabelRenderer, Position, getBezierPath, type EdgeProps } from "@xyflow/react";
import { bezierPoint, labelMaxWidth } from "../graph/labels";
import { EdgeLabelContext } from "./edgeLabels";
import { EdgeLabelText } from "./EdgeLabelText";
import { TraversalTrail } from "./TraversalTrail";

export function LabeledEdge(props: EdgeProps) {
  const {
    id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition,
    style, markerEnd, label, data, interactionWidth,
  } = props;
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const placement = useContext(EdgeLabelContext).get(id);
  const vertical = sourcePosition === Position.Bottom;
  const point = bezierPoint(sourceX, sourceY, targetX, targetY, vertical, placement?.step ?? 0.5);
  point.x += placement?.offsetX ?? 0;
  const rotated = Boolean((data as { rotateLabels?: boolean } | undefined)?.rotateLabels);

  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} interactionWidth={interactionWidth} />
      {typeof data?.traversal === "number" && <TraversalTrail key={data.traversal} path={path} />}
      {label && (
        <EdgeLabelRenderer>
          <div
            data-edge-id={id}
            className={`dlg-edge-label nodrag nopan ${data?.labelClass ?? ""}`}
            style={{
              maxWidth: labelMaxWidth(vertical, rotated),
              transform: `translate(-50%, -50%) translate(${point.x}px, ${point.y}px)${rotated ? " rotate(-90deg)" : ""}`,
            }}
          >
            <EdgeLabelText label={label} condition={(data as { condition?: string | null } | undefined)?.condition} />
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
