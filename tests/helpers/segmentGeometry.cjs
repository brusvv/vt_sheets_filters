'use strict';
// Independent checker for orthogonal polylines and card rectangles. It knows
// nothing about the layout that produced them.
// edges: [{id, group, points: [[x, y], ...]}]. Edges of one group are an
// intentional bundle: they may join and share a trunk, but not cross properly.
// cards: [{id, x, y, w, h}]. Attaching to a card border is allowed.

function segments(edge) {
  return edge.points.slice(1).map((b, i) => {
    const a = edge.points[i];
    const axis = a[1] === b[1] ? 0 : a[0] === b[0] ? 1 : -1; // 0 horizontal, 1 vertical
    const along = axis === 1 ? 1 : 0;
    return {edge, index: i, a, b, axis, at: a[1 - along], lo: Math.min(a[along], b[along]), hi: Math.max(a[along], b[along])};
  }).filter(s => s.lo !== s.hi);
}

function analyze(edges, cards = []) {
  const all = edges.flatMap(segments);
  const out = {nonOrthogonal: 0, crossingPoints: new Set(), crossingPairs: new Set(), touches: 0,
    overlapsBetweenGroups: 0, bundledOverlaps: 0, duplicateSegments: 0, cardIntrusions: 0, borderRuns: 0, cardOverlaps: 0};
  const seen = new Set();
  for (const s of all) {
    if (s.axis < 0) { out.nonOrthogonal++; continue; }
    const id = [s.axis, s.at, s.lo, s.hi].join();
    if (seen.has(id)) out.duplicateSegments++;
    seen.add(id);
    for (const c of cards) {
      const [lo, hi, side0, side1] = s.axis === 0 ? [c.x, c.x + c.w, c.y, c.y + c.h] : [c.y, c.y + c.h, c.x, c.x + c.w];
      if (s.hi <= lo || s.lo >= hi) continue;
      if (s.at > side0 && s.at < side1) out.cardIntrusions++;
      else if (s.at === side0 || s.at === side1) out.borderRuns++;
    }
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (a.axis < 0 || b.axis < 0) continue;
    // Neighbouring segments of one polyline meet at their bend by definition.
    if (a.edge === b.edge && Math.abs(a.index - b.index) === 1) continue;
    const sameGroup = a.edge.group === b.edge.group;
    if (a.axis === b.axis) {
      if (a.at === b.at && Math.min(a.hi, b.hi) > Math.max(a.lo, b.lo)) {
        if (sameGroup && a.edge !== b.edge) out.bundledOverlaps++; else out.overlapsBetweenGroups++;
      }
      continue;
    }
    const [h, v] = a.axis === 0 ? [a, b] : [b, a];
    if (v.at < h.lo || v.at > h.hi || h.at < v.lo || h.at > v.hi) continue;
    const insideH = v.at > h.lo && v.at < h.hi, insideV = h.at > v.lo && h.at < v.hi;
    if (insideH && insideV) {
      out.crossingPoints.add(v.at + ',' + h.at);
      out.crossingPairs.add([a.edge.id, b.edge.id].sort().join(' x '));
    } else if (!sameGroup) out.touches++;
  }
  cards.forEach((a, i) => cards.slice(i + 1).forEach(b => {
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.cardOverlaps++;
  }));
  return {...out, crossingPoints: out.crossingPoints.size, crossingPairs: out.crossingPairs.size};
}

// Adapter for a FocusLayout result: a bundle is one side + direction + type.
const focusEdges = layout => layout.links.map(l => ({id: l.key, group: l.self ? l.key : l.side + l.dir + l.type, points: l.points}));

module.exports = {analyze, focusEdges};
