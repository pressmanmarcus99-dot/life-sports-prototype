// Meshes for the four sport arenas (what you see when you walk inside): the playing surface, goals, stands and a crowd.
import { MeshBuilder, hex, type MeshData, type RGB } from '../engine/mesh';
import type { SportId } from '../sports/league';
import { FIELD, HOOP, hash3 } from '../sports/scene';

const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Concrete stands round a rectangle (hx, hy are the half sizes of the pitch); returns nothing, adds to b. */
function stands(b: MeshBuilder, hx: number, hy: number, tiers: number, seed: number, crowd: RGB[]): void {
  const gap = 4;
  for (let t = 0; t < tiers; t++) {
    const ox = hx + gap + t * 2.2;
    const oy = hy + gap + t * 2.2;
    const z = 0.8 + t * 1.1;
    const concrete = hex(t % 2 ? 0x8a8f99 : 0x767b85);
    // four sides as long boxes
    b.box(0, -oy, z / 2, ox * 2 + 4.4, 2.2, z, concrete);
    b.box(0, oy, z / 2, ox * 2 + 4.4, 2.2, z, concrete);
    b.box(-ox, 0, z / 2, 2.2, oy * 2, z, concrete);
    b.box(ox, 0, z / 2, 2.2, oy * 2, z, concrete);
    // the crowd: little coloured people standing on the tiers
    const n = Math.floor((ox + oy) * 1.4);
    for (let i = 0; i < n; i++) {
      const side = i % 4;
      const f = hash3(seed, t * 91 + i, 1);
      const c = crowd[Math.floor(hash3(seed, t * 91 + i, 2) * crowd.length)];
      const px = side < 2 ? (f * 2 - 1) * ox : (side === 2 ? -ox : ox);
      const py = side < 2 ? (side === 0 ? -oy : oy) : (f * 2 - 1) * oy;
      b.box(px + (hash3(seed, i, 3) - 0.5) * 0.4, py + (hash3(seed, i, 4) - 0.5) * 0.4, z + 0.55, 0.5, 0.4, 0.9, c);
      b.box(px, py, z + 1.2, 0.3, 0.3, 0.3, hex(0xd9a68a));
    }
  }
  // roof rim and floodlights
  const top = 0.8 + tiers * 1.1 + 5;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    b.box(sx * (hx + 12), sy * (hy + 12), top / 2, 1, 1, top, hex(0x555a63));
    b.box(sx * (hx + 12), sy * (hy + 12), top + 0.6, 4, 2.5, 1.2, hex(0xfff6d0));
  }
}

function ring(b: MeshBuilder, cx: number, cy: number, cz: number, r: number, c: RGB, th = 0.05): void {
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.box(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz, th * 2, th * 2, th * 2, c);
  }
}

const crowdColors = [0xe0902b, 0x3b82c4, 0xc4453b, 0x3ba35c, 0x8e5bc4, 0xd0b43a, 0x2fa8a8, 0xc45b9a, 0xe8e2d0, 0x333a48].map(hex);

export function buildVenue(sport: SportId, homeColor: number, awayColor: number): MeshData {
  const b = new MeshBuilder();
  const F = FIELD[sport];
  const white = hex(0xf4f4f0);
  const line = (x: number, y: number, w: number, h: number, z = 0.02) => b.box(x, y, z, w, h, 0.03, white);
  b.box(0, 0, -0.3, 600, 600, 0.6, hex(0x4a6d3f)); // surroundings
  if (sport === 'basketball') {
    b.box(0, 0, 0.0, F.hx * 2 + 4, F.hy * 2 + 4, 0.1, hex(0x2a2d36)); // apron
    b.box(0, 0, 0.06, F.hx * 2, F.hy * 2, 0.06, hex(0xc98f4f)); // floor
    const l = 0.08;
    line(0, 0, l, F.hy * 2); line(0, F.hy, F.hx * 2, l); line(0, -F.hy, F.hx * 2, l); line(F.hx, 0, l, F.hy * 2); line(-F.hx, 0, l, F.hy * 2);
    ring(b, 0, 0, 0.1, 1.8, white, 0.04);
    for (const d of [-1, 1]) {
      line(d * (F.hx - 2.9), 0, 5.8, l); // the key
      line(d * (F.hx - 5.8), 0, l, 4.9);
      line(d * (F.hx - 2.9), 2.45, 5.8, l); line(d * (F.hx - 2.9), -2.45, 5.8, l);
      b.box(d * (F.hx - 0.7), 0, 2.9, 0.12, 1.8, 1.05, hex(0xffffff)); // backboard
      b.box(d * (F.hx + 0.6), 0, 1.7, 0.35, 0.35, 3.4, hex(0x2d3038)); // pole
      b.box(d * (F.hx - 0.2), 0, 2.9, 1.6, 0.18, 0.18, hex(0x2d3038));
      ring(b, d * (F.hx - HOOP.inset), 0, HOOP.z, 0.23, hex(0xff6a2a));
      b.box(d * (F.hx - HOOP.inset), 0, HOOP.z - 0.25, 0.3, 0.3, 0.5, hex(0xe8e8e8)); // net
    }
    stands(b, F.hx, F.hy, 6, 11, crowdColors);
  } else if (sport === 'soccer') {
    for (let i = 0; i < 12; i++) b.box(-F.hx + (i + 0.5) * ((F.hx * 2) / 12), 0, 0.02, (F.hx * 2) / 12 + 0.02, F.hy * 2, 0.04, hex(i % 2 ? 0x2f8f46 : 0x36a24f));
    const l = 0.15;
    line(0, -F.hy, F.hx * 2, l); line(0, F.hy, F.hx * 2, l); line(F.hx, 0, l, F.hy * 2); line(-F.hx, 0, l, F.hy * 2); line(0, 0, l, F.hy * 2);
    ring(b, 0, 0, 0.05, 9.15, white, 0.08);
    for (const d of [-1, 1]) {
      line(d * (F.hx - 8.25), 0, l, 40.3); line(d * (F.hx - 8.25 / 2 ), -20.15, 8.25, l); line(d * (F.hx - 8.25 / 2), 20.15, 8.25, l);
      line(d * (F.hx - 2.75), 0, l, 18.3);
      const gw = 3.66;
      for (const s of [-1, 1]) b.box(d * F.hx, s * gw, 1.22, 0.2, 0.2, 2.44, white);
      b.box(d * F.hx, 0, 2.44, 0.2, gw * 2 + 0.2, 0.2, white);
      b.box(d * (F.hx + 1.4), 0, 1.2, 0.05, gw * 2, 2.4, hex(0xdddddd)); // back net
      b.box(d * (F.hx + 0.7), 0, 2.4, 1.4, gw * 2, 0.04, hex(0xdddddd));
      for (const s of [-1, 1]) b.box(d * (F.hx + 0.7), s * gw, 1.2, 1.4, 0.04, 2.4, hex(0xdddddd));
    }
    stands(b, F.hx, F.hy, 7, 12, crowdColors);
  } else if (sport === 'football') {
    b.box(0, 0, 0.02, F.hx * 2, F.hy * 2, 0.04, hex(0x2d7d3c));
    b.box(-F.hx + 5, 0, 0.03, 10, F.hy * 2, 0.04, [((homeColor >> 16) & 255) / 255 * 0.8, ((homeColor >> 8) & 255) / 255 * 0.8, (homeColor & 255) / 255 * 0.8]);
    b.box(F.hx - 5, 0, 0.03, 10, F.hy * 2, 0.04, [((awayColor >> 16) & 255) / 255 * 0.8, ((awayColor >> 8) & 255) / 255 * 0.8, (awayColor & 255) / 255 * 0.8]);
    const l = 0.16;
    for (let i = 0; i <= 20; i++) line(-F.hx + 10 + i * 4.5, 0, l, F.hy * 2, 0.05);
    line(0, -F.hy, F.hx * 2, l, 0.05); line(0, F.hy, F.hx * 2, l, 0.05); line(F.hx, 0, l, F.hy * 2, 0.05); line(-F.hx, 0, l, F.hy * 2, 0.05);
    for (const d of [-1, 1]) {
      b.box(d * (F.hx + 0.2), 0, 1.5, 0.3, 0.3, 3, hex(0xf2c230));
      b.box(d * (F.hx + 0.2), 0, 3.05, 0.3, 5.6, 0.25, hex(0xf2c230));
      for (const s of [-1, 1]) b.box(d * (F.hx + 0.2), s * 2.8, 6.5, 0.2, 0.2, 7, hex(0xf2c230));
    }
    stands(b, F.hx, F.hy, 6, 13, crowdColors);
  } else {
    // Baseball: grass, an infield of dirt, bases, a mound and a fence in an arc; stands behind the plate and along the lines.
    b.box(0, 40, 0.02, 260, 220, 0.04, hex(0x3f9a4a));
    b.box(0, 19.4, 0.04, 44, 44, 0.04, hex(0xb98b55)); // infield dirt (square, rotated look comes from the bases)
    b.box(0, 19.4, 0.07, 30, 30, 0.04, hex(0x4fae5a));
    b.box(0, 18.4, 0.14, 5.4, 5.4, 0.2, hex(0xb98b55)); // mound
    const bases: Array<[number, number]> = [[0, 0], [19.4, 19.4], [0, 38.8], [-19.4, 19.4]];
    for (const [x, y] of bases) b.box(x, y, 0.1, 0.8, 0.8, 0.1, white);
    b.box(0, 18.4, 0.27, 0.9, 0.2, 0.06, white);
    const R = 112;
    for (let i = -22; i <= 22; i++) {
      const a = (i / 22) * (Math.PI / 4) * 1.15;
      b.box(Math.sin(a) * R, Math.cos(a) * R, 1.1, 5.4, 0.4, 2.2, hex(0x1e3d2a));
    }
    // foul lines
    for (const s of [-1, 1]) for (let d = 3; d < 118; d += 6) b.box(s * d * 0.707, d * 0.707, 0.06, 6.2, 0.2, 0.03, white);
    // stands behind home and along the lines
    for (let t = 0; t < 6; t++) {
      b.box(0, -8 - t * 2.4, 0.5 + t * 1.1, 46 + t * 6, 2.4, 1 + t * 1.1, hex(t % 2 ? 0x8a8f99 : 0x767b85));
      for (let i = 0; i < 22 + t * 3; i++) {
        const x = (hash3(21, t * 31 + i, 1) * 2 - 1) * (22 + t * 3);
        const c = crowdColors[Math.floor(hash3(21, t * 31 + i, 2) * crowdColors.length)];
        b.box(x, -8 - t * 2.4, 1.6 + t * 1.1, 0.5, 0.4, 0.9, c);
        b.box(x, -8 - t * 2.4, 2.25 + t * 1.1, 0.3, 0.3, 0.3, hex(0xd9a68a));
      }
    }
    for (const s of [-1, 1]) for (let t = 0; t < 4; t++) b.box(s * (40 + t * 2.4), 20 + t * 4, 0.6 + t * 1.1, 2.4, 70, 1 + t * 1.1, hex(0x7c818c));
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.box(s * 130, i * 38 + 10, 20, 1.4, 1.4, 40, hex(0x555a63));
  }
  // a big video board over the end of each venue
  b.box(0, sport === 'baseball' ? 128 : -(F.hy + 22), sport === 'baseball' ? 24 : 18, 22, 1.2, 8, hex(0x0d1118));
  return b.build();
}

/** A ball, 8×6 low-poly sphere. */
export function buildBall(sport: SportId): MeshData {
  const b = new MeshBuilder();
  const r = sport === 'basketball' ? 0.12 : sport === 'soccer' ? 0.11 : sport === 'football' ? 0.17 : 0.04;
  const col = hex(sport === 'basketball' ? 0xe8581c : sport === 'football' ? 0x7a3b12 : 0xf6f6f2);
  const S = 8;
  const T = 6;
  const pt = (i: number, j: number): [number, number, number] => {
    const th = (j / T) * Math.PI;
    const ph = (i / S) * Math.PI * 2;
    const sx = sport === 'football' ? 1.5 : 1;
    return [Math.sin(th) * Math.cos(ph) * r * sx, Math.sin(th) * Math.sin(ph) * r, Math.cos(th) * r];
  };
  for (let j = 0; j < T; j++)
    for (let i = 0; i < S; i++) b.quad(pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1), shade(col, 0.85 + 0.15 * ((i + j) % 2)));
  return b.build();
}
