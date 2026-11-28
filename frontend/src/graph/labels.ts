/**
 * Where each connection's text sits. Every label starts at the middle of its link and
 * moves along it until it covers no node and no other label, so text from links that
 * leave one node side by side does not pile up in one spot.
 *
 * Pure functions, like toFlow.ts, so they run under `node --test` without a browser.
 */

import { loopClearance, loopPath, verticalLoopPath, type Box } from "./toFlow";

export interface Point { x: number; y: number }

// React Flow's default bezier (curvature 0.25), so a label lands on the drawn line.
const CURVATURE = 0.25;
function controlOffset(distance: number): number {
  return distance >= 0 ? 0.5 * distance : CURVATURE * 25 * Math.sqrt(-distance);
}

/** The point at `t` (0 to 1) on a link from a source handle to a target handle. */
export function bezierPoint(sx: number, sy: number, tx: number, ty: number, vertical: boolean, t: number): Point {
  const [c1x, c1y, c2x, c2y] = vertical
    ? [sx, sy + controlOffset(ty - sy), tx, ty - controlOffset(ty - sy)]
    : [sx + controlOffset(tx - sx), sy, tx - controlOffset(tx - sx), ty];
  const u = 1 - t;
  return {
    x: u ** 3 * sx + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t ** 3 * tx,
    y: u ** 3 * sy + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t ** 3 * ty,
  };
}

/** The point at `t` along a loop's long run, the segment between its third and fourth corners. */
export function alongRun(points: readonly (readonly [number, number])[], t: number): Point {
  const [[x1, y1], [x2, y2]] = [points[2], points[3]];
  return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t };
}

// Matches .dlg-edge-label: 11px text, wrapped at labelMaxWidth().
export const LABEL_MAX_WIDTH = 180;
/** Narrow enough to sit in the 120px gap between columns, or between rows when turned. */
export const NARROW_LABEL_WIDTH = 108;

/** How wide a label may grow before it wraps. Only a vertical layout's flat labels have room for more. */
export function labelMaxWidth(vertical: boolean, rotated: boolean): number {
  return vertical && !rotated ? LABEL_MAX_WIDTH : NARROW_LABEL_WIDTH;
}
const CHAR_WIDTH = 6;
const LINE_HEIGHT = 14.5;
const PAD_X = 14;
const PAD_Y = 6;
/** Gap between a loop's line and a label set beside it. */
export const BESIDE_GAP = 6;

export function labelSize(text: string, rotated = false, maxWidth = LABEL_MAX_WIDTH): { width: number; height: number } {
  const words = text.trim().split(/\s+/);
  const longestWord = words.reduce((length, word) => Math.max(length, word.length), 0);
  const width = Math.max(longestWord * CHAR_WIDTH + PAD_X, Math.min(maxWidth, text.length * CHAR_WIDTH + PAD_X));
  let lines = 1, used = 0;
  for (const word of words) {
    const wordWidth = word.length * CHAR_WIDTH;
    if (used && used + CHAR_WIDTH + wordWidth > width - PAD_X) {
      lines++;
      used = 0;
    }
    used += (used ? CHAR_WIDTH : 0) + wordWidth;
  }
  const height = lines * LINE_HEIGHT + PAD_Y;
  return rotated ? { width: height, height: width } : { width, height };
}

/**
 * Steps tried in order: the middle first, then outward toward both ends. Fine steps,
 * because a label as wide as a column gap fits it only near the gap's centre.
 */
export const LABEL_STEPS = [0.5, ...Array.from({ length: 11 }, (_, i) => (i + 1) * 0.04).flatMap(d => [0.5 - d, 0.5 + d])]
  .map(step => Math.round(step * 100) / 100);

const SOURCE_FIRST_STEPS = [...LABEL_STEPS].sort((a, b) => a - b);

export interface LabelSpot {
  id: string;
  text: string;
  rotated: boolean;
  maxWidth: number;
  /** Set right of a vertical line instead of centred on it. */
  beside: boolean;
  at: (t: number) => Point;
}

export function labelBox(spot: LabelSpot, point: Point): Box {
  const { width, height } = labelSize(spot.text, spot.rotated, spot.maxWidth);
  const x = spot.beside ? point.x + BESIDE_GAP : point.x - width / 2;
  return { x, y: point.y - height / 2, width, height };
}

function overlap(a: Box, b: Box, pad: number): number {
  const w = Math.min(a.x + a.width, b.x + b.width + pad) - Math.max(a.x, b.x - pad);
  const h = Math.min(a.y + a.height, b.y + b.height + pad) - Math.max(a.y, b.y - pad);
  return w > 0 && h > 0 ? w * h : 0;
}

// Nodes and already placed labels only compete with a label in their neighbourhood.
// Keep the same placement rules while dragging a large graph.
function collisionIndex() {
  const cells = new Map<string, Box[]>();
  const cellSize = 256;
  function* keys(box: Box, pad: number) {
    const right = Math.floor((box.x + box.width + pad) / cellSize);
    const bottom = Math.floor((box.y + box.height + pad) / cellSize);
    for (let x = Math.floor((box.x - pad) / cellSize); x <= right; x++)
      for (let y = Math.floor((box.y - pad) / cellSize); y <= bottom; y++) yield x + "," + y;
  }
  return {
    add(box: Box) {
      for (const key of keys(box, 0)) {
        const items = cells.get(key);
        if (items) items.push(box); else cells.set(key, [box]);
      }
    },
    score(box: Box, pad: number) {
      const nearby = new Set<Box>();
      for (const key of keys(box, pad)) for (const item of cells.get(key) ?? []) nearby.add(item);
      let score = 0;
      for (const item of nearby) score += overlap(box, item, pad);
      return score;
    },
  };
}

/** Choose the clearest point along each link, giving already placed labels priority. */
export function placeLabels(nodes: Box[], spots: LabelSpot[], currentChoice?: string): Map<string, number> {
  const obstacles = collisionIndex();
  for (const node of nodes) obstacles.add(node);
  const placed = collisionIndex();
  const steps = new Map<string, number>();
  for (const spot of spots) {
    let best = LABEL_STEPS[0];
    let bestBox = labelBox(spot, spot.at(best));
    let bestScore = Infinity;
    // When search centers the source card, keep its highlighted choice nearby.
    for (const step of spot.id === currentChoice ? SOURCE_FIRST_STEPS : LABEL_STEPS) {
      const box = labelBox(spot, spot.at(step));
      const score = obstacles.score(box, 4) + placed.score(box, 2);
      if (score < bestScore) {
        best = step;
        bestBox = box;
        bestScore = score;
      }
      if (score === 0) break;
    }
    steps.set(spot.id, best);
    placed.add(bestBox);
  }
  return steps;
}

export interface LabelledLink { id: string; source: string; target: string; loop: boolean; lane: number; label: string }

// Links leave a node's right side for the next one's left side, or bottom to top when vertical.
function handles(s: Box, t: Box, vertical: boolean): [number, number, number, number] {
  return vertical
    ? [s.x + s.width / 2, s.y + s.height, t.x + t.width / 2, t.y]
    : [s.x + s.width, s.y + s.height / 2, t.x, t.y + t.height / 2];
}

function loopCorners(all: Box[], link: LabelledLink, s: Box, t: Box, vertical: boolean) {
  const [sx, sy, tx, ty] = handles(s, t, vertical);
  return (vertical
    ? verticalLoopPath(all, sx, sy, tx, ty, link.lane)
    : loopPath(sx, sy, tx, ty, loopClearance(all, tx, sx, link.lane), link.lane)).points;
}

/**
 * The labels to place. Loops run through open space, so the links between nodes come
 * first and choose their spots before the loops do.
 */
export function labelSpots(boxes: Map<string, Box>, links: LabelledLink[], vertical: boolean, rotated: boolean): LabelSpot[] {
  const all = [...boxes.values()];
  const maxWidth = labelMaxWidth(vertical, rotated);
  const between: LabelSpot[] = [];
  const loops: LabelSpot[] = [];
  for (const link of links) {
    const s = boxes.get(link.source);
    const t = boxes.get(link.target);
    if (!link.label || !s || !t) continue;
    if (link.loop) {
      const points = loopCorners(all, link, s, t, vertical);
      loops.push({ id: link.id, text: link.label, rotated, maxWidth, beside: vertical && !rotated, at: step => alongRun(points, step) });
    } else {
      const [sx, sy, tx, ty] = handles(s, t, vertical);
      between.push({ id: link.id, text: link.label, rotated, maxWidth, beside: false, at: step => bezierPoint(sx, sy, tx, ty, vertical, step) });
    }
  }
  return [...between, ...loops];
}

/**
 * What fitting the view must show: every node, the loops that run outside them, and
 * every label where it was placed. React Flow's own fit looks at nodes only.
 */
export function graphBounds(
  boxes: Map<string, Box>, links: LabelledLink[], vertical: boolean, spots: LabelSpot[], steps: Map<string, number>,
): Box {
  const all = [...boxes.values()];
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (box: Box) => { xs.push(box.x, box.x + box.width); ys.push(box.y, box.y + box.height); };
  all.forEach(add);
  for (const link of links) {
    const s = boxes.get(link.source);
    const t = boxes.get(link.target);
    if (!link.loop || !s || !t) continue;
    for (const [x, y] of loopCorners(all, link, s, t, vertical)) { xs.push(x); ys.push(y); }
  }
  for (const spot of spots) add(labelBox(spot, spot.at(steps.get(spot.id) ?? 0.5)));
  if (!xs.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
