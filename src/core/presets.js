// Ready-made designs: a net plus a fold plan.

import { straightTriangleStrip } from './strip.js';

/** Trihexaflexagon: 9 triangles + glue tab, folded into a hexagon in two folds, end tucked under. */
export const trihexaflexagon = () => ({
  name: 'Trihexaflexagon',
  blurb: '9 equilateral triangles from a straight strip. 3 faces.',
  net: straightTriangleStrip(10),
  steps: [
    { hinge: 2, dir: 'over', label: 'fold the strip back on itself' },
    { hinge: 5, dir: 'over', tuck: 0, label: 'fold again, tucking under the first triangle' },
    { hinge: 8, dir: 'over', label: 'fold the glue tab onto the first triangle' },
  ],
  tab: true,
});

/**
 * Hexahexaflexagon: 18 triangles + glue tab. Coil the strip (every other hinge, alternating
 * direction, so it rolls up into a doubled strip of 9) and then fold that like a trihexaflexagon.
 */
export const hexahexaflexagon = () => {
  const coil = [0, 2, 4, 6, 8, 10, 12, 14, 16].map((h, i) => ({
    hinge: h,
    dir: i % 2 ? 'under' : 'over',
    label: 'coil: roll the strip up one triangle pair',
  }));
  return {
    name: 'Hexahexaflexagon',
    blurb: '18 equilateral triangles from a straight strip, coiled first. 6 faces.',
    net: straightTriangleStrip(19),
    steps: [
      ...coil,
      { hinge: 5, dir: 'under', label: 'fold the coiled strip into a hexagon' },
      { hinge: 11, dir: 'under', tuck: 1, label: 'fold again, tucking under the first pair' },
      { hinge: 17, dir: 'under', label: 'fold the glue tab onto the first triangle' },
    ],
    tab: true,
  };
};

export const PRESETS = { trihexaflexagon, hexahexaflexagon };

// Designs found by the design lab, frozen as data so later generator changes can't alter them.
import star5Data from './found/star5.json' with { type: 'json' };
import hexagramData from './found/hexagram.json' with { type: 'json' };
import squares8Data from './found/squares8.json' with { type: 'json' };
import squares10Data from './found/squares10.json' with { type: 'json' };
import twoway12Data from './found/twoway12.json' with { type: 'json' };

const found = (data, name, blurb) => () => ({ ...structuredClone(data), name, blurb });

/**
 * Five-point star flexagon: 30 isosceles 36-36-108 triangles. Its two radius lengths are in
 * the golden ratio, so the flat ring is a five-pointed star with 72° points (fatter than a
 * pentagram, whose points are 36°); the pinch moves the centre to the other 36° corner, so it
 * stays a star in every state. 5 single-colour faces; its 4 states form a loop,
 * so it can be flexed round and round rather than back and forth.
 */
export const star5 = found(star5Data, 'Five-point star flexagon (new?)',
  '30 triangles, 36-36-108. A five-pointed star with 72° points and 5 faces, whose states form a loop, so it keeps rotating.');
export const hexagram = found(hexagramData, 'Hexagram flexagon (new?)',
  '36 triangles, 30-30-120. A regular six-pointed star with 5 faces, whose states form a loop.');
/** Square flexagons: the pinch folds the 2×2 ring in half and reopens it around the far corner. */
export const squares8 = found(squares8Data, 'Square flexagon, 8 faces (new?)',
  '16 squares in a 2×2 ring. 8 single-colour faces, 16 states.');
export const squares10 = found(squares10Data, 'Square flexagon, 10 faces (new?)',
  '20 squares in a 2×2 ring. 10 single-colour faces that use every side of every square, 16 states.');

/**
 * A paper test for the open question: 12 triangles, 6 folds, no tucks. Its first pinch can
 * open each page at two depths (bottom face becomes 2 at depth 1, or 3 at depth 3).
 */
export const twoway12 = found(twoway12Data, 'Two-way pinch test (12 triangles)',
  '12 triangles, 4 faces. The first pinch can open at two depths; fold one to find out whether paper allows both.');

/**
 * Magic trihexaflexagon: the classic 9-triangle trihexaflexagon with pictures painted by
 * scripts/magic-paint.py so every face shows a different picture the second time it comes round
 * (frown -> smile, NO -> YES, moon -> sun). The textures live in web/public/magic/.
 */
export const magic = () => ({
  ...trihexaflexagon(),
  name: 'Magic trihexaflexagon',
  blurb: 'Each face changes its picture the second time it comes round. Put your own pictures on it below.',
  magic: true,
});
/** The same trick on the hexahexaflexagon: three of its six faces show three different pictures. */
export const magic6 = () => ({
  ...hexahexaflexagon(),
  name: 'Magic hexahexaflexagon',
  blurb: 'Six faces and fifteen pictures: three of the faces change picture twice. Put your own pictures on it below.',
  magic: true,
});

Object.assign(PRESETS, { magic, magic6, squares10, squares8, star5, hexagram, twoway12 });
