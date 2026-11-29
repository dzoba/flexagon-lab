// Explore every state a flexagon can reach, and derive its faces and colours.
//
// States are identified up to rotation and turning over (the same physical object held
// differently). From each state we try every pinch flex from the front and from the back.
// The result is the flex graph (for hexaflexagons this is the Tuckerman traverse graph).

import { stateKey, turnOver, visibleSides, patSizes } from './flatstate.js';
import { allPinches } from './pinch.js';

/** Breadth-first search over pinch flexes. */
export function exploreStates(start, { maxStates = 2000, symmetricOnly = false } = {}) {
  const nodes = [];
  const index = new Map();
  const edges = [];
  const add = (state) => {
    const key = stateKey(state);
    if (index.has(key)) return index.get(key);
    const id = nodes.length;
    index.set(key, id);
    nodes.push({ id, key, state, sides: visibleSides(state), pats: patSizes(state) });
    return id;
  };
  add(start);
  let truncated = false;
  for (let q = 0; q < nodes.length; q++) {
    if (nodes.length >= maxStates) { truncated = true; break; }
    const { state } = nodes[q];
    for (const side of ['front', 'back']) {
      const s = side === 'front' ? state : turnOver(state);
      for (const opt of allPinches(s).options) {
        if (symmetricOnly && !opt.symmetric) continue;
        const to = add(opt.next);
        edges.push({ from: q, to, side, parity: opt.parity, splits: opt.splits });
      }
    }
  }
  // faces: the set of leaf sides showing on one side of a state, ignoring arrangement
  const faceIndex = new Map();
  const faces = [];
  const faceOf = (sides) => {
    const k = [...sides].sort().join(' ');
    if (!faceIndex.has(k)) { faceIndex.set(k, faces.length); faces.push(sides); }
    return faceIndex.get(k);
  };
  for (const nd of nodes) {
    nd.topFace = faceOf(nd.sides.top);
    nd.bottomFace = faceOf(nd.sides.bottom);
  }
  return { nodes, edges, faces, truncated, colours: colourSides(start, faces) };
}

/**
 * Colour leaf sides by grouping sides that ever show together on one face (union-find).
 * Returns Map side -> colour index, plus the number of colours.
 */
export function colourSides(start, faces) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); }
    return x;
  };
  const union = (a, b) => parent.set(find(a), find(b));
  for (const f of faces) for (let i = 1; i < f.length; i++) union(f[0], f[i]);
  const all = [];
  for (let i = 0; i < start.leaves.length; i++) all.push(`${i}F`, `${i}B`);
  const roots = new Map();
  const map = new Map();
  for (const s of all) {
    const r = find(s);
    if (!roots.has(r)) roots.set(r, roots.size);
    map.set(s, roots.get(r));
  }
  // order colours by first appearance on the start state's top, then bottom, for stable numbering
  return { map, count: roots.size };
}

/** One-line summary of an exploration. */
export function summarize(ex) {
  return `${ex.nodes.length} states, ${ex.edges.length} flex edges, ${ex.faces.length} distinct faces, ${ex.colours.count} colour groups${ex.truncated ? ' (truncated)' : ''}`;
}
