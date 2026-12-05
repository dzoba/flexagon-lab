# Flexagon Lab

Models a flexagon all the way from a flat paper strip, through folding, to flexing,
with one geometric engine that works for any strip and leaf shape, not only hexaflexagons.

**Live:** https://flexagon-lab.web.app/

```
npm install
npm run dev     # viewer at http://localhost:5173 (vite)
npm test        # invariant tests
npm run nets    # printable SVG nets for every design into nets/
```

### Recording a video

`web/record.html` replays a design deterministically at 30 fps (strip, folds, glue, a lap of its
flex loop) with a title, and posts each 1080×1080 frame to a small local server:

```
node scripts/frame-server.mjs /tmp/frames        # writes frame_00000.png …, exits when done
open "http://localhost:5173/record.html?design=hexagram"
ffmpeg -framerate 30 -i /tmp/frames/frame_%05d.png -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart out.mp4
```

The magic designs (`?design=magic`, `?design=magic6`) play the trick instead, with their default
pictures: each pinch, then a turn over to show what changed underneath. They open mid-move, with
no still title shot.

## Printing

In the viewer, **Print & export** prints the net (front, mirrored back, folding steps) or
downloads front/back SVGs at any edge length. `npm run nets [edge-mm]` writes the same for every
preset into `nets/`. Print the back on the reverse of the sheet, flipping on the short edge: the pages are landscape and the back is mirrored left to right, so a long-edge flip would land it upside down.
White circles are valley folds and black circles mountain folds (as seen on the front), numbered
in folding order. White leaves on the back are sides that never show on any face.

## Architecture (`src/core`)

| file | role |
|---|---|
| `strip.js` | **Paper.** A design's net is a list of triangles; leaf *i* is hinged to *i+1* along their shared edge. |
| `fold.js` | **Folding.** Exact zero-thickness flat folds: each step reflects everything past a hinge and stacks it over/under whatever it lands on (per-region layer stacks). `tuck: k` lifts the strip's free start so the end can slide under it before gluing. Reads the result back as a ring of sectors around the common vertex. |
| `flatstate.js` | **State.** A ring of *n* sectors, each a stack of leaf placements. Turn-over, rotation, canonical keys, visible faces, and `layerViolations`: the physical check that no paper passes through paper at any crease line. |
| `pinch.js` | **Flexing.** The pinch flex as real rigid geometry: the ring folds about its centre as a single-vertex mechanism into a book of *n/2* pages, then reopens around the opposite vertex T. Each page must be split so no hinge tears; every legal split is enumerated. Works for any even *n* with equal centre angles; reports *cone* or *saddle* when reopening wouldn't lie flat. |
| `explore.js` | BFS over all reachable states (the Tuckerman traverse for hexaflexagons), faces, and automatic face colouring (union-find of leaf sides that show together). |
| `generate.js` | **Novel designs.** Strips described relative to the centre (`ccw` / `cw` / `outer` edge, fold or flat), repeated with rotational symmetry, then layering sampled until physically valid. |
| `printnet.js` | SVG nets (front + mirrored back) with face colours, cut and crease lines, and numbered mountain/valley folds, plus written folding steps. |
| `collide.js` | Independent 3D triangle-intersection audit of animated motions. |

New flexes plug in next to `allPinches` (state → candidate motions + next states).

## Designs found by the lab (`src/core/found/*.json`)

Frozen as data, so later generator changes can't alter them. Each folds with no collisions,
and every flex passes the tear, rigidity, landing and collision checks.

| preset | leaves | faces | states | notes |
|---|---|---|---|---|
| Square flexagon · 10 faces | 20 squares | 10, single-colour | 16 | every side of every square is used, exactly once |
| Square flexagon · 8 faces | 16 squares | 8, single-colour | 16 | |
| Five-point star flexagon | 30 × 36-36-108 triangles | 5 | 4 (one loop) | radii in the golden ratio: a five-pointed star with 72° points in every state (fatter than a pentagram) |
| Hexagram flexagon | 36 × 30-30-120 triangles | 5 | 4 (one loop) | a regular hexagram in every state |

"New?" in their names is literal. Quick searches found no description of these, which is not
proof that none exists.

Leaves can be any convex polygon. The pinch for squares folds the 2×2 ring in half into a
two-page book and reopens it around the squares' far corners.

## What is verified (`npm test`)

* Trihexaflexagon: pats 2-1-2-1-2-1, 3 states, 3 faces.
* Hexahexaflexagon (coil, then fold): 6 single-colour faces, 9 states forming a triangulated
  hexagon (main triangle + 3 ears), i.e. the Tuckerman traverse.
* For every reachable flex: hinges never separate and leaves never stretch (sampled along the
  whole motion), the close and reopen phases meet exactly, and the motion ends exactly on the next
  state's flat layout. Flexes are reversible.
* No leaf passes through another during any preset fold or flex.
* The generator rediscovers the trihexaflexagon from a 3-leaf period.

## Open questions

* **Uneven openings.** Some generated designs have pages that can split at two depths. Allowing
  different depths in different pages ("Allow uneven openings") multiplies the state count. This is
  off by default because it is not part of classical flexagon theory and has not been checked
  against physical paper.
* **Even openings only (the default).** Equilateral designs scanned over 150 seeds per pattern length:

  | faces (N) | designs with N single-colour faces | match 2N−3 | exceed it |
  |---|---|---|---|
  | 3 | 20 | 20 | 0 |
  | 4 | 66 | 66 | 0 |
  | 5 | 91 | 26 | 65 |
  | 6 | 107 | 4 | 103 |

  (150 seeds per pattern length, equilateral leaves, current generator.)
  2N−3 is the edge count of a triangulated N-gon, which is how the literature describes a
  hexaflexagon's Tuckerman structure (N−2 triangles); the formula itself was derived here, not
  quoted. Designs that exceed it either expose a constraint missing from the layer check or are
  not covered by the classical theory. Unresolved; don't treat them as discoveries yet.
* **Generated fold plans are only checked at the end.** For generated designs the final folded
  state passes the layer check, but the fold *sequence* (especially the randomly sampled tuck) has
  not been checked for collisions, so it may not be foldable by hand as shown. The two presets are
  checked frame by frame.
* Pinch is the only flex implemented. "No pinch possible", odd rings and cone/saddle results are
  statements about this flex, not proof the object can't flex some other way.
* The layer check covers each crease line, not the vertices where several crease lines meet.

## Sharing and link previews

The Share button copies a link to whatever is on screen (on phones it opens the share sheet).
An unchanged preset links to `d/<preset>/`, a small HTML page naming that preset's 1200 × 630 card
(`web/public/og/`) that forwards to the app; crawlers read Open Graph tags without running
JavaScript, so every shareable URL has to carry its own.

A design from the lab, or a magic flexagon with your pictures, is saved when you press Share: one
Firestore document in `shares/` with its code (for lab designs the recipe from `src/core/share.js`:
paper shape, one period of strip choices, fold steps, so the strip is rebuilt exactly), a preview
card drawn in the sharer's browser by `web/card.js`, and any photos. The link is `/x/<id>`, a random
20-character id. Firebase Hosting sends `/x/**` to the `share` Cloud Function (`functions/`), which
answers with a page whose preview tags describe that design and point at `/x/<id>.jpg`, its card,
then forwards to the app. If saving fails (and there are no photos), Share falls back to the older
links that carry everything in the address (`s/?g=<code>`, `d/magic/?m=<code>`), which still work
and preview with a generic card (`og/lab.jpg`, `og/magic.jpg`).

To redraw the cards after changing a preset:

```
npm run dev                                   # app on its usual port
node scripts/frame-server.mjs /tmp/og 5299    # receives the PNGs
open "http://localhost:<port>/og.html?all"    # renders every card
for f in /tmp/og/*.png; do sips -s format jpeg -s formatOptions 88 "$f" --out web/public/og/$(basename "$f" .png).jpg; done
npm run share-pages                           # rewrites web/public/d/* and web/public/s/
```

## Magic flexagons with your own pictures

"Make a magic flexagon" (top of the panel) opens the maker. Each face of the magic
trihexaflexagon takes two pictures, and the magic hexahexaflexagon takes fifteen across its six
faces. A picture is an emoji, a word or two, both, or a photo. The site repaints the strip in the
browser as you type, plays the trick on the model ("Show the trick"), prints the painted strip at
true size with its fold marks, and shares it by link. Emoji and words travel in the link itself
(`?m=`). A design with photos is saved when you press Share, as one Firestore document in
`shares/` holding the code and 320-pixel JPEG copies of the photos, and the link names it by a
random 20-character id (`/x/<id>`, which opens `?design=magic&p=<id>`). Photos never leave the
device until Share is pressed.

How it works: between two appearances of a face, each of its leaves turns so a different corner
sits at the centre. `src/core/magic.js` follows a flex sequence and records which corner of each
leaf side is central in each of the face's arrangements, and `web/magic-paint.js` paints each
picture onto those corner regions with an affine map from the viewer's frame to the net.

## Hosting and usage stats

The site is on Firebase (project `flexagon-lab`, Blaze plan with a $5 budget alert): `npm run deploy`
tests, builds and deploys hosting, `firestore.rules` and the `share` function. The script names `--project flexagon-lab` on purpose:
the Firebase CLI on this machine has another project saved as the default for `~/Developer`, and
that default beats `.firebaserc`. The old GitHub Pages address still builds from `main` and forwards every path (with its
query) to the same path on https://flexagon-lab.web.app, so old links and their previews keep
working.

The site records a few usage events in Firestore (`web/analytics.js`): page arrivals and clicks on
the main buttons, with the design shown. No cookies, nothing stored on the device, nothing personal,
and nothing at all when the browser sends Do Not Track or Global Privacy Control. `firestore.rules`
lets the web add events, add a photo share or open one by its id, and nothing else: nobody can
list, change or delete anything from the web. To take a photo share down, delete its document
(the id after `?p=`) under `shares` in the Firestore page of the Firebase console. Read them with `npm run stats` (or `npm run stats -- 30`
for 30 days), which uses your own gcloud login.
