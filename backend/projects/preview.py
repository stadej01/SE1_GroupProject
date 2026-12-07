"""A small copy of a project's graph, drawn as a thumbnail on the home page."""

import math
from collections import Counter
from itertools import islice

from dialogue_graph import GraphValidationError, build_graph, parse_markdown_to_ast

MAX_NODES = 80
MAX_EDGES = 160
MAX_ID = 60
MAX_SUMMARY = 80
MAX_COLOR = 20

# Node size and spacing in graph units, as the editor lays nodes out (toFlow.ts).
NODE_W = 220
NODE_H = 72
GRID_COLUMNS = 4
GRID_X = NODE_W + 140
GRID_Y = NODE_H + 64
PADDING = 40
# Loops back to an earlier node, routed as the editor routes them (loopPath in toFlow.ts).
LOOP_MARGIN = 28
LOOP_LANE = 16
LOOP_GUTTER = (GRID_X - NODE_W) / 2 - 12
LOOP_RADIUS = 14

# The same colors the editor uses (DialogueNode.tsx and toFlow.ts).
SWATCH = {"blue": "#3d5a80", "red": "#b23a48", "green": "#4f7942", "purple": "#6b4e9b"}
NO_COLOR = "#6b7280"
EDGE_STROKE = {"choice": "#3d5a80", "jump": "#8a5a00"}


def _plural(count, word):
    # A no-break space keeps "4 choices" together, as in the editor.
    return f"{count}\u00a0{word}{'' if count == 1 else 's'}"


def node_summary(node, choices, jumps):
    """The line under a node's name, written as the editor writes it (nodeSummary in toFlow.ts)."""
    lines = node.get("dialogue_lines") or []
    speakers = list(dict.fromkeys(line["speaker"] for line in lines if line.get("speaker")))
    who = f"{', '.join(speakers[:2])} +{len(speakers) - 2}" if len(speakers) > 2 else ", ".join(speakers)
    parts = [who, _plural(len(lines), "line") if lines else "No lines"]
    if choices:
        parts.append(_plural(choices, "choice"))
    if jumps:
        parts.append("jump" if jumps == 1 and not choices else _plural(jumps, "jump"))
    if not choices and not jumps:
        parts.append("ends")
    return " · ".join(part for part in parts if part)


def back_edges(graph):
    """Edges that point back to a node on the current path, as the editor finds them (findBackEdges)."""
    outgoing = {}
    for index, edge in enumerate(graph["edges"]):
        outgoing.setdefault(edge["source"], []).append((index, edge))
    state, found = {}, set()
    for root in [*graph["start_nodes"], *(node["id"] for node in graph["nodes"])]:
        if root in state:
            continue
        state[root] = "active"
        stack = [(root, 0)]
        while stack:
            node_id, position = stack[-1]
            links = outgoing.get(node_id, [])
            if position == len(links):
                state[node_id] = "done"
                stack.pop()
                continue
            stack[-1] = (node_id, position + 1)
            index, edge = links[position]
            target_state = state.get(edge["target"])
            if target_state == "active":
                found.add(index)
            elif target_state is None:
                state[edge["target"]] = "active"
                stack.append((edge["target"], 0))
    return found


def build_preview(markdown, positions):
    """The graph as small plain data, or None when the Markdown has errors.

    ``positions`` maps node ids to (x, y). Nodes without one go in a grid
    below the placed nodes.
    """
    try:
        graph = build_graph(parse_markdown_to_ast(markdown))
    except GraphValidationError:
        return None

    starts = set(graph["start_nodes"])
    kept = graph["nodes"][:MAX_NODES]
    kept_ids = {node["id"] for node in kept}
    placed = [positions[node["id"]] for node in kept if node["id"] in positions]
    grid_left = min((x for x, _ in placed), default=0)
    grid_top = max((y for _, y in placed), default=-GRID_Y) + GRID_Y

    choices = Counter(edge["source"] for edge in graph["edges"] if edge["kind"] == "choice")
    jumps = Counter(edge["source"] for edge in graph["edges"] if edge["kind"] != "choice")
    nodes = []
    unplaced = 0
    for node in kept:
        if node["id"] in positions:
            x, y = positions[node["id"]]
        else:
            x = grid_left + (unplaced % GRID_COLUMNS) * GRID_X
            y = grid_top + (unplaced // GRID_COLUMNS) * GRID_Y
            unplaced += 1
        color = node["color"]
        nodes.append({
            "id": node["id"][:MAX_ID],
            "color": color[:MAX_COLOR] if color else None,
            "summary": node_summary(node, choices[node["id"]], jumps[node["id"]])[:MAX_SUMMARY],
            "x": round(float(x), 1),
            "y": round(float(y), 1),
            "start": node["id"] in starts,
        })

    # As in the editor: a jump is dotted when it neither ends its node nor is its only exit.
    exits = Counter(edge["source"] for edge in graph["edges"])
    loops = back_edges(graph)
    edges = [
        {
            "source": edge["source"][:MAX_ID],
            "target": edge["target"][:MAX_ID],
            "kind": edge["kind"],
            "mid": edge["kind"] == "jump" and not edge["ends_node"] and exits[edge["source"]] > 1,
            "loop": index in loops,
        }
        for index, edge in islice(
            ((i, e) for i, e in enumerate(graph["edges"]) if e["source"] in kept_ids and e["target"] in kept_ids),
            MAX_EDGES,
        )
    ]
    return {"nodes": nodes, "edges": edges, "node_count": len(graph["nodes"])}


def _number(value):
    text = f"{value:.1f}"
    if text.endswith(".0"):
        text = text[:-2]
    return "0" if text == "-0" else text


def _point(x, y):
    return f"{_number(x)},{_number(y)}"


def _coordinate(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) else None


def _curve_points(sx, sy, c1x, c2x, tx, ty, steps=16):
    """Points along the edge's curve, whose handles keep the start and end heights."""
    for step in range(steps + 1):
        t = step / steps
        u = 1 - t
        yield (
            u ** 3 * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t ** 3 * tx,
            (u ** 3 + 3 * u * u * t) * sy + (3 * u * t * t + t ** 3) * ty,
        )


def _loop_path(nodes, sx, sy, tx, ty, lane):
    """Out of the source's right side, under every node in the span, and back into the target."""
    low, high = min(sx, tx), max(sx, tx)
    bottom = max(n["y"] + NODE_H for n in nodes if n["x"] <= high and n["x"] + NODE_W >= low)
    clear = bottom + LOOP_MARGIN + lane * LOOP_LANE
    gutter = max(LOOP_RADIUS + 4, LOOP_GUTTER - lane * 12)
    right, left, r = sx + gutter, tx - gutter, LOOP_RADIUS
    d = " ".join([
        f"M {_point(sx, sy)}",
        f"L {_point(right - r, sy)} Q {_point(right, sy)} {_point(right, sy + r)}",
        f"L {_point(right, clear - r)} Q {_point(right, clear)} {_point(right - r, clear)}",
        f"L {_point(left + r, clear)} Q {_point(left, clear)} {_point(left, clear - r)}",
        f"L {_point(left, ty + r)} Q {_point(left, ty)} {_point(left + r, ty)}",
        f"L {_point(tx, ty)}",
    ])
    return d, [(right, sy), (right, clear), (left, clear), (left, ty)]


def thumbnail(preview, width=280, height=160):
    """Plain data for a template to draw the preview as an SVG, or None when empty."""
    if not isinstance(preview, dict):
        return None

    nodes, boxes = [], {}
    for node in islice(preview.get("nodes") or [], MAX_NODES):
        x, y = _coordinate(node.get("x")), _coordinate(node.get("y"))
        if x is None or y is None:
            continue
        color = node.get("color")
        box = {
            "x": round(x, 1),
            "y": round(y, 1),
            "w": NODE_W,
            "h": NODE_H,
            "color": SWATCH.get(color, NO_COLOR) if isinstance(color, str) else NO_COLOR,
            "id": str(node.get("id") or ""),
            # Previews saved before summaries existed show the name alone until the next save.
            "summary": str(node.get("summary") or ""),
            "start": node.get("start") is True,
        }
        nodes.append(box)
        boxes.setdefault(box["id"], box)
    if not nodes:
        return None

    xs = [x for box in nodes for x in (box["x"], box["x"] + NODE_W)]
    ys = [y for box in nodes for y in (box["y"], box["y"] + NODE_H)]
    edges = []
    lane = 0
    for edge in islice(preview.get("edges") or [], MAX_EDGES):
        source, target = boxes.get(edge.get("source")), boxes.get(edge.get("target"))
        if source is None or target is None:
            continue
        sx, sy = source["x"] + NODE_W, source["y"] + NODE_H / 2
        tx, ty = target["x"], target["y"] + NODE_H / 2
        jump = edge.get("kind") == "jump"
        # Older previews have no loop flag; a link that ends left of where it starts loops.
        loop = edge["loop"] is True if isinstance(edge.get("loop"), bool) else tx <= sx
        if loop:
            d, corners = _loop_path(nodes, sx, sy, tx, ty, lane)
            lane += 1
        else:
            bend = max(abs(tx - sx) / 2, 60)
            d = (f"M {_point(sx, sy)} C {_point(sx + bend, sy)} "
                 f"{_point(tx - bend, ty)} {_point(tx, ty)}")
            # A curve can bulge past both ends; fit the whole of it.
            corners = _curve_points(sx, sy, sx + bend, tx - bend, tx, ty)
        edges.append({
            "d": d,
            "stroke": EDGE_STROKE["jump" if jump else "choice"],
            "dashed": jump and edge.get("mid") is True,
        })
        for x, y in corners:
            xs.append(x)
            ys.append(y)

    left = min(xs) - PADDING
    top = min(ys) - PADDING
    box_width = max(xs) + PADDING - left
    box_height = max(ys) + PADDING - top
    # Grow one side to the thumbnail's shape, so the graph stays centred.
    shape = width / height
    if box_width / box_height < shape:
        extra = box_height * shape - box_width
        left -= extra / 2
        box_width += extra
    else:
        extra = box_width / shape - box_height
        top -= extra / 2
        box_height += extra

    return {
        "width": width,
        "height": height,
        "view_box": " ".join(_number(v) for v in (left, top, box_width, box_height)),
        "nodes": nodes,
        "edges": edges,
    }
