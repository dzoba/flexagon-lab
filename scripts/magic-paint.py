#!/usr/bin/env python3
"""Paint a "magic" flexagon net: every face shows one picture the first time it comes round and a
different picture the second time.

Why it works: between a face's two arrangements, every triangle changes which corner sits at the
centre. So the corner region (kite) of each triangle that is central in arrangement A is painted
from picture A, the corner region that is central in arrangement B is painted from picture B, and
the third corner region (on the rim both times) is plain face colour.

Reads the JSON from scripts/magic-export.mjs; writes front/back net PNGs plus round-trip previews
rebuilt from the painted nets (not from the source pictures), so the previews show what the paper
will actually show.

Usage: python3 scripts/magic-paint.py magic/trihexa.json magic/
"""
import json, sys, math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

src, outdir = sys.argv[1], sys.argv[2]
D = json.load(open(src))
os.makedirs(outdir, exist_ok=True)

PALETTE = ['#e4572e', '#2b3a67', '#f2a922', '#7fb2d6', '#f28482', '#8e5572']
INK_DARK, INK_LIGHT = (37, 41, 44), (248, 249, 246)
hexrgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
FONT = '/System/Library/Fonts/Helvetica.ttc'

# ---------- the pictures, drawn in the face frame: x right, y up, ring radius 1 ----------
PIC = 900                      # canvas pixels
R_CANVAS = 1.05                # face-frame half-width covered by the canvas
DISC = 0.47                    # pictures live inside this radius (the central kites reach ~0.5)


def to_px(x, y):
    return ((x + R_CANVAS) / (2 * R_CANVAS) * PIC, (R_CANVAS - y) / (2 * R_CANVAS) * PIC)


def canvas(bg):
    return Image.new('RGB', (PIC, PIC), bg)


def circle(d, x, y, r, **kw):
    (x0, y0), (x1, y1) = to_px(x - r, y + r), to_px(x + r, y - r)
    d.ellipse([x0, y0, x1, y1], **kw)


def face_pic(bg, ink, mood):
    im = canvas(bg); d = ImageDraw.Draw(im)
    w = int(PIC * 0.022)
    circle(d, 0, 0, 0.43, outline=ink, width=w)
    circle(d, -0.15, 0.12, 0.055, fill=ink)
    circle(d, 0.15, 0.12, 0.055, fill=ink)
    if mood == 'smile':
        (x0, y0), (x1, y1) = to_px(-0.25, 0.05), to_px(0.25, -0.30)
        d.arc([x0, y0, x1, y1], 20, 160, fill=ink, width=w)
    else:
        (x0, y0), (x1, y1) = to_px(-0.22, -0.13), to_px(0.22, -0.43)
        d.arc([x0, y0, x1, y1], 200, 340, fill=ink, width=w)
    return im


def word_pic(bg, ink, text):
    im = canvas(bg); d = ImageDraw.Draw(im)
    size = int(PIC * (0.20 if len(text) <= 2 else 0.155))
    f = ImageFont.truetype(FONT, size, index=1)  # Helvetica Bold
    cx, cy = to_px(0, 0)
    d.text((cx, cy), text, font=f, fill=ink, anchor='mm')
    return im


def sky_pic(bg, ink, body):
    im = canvas(bg); d = ImageDraw.Draw(im)
    if body == 'sun':
        circle(d, 0, 0, 0.19, fill=ink)
        for k in range(12):
            a = k * math.pi / 6
            p0, p1 = to_px(0.26 * math.cos(a), 0.26 * math.sin(a)), to_px(0.40 * math.cos(a), 0.40 * math.sin(a))
            d.line([p0, p1], fill=ink, width=int(PIC * 0.02))
    else:
        circle(d, 0, 0, 0.30, fill=ink)
        circle(d, 0.13, 0.08, 0.27, fill=bg)
    return im


# face colour -> (picture A, picture B), in the order the faces come round in the show
def pictures_for(colour):
    bg = hexrgb(PALETTE[colour % len(PALETTE)])
    ink = INK_LIGHT if sum(bg) < 400 else INK_DARK
    plan = {0: (lambda: face_pic(bg, ink, 'frown'), lambda: face_pic(bg, ink, 'smile')),
            2: (lambda: word_pic(bg, ink, 'NO'), lambda: word_pic(bg, ink, 'YES')),
            1: (lambda: sky_pic(bg, ink, 'moon'), lambda: sky_pic(bg, ink, 'sun'))}
    a, b = plan[colour]
    return bg, a(), b()


def sample(img, x, y):
    px, py = to_px(x, y)
    return img.getpixel((min(PIC - 1, max(0, int(px))), min(PIC - 1, max(0, int(py)))))


def in_disc(x, y):
    return x * x + y * y <= DISC * DISC


# ---------- which picture paints which part of each leaf side ----------
paint = {}  # side -> dict(bg, A=(centre corner, corners, pic), B=(...))
for face in D['faces']:
    colour = face['colour']
    if len(face['arrangements']) < 2:
        continue
    bg, picA, picB = pictures_for(colour)
    for tag, arr, pic in (('A', face['arrangements'][0], picA), ('B', face['arrangements'][1], picB)):
        for slot in arr['view']:
            e = paint.setdefault(slot['side'], {'bg': bg})
            e[tag] = (slot['centre'], slot['corners'], pic)

net = [np.array(t, dtype=float) for t in D['net']]
TAB = len(net) - 1 if D['tab'] else -1
PPU = 420  # pixels per unit edge
allpts = np.concatenate(net)
minx, miny = allpts.min(0) - 0.15
maxx, maxy = allpts.max(0) + 0.15
W, H = int((maxx - minx) * PPU), int((maxy - miny) * PPU)


def leaf_colour(side, bary):
    """Colour of a point of a leaf side, given barycentric weights over the leaf's corners."""
    e = paint.get(side)
    if not e:
        return (236, 238, 233)
    k = int(np.argmax(bary))
    for tag in ('A', 'B'):
        if tag in e and e[tag][0] == k:
            centre, corners, pic = e[tag]
            x = sum(bary[i] * corners[i][0] for i in range(3))
            y = sum(bary[i] * corners[i][1] for i in range(3))
            return sample(pic, x, y) if in_disc(x, y) else e['bg']
    return e['bg']


def render_net(which):
    im = Image.new('RGB', (W, H), (255, 255, 255))
    px = im.load()
    for i, T in enumerate(net):
        side = f'{i}{which}'
        P = (T - [minx, miny]) * PPU
        P[:, 1] = H - P[:, 1]
        x0, y0 = np.floor(P.min(0)).astype(int); x1, y1 = np.ceil(P.max(0)).astype(int)
        M = np.array([[P[0][0] - P[2][0], P[1][0] - P[2][0]], [P[0][1] - P[2][1], P[1][1] - P[2][1]]])
        Minv = np.linalg.inv(M)
        for yy in range(max(0, y0), min(H, y1)):
            for xx in range(max(0, x0), min(W, x1)):
                l01 = Minv @ np.array([xx + 0.5 - P[2][0], yy + 0.5 - P[2][1]])
                b = np.array([l01[0], l01[1], 1 - l01[0] - l01[1]])
                if b.min() < -1e-9:
                    continue
                px[xx, yy] = (201, 205, 198) if i == TAB else leaf_colour(side, b)
    d = ImageDraw.Draw(im)
    for T in net:  # cut and crease lines
        P = (T - [minx, miny]) * PPU
        P[:, 1] = H - P[:, 1]
        d.polygon([tuple(p) for p in P], outline=(60, 60, 60))
    return im


front, back = render_net('F'), render_net('B')
front.save(os.path.join(outdir, f"{D['design']}-magic-front.png"))
back.transpose(Image.FLIP_LEFT_RIGHT).save(os.path.join(outdir, f"{D['design']}-magic-back.png"))
# unmirrored textures + bounds, for mapping onto the 3D leaves in the viewer
texdir = sys.argv[3] if len(sys.argv) > 3 else outdir
os.makedirs(texdir, exist_ok=True)
front.save(os.path.join(texdir, f"{D['design']}-tex-front.png"))
back.save(os.path.join(texdir, f"{D['design']}-tex-back.png"))
json.dump({'front': f"{D['design']}-tex-front.png", 'back': f"{D['design']}-tex-back.png",
           'bounds': [float(minx), float(miny), float(minx + W / PPU), float(miny + H / PPU)]},
          open(os.path.join(texdir, f"{D['design']}-tex.json"), 'w'))


# ---------- round trip: rebuild each arrangement from the painted nets ----------
def rebuild(arr):
    """What the viewer sees, sampled back out of the painted net images."""
    S = 560
    im = Image.new('RGB', (S, S), (45, 90, 76))
    px = im.load()
    sc = S / (2 * R_CANVAS)
    for slot in arr['view']:
        leaf, side = slot['leaf'], slot['side']
        src_img = front if side.endswith('F') else back
        C = np.array(slot['corners'], dtype=float)
        Q = np.column_stack([(C[:, 0] + R_CANVAS) * sc, (R_CANVAS - C[:, 1]) * sc])
        Tn = (net[leaf] - [minx, miny]) * PPU
        Tn[:, 1] = H - Tn[:, 1]
        M = np.array([[Q[0][0] - Q[2][0], Q[1][0] - Q[2][0]], [Q[0][1] - Q[2][1], Q[1][1] - Q[2][1]]])
        Minv = np.linalg.inv(M)
        x0, y0 = np.floor(Q.min(0)).astype(int); x1, y1 = np.ceil(Q.max(0)).astype(int)
        for yy in range(max(0, y0), min(S, y1)):
            for xx in range(max(0, x0), min(S, x1)):
                l01 = Minv @ np.array([xx + 0.5 - Q[2][0], yy + 0.5 - Q[2][1]])
                b = np.array([l01[0], l01[1], 1 - l01[0] - l01[1]])
                if b.min() < -1e-9:
                    continue
                nx, ny = b @ Tn
                px[xx, yy] = src_img.getpixel((min(W - 1, int(nx)), min(H - 1, int(ny))))
    return im


tiles = []
for face in D['faces']:
    for arr in face['arrangements'][:2]:
        t = rebuild(arr)
        ImageDraw.Draw(t).text((12, 10), arr['when'], fill=(248, 249, 246), font=ImageFont.truetype(FONT, 17))
        tiles.append(t)
cols = 2
sheet = Image.new('RGB', (cols * 560, ((len(tiles) + 1) // cols) * 560), (30, 60, 50))
for i, t in enumerate(tiles):
    sheet.paste(t, ((i % cols) * 560, (i // cols) * 560))
sheet.save(os.path.join(outdir, f"{D['design']}-magic-preview.png"))
print('wrote', W, 'x', H, 'nets and', len(tiles), 'rebuilt views')
