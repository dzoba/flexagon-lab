// Magic flexagons: each face can show a different picture every time it comes round.
//
// Between two appearances of the same face, each of its leaves turns so that a different corner
// sits at the centre. So a leaf side's three corner regions ("kites": a corner, the midpoints of
// its two edges and the centroid) can carry three different pictures: the kite at the centre in
// the face's first arrangement is painted from picture 1, the kite at the centre in its second
// arrangement from picture 2, and so on. Kites that are never central keep the plain face colour.
//
// magicSlots(design) follows a physical flex sequence and lists, for each face, the arrangements
// it appears in (in the order they come up), with every visible leaf side's corner positions in
// the frame the viewer sees. A painter maps net pixels into those frames.
import { foldDesign } from './fold.js';
import { exploreStates } from './explore.js';
import { allPinches } from './pinch.js';
import { flatPositions, frontUp, turnOver, stateKey } from './flatstate.js';

/** What the viewer sees on top of state S: per sector, the leaf side and its 2D corners. */
function view(S) {
  const pos = flatPositions(S);
  return S.sectors.map((s) => {
    const p = s[s.length - 1];
    return { side: `${p.leaf}${frontUp(S, p) ? 'F' : 'B'}`, leaf: p.leaf, centre: p.vC, corners: pos[p.leaf] };
  });
}
// two views are the same arrangement if they show the same sides with the same centre corners,
// whatever the ring's rotation and whichever side of the flexagon it is seen from
const arrKey = (v) => v.map((x) => `${x.side}@${x.centre}`).sort().join(' ');

/**
 * Returns { faces: [{ colour, arrangements: [{ when, view }] }], route: [moves], states }.
 * The route pinches from the front, turning over only when the front will not pinch, and prefers
 * states it has not seen yet, until every state has been visited (or maxMoves).
 */
export function magicSlots(design, { maxMoves = 40 } = {}) {
  const folded = foldDesign(design);
  if (!folded.state) return { error: 'This design does not fold into a flexagon.' };
  const ex = exploreStates(folded.state, { symmetricOnly: true });
  const colourOf = (side) => ex.colours.map.get(side);
  const appearances = new Map(); // colour -> [{ key, view, when, step }]
  const route = [];
  const moves = []; // for replaying: { turn, next: stateKey of the state after the pinch }
  const timeline = []; // per step: which arrangement is on top and underneath
  const record = (S, step) => {
    const at = {};
    for (const [where, V] of [['top', view(S)], ['bottom', view(turnOver(S))]]) {
      const c = colourOf(V[0].side);
      if (!appearances.has(c)) appearances.set(c, []);
      const list = appearances.get(c);
      const k = arrKey(V);
      let idx = list.findIndex((a) => a.key === k);
      if (idx < 0) { list.push({ key: k, view: V, where, step }); idx = list.length - 1; }
      at[where] = { colour: c, pic: idx };
    }
    timeline.push({ step, ...at });
  };
  let S = folded.state;
  record(S, 0);
  const seen = new Set([stateKey(S, false)]);
  const visits = new Map([[stateKey(S, false), 1]]);
  for (let i = 1; i <= maxMoves && seen.size < ex.nodes.length; i++) {
    const pick = (T) => {
      const opts = allPinches(T).options.filter((o) => o.symmetric);
      opts.sort((a, b) => (visits.get(stateKey(a.next, false)) || 0) - (visits.get(stateKey(b.next, false)) || 0));
      return opts[0];
    };
    let o = pick(S);
    let move = 'pinch';
    const back = pick(turnOver(S));
    // turn over when the front will not pinch, or when only the back leads somewhere new
    if (!o || (back && (visits.get(stateKey(o.next, false)) || 0) > 0 && !(visits.get(stateKey(turnOver(back.next), false)) || 0))) {
      if (!back) break;
      S = turnOver(S);
      o = back;
      move = 'turn over, then pinch';
    }
    S = o.next;
    route.push(move);
    moves.push({ turn: move !== 'pinch', next: stateKey(S, false) });
    record(S, i);
    const k = stateKey(S, false);
    seen.add(k);
    visits.set(k, (visits.get(k) || 0) + 1);
  }
  const faces = [...appearances.entries()]
    .map(([colour, list]) => ({ colour, arrangements: list.map(({ view: v, where, step }) => ({ view: v, where, step })) }))
    .sort((a, b) => a.arrangements[0].step - b.arrangements[0].step || (a.arrangements[0].where === 'top' ? -1 : 1));
  const faceOf = new Map(faces.map((f, i) => [f.colour, i]));
  for (const t of timeline) for (const w of ['top', 'bottom']) t[w] = { face: faceOf.get(t[w].colour), pic: t[w].pic };
  return { faces, route, moves, timeline, states: ex.nodes.length };
}

/**
 * For each leaf side, the picture each corner region shows: paint[side] = [{ face, pic, corners }
 * or null for each corner]. pic is the index of the face's arrangement; corners are that
 * arrangement's corner positions for the leaf (the frame the picture is drawn in).
 */
export function kitePlan(slots) {
  const paint = {};
  slots.faces.forEach((face, fi) => {
    face.arrangements.forEach((arr, pi) => {
      for (const v of arr.view) {
        const e = (paint[v.side] ||= { face: fi, kites: [null, null, null] });
        if (!e.kites[v.centre]) e.kites[v.centre] = { pic: pi, corners: v.corners };
      }
    });
  });
  return paint;
}

/**
 * The trick, step by step: what is on top and underneath after each move, and which faces have
 * changed picture since they were last seen. name(face, pic) returns a label for a picture.
 */
export function trickScript(slots, name) {
  const lastSeen = new Map(); // face -> pic
  return slots.timeline.map((t, i) => {
    const note = (w) => {
      const { face, pic } = t[w];
      const before = lastSeen.get(face);
      return { face, pic, label: name(face, pic), was: before !== undefined && before !== pic ? name(face, before) : null };
    };
    const top = note('top'), bottom = note('bottom');
    lastSeen.set(top.face, top.pic); lastSeen.set(bottom.face, bottom.pic);
    return { step: i, move: i === 0 ? 'start' : slots.route[i - 1], top, bottom };
  });
}
