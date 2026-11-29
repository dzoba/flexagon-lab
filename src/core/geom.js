// Small vector helpers. 2D points are [x, y], 3D points are [x, y, z].

export const EPS = 1e-7;

export const add2 = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const scale2 = (a, s) => [a[0] * s, a[1] * s];
export const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len2 = (a) => Math.hypot(a[0], a[1]);
export const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const perp2 = (a) => [-a[1], a[0]];

/** Signed area*2 of triangle (positive when p0,p1,p2 run counter-clockwise). */
export const signedArea2 = (p0, p1, p2) => cross2(sub2(p1, p0), sub2(p2, p0));

/** Reflect point p across the line through a and b. */
export function reflect2(p, a, b) {
  const d = sub2(b, a);
  const t = dot2(sub2(p, a), d) / dot2(d, d);
  const foot = add2(a, scale2(d, t));
  return sub2(scale2(foot, 2), p);
}

/** Interior angle at vertex q of the triangle p-q-r, in radians. */
export function angleAt(p, q, r) {
  const u = sub2(p, q), v = sub2(r, q);
  return Math.acos(Math.max(-1, Math.min(1, dot2(u, v) / (len2(u) * len2(v)))));
}

/** Angle of a 2D vector in [0, 2π). */
export function azimuth(v) {
  const a = Math.atan2(v[1], v[0]);
  return a < 0 ? a + 2 * Math.PI : a;
}

export const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
export const dist3 = (a, b) => len3(sub3(a, b));
export const norm3 = (a) => {
  const l = len3(a);
  return l < 1e-15 ? [0, 0, 0] : scale3(a, 1 / l);
};
export const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Rotate point p about the axis through `origin` with unit direction `u` by `angle` (Rodrigues). */
export function rotateAbout(p, origin, u, angle) {
  const v = sub3(p, origin);
  const c = Math.cos(angle), s = Math.sin(angle);
  const kxv = cross3(u, v);
  const kdv = dot3(u, v);
  const r = [
    v[0] * c + kxv[0] * s + u[0] * kdv * (1 - c),
    v[1] * c + kxv[1] * s + u[1] * kdv * (1 - c),
    v[2] * c + kxv[2] * s + u[2] * kdv * (1 - c),
  ];
  return add3(origin, r);
}

export const triNormal3 = (a, b, c) => norm3(cross3(sub3(b, a), sub3(c, a)));
export const centroid3 = (a, b, c) => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];

export const smoothstep = (t) => t * t * (3 - 2 * t);
export const clamp01 = (t) => Math.max(0, Math.min(1, t));

/** Key for a 2D point, for grouping coincident vertices. */
export const ptKey = (p, q = 1e-5) => `${Math.round(p[0] / q)},${Math.round(p[1] / q)}`;
