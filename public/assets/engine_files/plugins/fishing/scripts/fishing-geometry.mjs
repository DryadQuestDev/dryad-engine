// Water-area geometry, shared by the fishing screen and the editor's Water Editor. Self-contained
// (the editor blob-imports it, so it may import nothing). Points are [x, y] in fractions of the
// background picture (0–1 of its width and height); `aspect` is the picture's width / height, so a
// distance in "picture heights" is hypot(dx · aspect, dy).

/** @param {number[] | null | undefined} flat x1, y1, x2, y2… @returns {[number, number][]} */
export function toPoints(flat) {
  const out = [];
  if (!Array.isArray(flat)) return out;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const x = Number(flat[i]), y = Number(flat[i + 1]);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push(/** @type {[number, number]} */ ([x, y]));
  }
  return out;
}

/** @param {[number, number][]} points @returns {number[]} rounded to 4 places */
export function toFlat(points) {
  const out = [];
  for (const [x, y] of points) out.push(round4(x), round4(y));
  return out;
}

export function round4(v) {
  return Math.round(v * 10000) / 10000;
}

/** Even-odd rule. @param {number} x @param {number} y @param {[number, number][]} poly */
export function inside(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** @param {[number, number][]} poly @returns {{ l: number, t: number, r: number, b: number, w: number, h: number }} */
export function bounds(poly) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const [x, y] of poly) {
    if (x < l) l = x;
    if (x > r) r = x;
    if (y < t) t = y;
    if (y > b) b = y;
  }
  if (!poly.length) l = t = r = b = 0;
  return { l, t, r, b, w: r - l, h: b - t };
}

/** Shoelace area in picture fractions; 0 for fewer than three points. */
export function area(poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(s / 2);
}

/** @param {{ l: number, t: number, r: number, b: number } | null} rect */
function inRect(x, y, rect) {
  return !rect || (x >= rect.l && x <= rect.r && y >= rect.t && y <= rect.b);
}

/** A point of the water inside `rect` (the part of the picture on screen) and the polygon. */
export function insideView(x, y, poly, rect) {
  return inRect(x, y, rect) && inside(x, y, poly);
}

/** Whether the straight path from a to b stays on the water (sampled; good enough for a fish). */
export function segmentInside(a, b, poly, rect, steps = 10) {
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    if (!insideView(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, poly, rect)) return false;
  }
  return true;
}

/**
 * A random point on the water and on screen, or null when none turns up. With `from`, the straight
 * path to it must stay on the water too, so a fish never swims across the bank of a bent river.
 * @param {[number, number][]} poly
 * @param {{ l: number, t: number, r: number, b: number } | null} rect
 * @param {() => number} rand
 * @param {[number, number]} [from]
 */
export function randomPoint(poly, rect, rand, from, tries = 24) {
  const bb = bounds(poly);
  const l = rect ? Math.max(bb.l, rect.l) : bb.l, r = rect ? Math.min(bb.r, rect.r) : bb.r;
  const t = rect ? Math.max(bb.t, rect.t) : bb.t, b = rect ? Math.min(bb.b, rect.b) : bb.b;
  if (r <= l || b <= t) return null;
  for (let i = 0; i < tries; i++) {
    const p = /** @type {[number, number]} */ ([l + rand() * (r - l), t + rand() * (b - t)]);
    if (!inside(p[0], p[1], poly)) continue;
    if (from && !segmentInside(from, p, poly, rect)) continue;
    return p;
  }
  return null;
}

/**
 * The water's near edge below x: the lowest point of the polygon on that vertical, kept on screen.
 * A hooked fish is reeled toward it. Falls back to the lowest vertex.
 * @param {[number, number][]} poly
 * @param {number} x
 * @param {{ l: number, t: number, r: number, b: number } | null} rect
 * @returns {[number, number]}
 */
export function nearEdge(poly, x, rect) {
  const bb = bounds(poly);
  const cx = Math.min(bb.r - bb.w * 0.04, Math.max(bb.l + bb.w * 0.04, x));
  let best = -Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((xi > cx) === (xj > cx)) continue;
    const y = yi + ((cx - xi) / (xj - xi)) * (yj - yi);
    if (rect && y > rect.b) {
      if (rect.b > best) best = rect.b;
      continue;
    }
    if (y > best) best = y;
  }
  if (best === -Infinity) {
    let low = poly[0] || [0.5, 0.5];
    for (const p of poly) if (p[1] > low[1]) low = p;
    return [low[0], low[1]];
  }
  // a hair inside, so the fish ends on the water, not on the bank line
  return [cx, best - bb.h * 0.03];
}

/**
 * How a picture of iw × ih fills a W × H box with `cover`, centred (the engine's backdrop fit).
 * @returns {{ scale: number, ox: number, oy: number, dw: number, dh: number }}
 */
export function coverFit(W, H, iw, ih) {
  const scale = Math.max(W / iw, H / ih);
  const dw = iw * scale, dh = ih * scale;
  return { scale, ox: (W - dw) / 2, oy: (H - dh) / 2, dw, dh };
}
