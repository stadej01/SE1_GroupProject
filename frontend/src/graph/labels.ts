import { loopClearance, loopPath, selfLoopObstacles, verticalLoopPath, type Box } from "./toFlow";

export interface Point { x: number; y: number }

const CURVATURE = 0.25;
function controlOffset(distance: number): number {
  return distance >= 0 ? 0.5 * distance : CURVATURE * 25 * Math.sqrt(-distance);
}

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

export function alongRun(points: readonly (readonly [number, number])[], t: number): Point {
  const [[x1, y1], [x2, y2]] = [points[2], points[3]];
  return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t };
}

export const LABEL_MAX_WIDTH = 180;
export const NARROW_LABEL_WIDTH = 108;

export function labelMaxWidth(vertical: boolean, rotated: boolean): number {
  return vertical && !rotated ? LABEL_MAX_WIDTH : NARROW_LABEL_WIDTH;
}
const CHAR_WIDTH = 6;
const LINE_HEIGHT = 14.5;
const PAD_X = 14;
const PAD_Y = 6;
export const BESIDE_GAP = 6;

/** Height of the rule under a label's `[if …]` line, with its padding and margin. */
const CONDITION_RULE = 5;
const CONDITION_PREFIX = /^\s*(\[if\s[^\]]*\])\s*/;

function wrapText(text: string, maxWidth: number): { width: number; lines: number } {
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
  return { width, lines };
}

export function labelSize(text: string, rotated = false, maxWidth = LABEL_MAX_WIDTH): { width: number; height: number } {
  // An `[if …]` prefix is drawn on its own line(s) above a rule, then the rest.
  const prefix = CONDITION_PREFIX.exec(text);
  const parts = prefix ? [prefix[1], text.slice(prefix[0].length)].filter(part => part.trim()) : [text];
  const wrapped = parts.map(part => wrapText(part, maxWidth));
  const width = Math.max(...wrapped.map(part => part.width));
  const lines = wrapped.reduce((total, part) => total + part.lines, 0);
  const height = lines * LINE_HEIGHT + PAD_Y + (wrapped.length > 1 ? CONDITION_RULE : 0);
  return rotated ? { width: height, height: width } : { width, height };
}

export const LABEL_STEPS = [0.5, ...Array.from({ length: 11 }, (_, i) => (i + 1) * 0.04).flatMap(d => [0.5 - d, 0.5 + d])]
  .map(step => Math.round(step * 100) / 100);

const SOURCE_FIRST_STEPS = [...LABEL_STEPS].sort((a, b) => a - b);

export interface LabelSpot {
  id: string;
  text: string;
  rotated: boolean;
  maxWidth: number;
  beside: boolean;
  sourceRight?: number;
  at: (t: number) => Point;
}

export interface LabelPlacement { step: number; offsetX: number; box: Box }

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

export function placeLabels(nodes: Box[], spots: LabelSpot[], currentChoice?: string): Map<string, LabelPlacement> {
  const obstacles = collisionIndex();
  for (const node of nodes) obstacles.add(node);
  const placed = collisionIndex();
  const collisionScore = (box: Box) => obstacles.score(box, 4) + placed.score(box, 2);
  const placements = new Map<string, LabelPlacement>();
  for (const spot of spots) {
    let best = LABEL_STEPS[0];
    let bestBox = labelBox(spot, spot.at(best));
    let bestScore = Infinity;
    for (const step of spot.id === currentChoice ? SOURCE_FIRST_STEPS : LABEL_STEPS) {
      const box = labelBox(spot, spot.at(step));
      const score = collisionScore(box);
      if (score < bestScore) {
        best = step;
        bestBox = box;
        bestScore = score;
      }
      if (score === 0) break;
    }
    // Search centers the source. Slide the match toward it only if the label
    // still covers its point on the curve and clears the other labels and nodes.
    let box = bestBox;
    if (spot.id === currentChoice && spot.sourceRight !== undefined) {
      const gap = bestBox.x - spot.sourceRight;
      if (gap > BESIDE_GAP && gap <= bestBox.width / 2) {
        const closer = { ...bestBox, x: spot.sourceRight + BESIDE_GAP };
        if (collisionScore(closer) === 0) box = closer;
      }
    }
    placements.set(spot.id, { step: best, offsetX: box.x - bestBox.x, box });
    placed.add(box);
  }
  return placements;
}

export interface LabelledLink { id: string; source: string; target: string; loop: boolean; lane: number; label: string }

function handles(s: Box, t: Box, vertical: boolean): [number, number, number, number] {
  return vertical
    ? [s.x + s.width / 2, s.y + s.height, t.x + t.width / 2, t.y]
    : [s.x + s.width, s.y + s.height / 2, t.x, t.y + t.height / 2];
}

function loopCorners(boxes: Box[], link: LabelledLink, s: Box, t: Box, vertical: boolean) {
  const [sx, sy, tx, ty] = handles(s, t, vertical);
  // A node's loop back to itself clears only that node and close neighbours, so it follows the node when dragged.
  const all = link.source === link.target ? selfLoopObstacles(boxes, s, vertical, link.lane) : boxes;
  return (vertical
    ? verticalLoopPath(all, sx, sy, tx, ty, link.lane)
    : loopPath(sx, sy, tx, ty, loopClearance(all, tx, sx, link.lane), link.lane)).points;
}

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
      const sourceRight = !vertical && !rotated && tx > sx ? sx : undefined;
      between.push({ id: link.id, text: link.label, rotated, maxWidth, beside: false, sourceRight, at: step => bezierPoint(sx, sy, tx, ty, vertical, step) });
    }
  }
  return [...between, ...loops];
}

export function graphBounds(
  boxes: Map<string, Box>, links: LabelledLink[], vertical: boolean, placements: Map<string, LabelPlacement>,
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
  for (const { box } of placements.values()) add(box);
  if (!xs.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
