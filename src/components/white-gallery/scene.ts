/**
 * FÊNIX White Gallery — 3D scene for the scroll tour on /portfolio/.
 *
 * The model is built to the conceptual plan (28 × 39 m). Plan coordinates are metres:
 * x runs west → east (0–28), y runs south → north (0–39). World axes: X east, Y up, Z south.
 * The scene has three modes, switched at the peak of a fade (see timeline.ts):
 *  - over: cut-away overview, walls cut at 2.4 m, floor numbers
 *  - in:   interior at eye level, full-height walls, ceilings and light
 *  - iso:  the Distributor Lounge on its own
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CUT_IN, CUT_ISO, clamp, smooth } from './timeline';

export type Quality = 'high' | 'low';
export interface Tour {
  setProgress(p: number): void;
  resize(w: number, h: number): void;
  dispose(): void;
}

type Mode = 'over' | 'in' | 'iso';
type Box = [number, number, number, number, number, number]; // x0 x1 y0 y1 z0 z1 (plan, metres)

const PI = Math.PI;
const X = (x: number) => x - 14;
const Z = (y: number) => 19.5 - y;
const ALL: Box = [0, 28, 0, 39, -0.3, 2.4];
const ROOM: Box = [11.925, 28, 10.42, 16.58, -0.3, 2.4];
const CANVAS = 0x171612; // site canvas, "Obsidian Warm"

export function createTour(
  canvas: HTMLCanvasElement,
  opts: { quality: Quality; reducedMotion: boolean; onFirstFrame?: () => void },
): Tour {
  const high = opts.quality === 'high';
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // ---------- renderer, scene, materials ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.75 : 1.25));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  RectAreaLightUniformsLib.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CANVAS);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;

  const std = (c: number, r = 0.9, o: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: r, ...o });
  const M = {
    wall: std(0xf5f3ef, 0.95),
    cap: std(0xd8d3cb, 1),
    floor: std(0xf2f1ee, 0.55),
    furn: std(0xf9f8f6, 0.85),
    soft: std(0xf8f5f0, 1),
    bottle: std(0xfcfbf8, 0.4),
    stem: std(0x7d6f62, 0.8),
    arrow: std(0x8d857a, 1),
    glow: std(0xffffff, 1, { emissive: 0xfff2e4, emissiveIntensity: 1.5 }),
    glow2: std(0xffffff, 1, { emissive: 0xfff6ec, emissiveIntensity: 0.75 }),
    ceil: std(0xfbfaf7, 0.95, { emissive: 0xfffaf3, emissiveIntensity: 0.32 }),
    trim: std(0xebe7e0, 0.5),
    lamp: std(0xffffff, 1, { emissive: 0xfff4e6, emissiveIntensity: 8 }),
    cove: std(0xffffff, 1, { emissive: 0xfff1e0, emissiveIntensity: 3.5 }),
  };

  const building = new THREE.Group(); // shell, hall, other rooms, labels
  const lounge = new THREE.Group(); // everything inside room 02
  const ceilG = new THREE.Group(); // ceilings, arched heads, coves, downlights
  const inner = new THREE.Group(); // interior area lights (kept apart: toggling lights recompiles shaders)
  const isoG = new THREE.Group(); // room 02 walls for the isolated view
  scene.add(building, lounge, ceilG, inner, isoG);
  let cur: THREE.Object3D = building;

  function mesh(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], par: THREE.Object3D = cur) {
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    par.add(o);
    return o;
  }
  function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: THREE.Material | THREE.Material[] = M.furn, par: THREE.Object3D = cur) {
    const o = mesh(new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0), m, par);
    o.position.set(X((x0 + x1) / 2), (z0 + z1) / 2, Z((y0 + y1) / 2));
    return o;
  }
  function ell(cx: number, cy: number, rx: number, ry: number, z0: number, z1: number, m: THREE.Material = M.furn) {
    const o = mesh(new THREE.CylinderGeometry(1, 1, z1 - z0, 96), m);
    o.scale.set(rx, 1, ry);
    o.position.set(X(cx), (z0 + z1) / 2, Z(cy));
    return o;
  }

  // floor light pools (LED underglow), clamped to the room they sit in
  const poolTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    r.addColorStop(0, '#fff');
    r.addColorStop(0.6, 'rgba(255,255,255,.85)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  })();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0x6e5d45, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const HALL = [0.3, 27.7, 0.3, 10.425];
  const LNG = [16.075, 27.7, 10.575, 16.425];
  function pool(cx: number, cy: number, rx: number, ry: number, b = HALL) {
    const x0 = Math.max(cx - rx, b[0]), x1 = Math.min(cx + rx, b[1]), y0 = Math.max(cy - ry, b[2]), y1 = Math.min(cy + ry, b[3]);
    const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
    const ps = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < ps.count; i++) uv.setXY(i, ((x0 + x1) / 2 + ps.getX(i) - (cx - rx)) / (2 * rx), ((y0 + y1) / 2 + ps.getY(i) - (cy - ry)) / (2 * ry));
    const o = new THREE.Mesh(g, poolMat);
    o.rotation.x = -PI / 2;
    o.position.set(X((x0 + x1) / 2), 0.004, Z((y0 + y1) / 2));
    o.renderOrder = 1;
    cur.add(o);
  }
  function floatEll(cx: number, cy: number, rx: number, ry: number, h: number) {
    ell(cx, cy, rx - 0.16, ry - 0.16, 0, 0.13, M.glow);
    ell(cx, cy, rx, ry, 0.13, h);
    pool(cx, cy, rx + 0.85, ry + 0.85);
  }
  function floatBox(x0: number, x1: number, y0: number, y1: number, h: number) {
    box(x0 + 0.14, x1 - 0.14, y0 + 0.14, y1 - 0.14, 0, 0.13, M.glow);
    box(x0, x1, y0, y1, 0.13, h);
    pool((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) * 0.68 + 0.5, (y1 - y0) * 0.68 + 0.5);
  }

  // products: white cube and cylinder bottles
  const gB = new THREE.BoxGeometry(1, 1, 1), gC = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
  function bottle(par: THREE.Object3D, x: number, y: number, z: number, cyl: boolean, w: number, h: number) {
    const b = mesh(cyl ? gC : gB, M.bottle, par);
    b.scale.set(w, h, w);
    b.position.set(x, y + h / 2, z);
    const c = mesh(gC, M.bottle, par);
    c.scale.set(w * 0.42, h * 0.2, w * 0.42);
    c.position.set(x, y + h * 1.1, z);
  }
  function cluster(par: THREE.Object3D, x: number, y: number, z: number, n: number, sp: number) {
    for (let i = 0; i < n; i++) {
      const w = 0.07 + rnd() * 0.07;
      bottle(par, x + (i - (n - 1) / 2) * sp, y, z + (rnd() - 0.5) * 0.07, rnd() < 0.45, w, w * (1.1 + rnd() * 0.9));
    }
  }
  function tray(px: number, py: number, top: number, w: number, d: number, n: number) {
    const t = mesh(new THREE.BoxGeometry(w, 0.025, d), M.glow2);
    t.position.set(X(px), top + 0.0125, Z(py));
    cluster(cur, X(px), top + 0.025, Z(py), n, w / (n + 0.4));
  }

  // wall unit with arched backlit niches (local x along the length, y up, front face at z = 0)
  function niches(len: number, h: number, dep: number, n: number, vb: number, vt: number, shelves: number[]) {
    const g = new THREE.Group(), gap = 0.12, w = (len - (n + 1) * gap) / n, r = w / 2, s = new THREE.Shape(), xs: number[] = [];
    s.moveTo(0, 0); s.lineTo(len, 0); s.lineTo(len, h); s.lineTo(0, h); s.lineTo(0, 0);
    for (let i = 0; i < n; i++) {
      const a = gap + i * (w + gap), p = new THREE.Path();
      xs.push(a);
      p.moveTo(a, vb); p.lineTo(a + w, vb); p.lineTo(a + w, vt - r); p.absarc(a + r, vt - r, r, 0, PI, false); p.lineTo(a, vb);
      s.holes.push(p);
    }
    mesh(new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: false, curveSegments: 28 }).translate(0, 0, -0.06), M.furn, g);
    const bx = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: THREE.Material = M.furn) => {
      const o = mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m, g);
      o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    };
    bx(0, len, 0, h, -dep, -dep + 0.04, M.glow2);
    bx(0, len, 0, vb, -dep + 0.04, -0.06); bx(0, len, vt, h, -dep + 0.04, -0.06);
    bx(0, gap, vb, vt, -dep + 0.04, -0.06); bx(len - gap, len, vb, vt, -dep + 0.04, -0.06);
    xs.slice(1).forEach((a) => bx(a - gap, a, vb, vt, -dep + 0.04, -0.06));
    const nb = Math.max(2, Math.round(w / 0.3));
    xs.forEach((a) => [vb, ...shelves].forEach((sy, j) => {
      if (j) bx(a, a + w, sy - 0.012, sy + 0.012, -dep + 0.04, -0.08, M.glow);
      cluster(g, a + w / 2, sy + (j ? 0.012 : 0), -dep * 0.5, nb, w / (nb + 0.7));
    }));
    return g;
  }

  // ---------- shell ----------
  box(0, 28, 0, 39, -0.3, 0, [M.wall, M.wall, M.floor, M.wall, M.wall, M.wall]);
  type Wall = { m: THREE.Mesh; c: THREE.Mesh; H: number };
  const walls: Wall[] = [];
  const leaves: THREE.Mesh[] = [];
  function wr(x0: number, x1: number, y0: number, y1: number, H: number) {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return;
    const m = mesh(new THREE.BoxGeometry(x1 - x0, 1, y1 - y0).translate(0, 0.5, 0), M.wall);
    m.position.set(X((x0 + x1) / 2), 0, Z((y0 + y1) / 2));
    const c = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), M.cap);
    c.rotation.x = -PI / 2;
    c.position.set(m.position.x, 0, m.position.z);
    building.add(c);
    walls.push({ m, c, H });
  }
  const hw = (yc: number, a: number, b: number, t: number, H: number, gaps: number[][] = []) => {
    let s = a;
    for (const [p, q] of [...gaps, [b, b]]) { wr(s, p, yc - t / 2, yc + t / 2, H); s = q; }
  };
  const vw = (xc: number, a: number, b: number, t: number, H: number, gaps: number[][] = []) => {
    let s = a;
    for (const [p, q] of [...gaps, [b, b]]) { wr(xc - t / 2, xc + t / 2, s, p, H); s = q; }
  };
  hw(0.15, 0, 28, 0.3, 4.5, [[12.1, 15.9]]); hw(38.85, 0, 28, 0.3, 4.5); vw(0.15, 0.3, 38.7, 0.3, 4.5); vw(27.85, 0.3, 38.7, 0.3, 4.5);
  const doorY = [13.5, 19.5, 25.5, 31.5], gaps = doorY.map((c) => [c - 0.75, c + 0.75]);
  vw(12, 10.5, 34.5, 0.15, 3.5, gaps); vw(16, 10.5, 34.5, 0.15, 3.5, gaps);
  for (const y of [10.5, 16.5, 22.5, 28.5, 34.5]) { const H = y === 10.5 ? 4.5 : 3.5; hw(y, 0.3, 12, 0.15, H); hw(y, 16, 27.7, 0.15, H); }
  vw(6.5, 34.5, 38.7, 0.15, 3.5); vw(21.5, 34.5, 38.7, 0.15, 3.5);
  const gLeaf = new THREE.BoxGeometry(1.45, 1, 0.05).translate(0, 0.5, 0);
  for (const c of doorY) for (const [xc, d] of [[12, -1], [16, 1]]) {
    if (c === 13.5 && xc === 16) continue; // room 02 entry is an open passage on its plan
    const m = mesh(gLeaf, M.furn);
    m.position.set(X(xc + d * 0.75), 0, Z(c - 0.7));
    leaves.push(m);
  }
  const grid = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f1eee8'; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(120,110,95,.22)'; g.lineWidth = 2; g.strokeRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 7);
    return t;
  })();
  for (const x0 of [0.3, 21.575]) {
    const o = mesh(new THREE.PlaneGeometry(6.125, 4.125), std(0xffffff, 0.95, { map: grid }));
    o.rotation.x = -PI / 2;
    o.position.set(X(x0 + 3.0625), 0.003, Z(36.6375));
  }

  // ---------- 01 White Gallery (hall) ----------
  floatEll(14, 4.2, 4, 1.7, 0.95); // Raw Materials Central Island
  [[10.7, 4.2], [12.2, 4.6], [13.8, 3.85], [17.5, 4.2]].forEach(([x, y]) => tray(x, y, 0.95, 0.74, 0.42, 4));
  const VX = 15.4, VY = 4.55;
  mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.55, 32), M.bottle).position.set(X(VX), 1.225, Z(VY));
  const mt = new THREE.Matrix4();
  const blossoms: THREE.Vector3[] = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * 2 * PI + rnd() * 0.5, t = 0.22 + rnd() * 0.38, len = 0.75 + rnd() * 0.55;
    const dir = new THREE.Vector3(Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a));
    const base = new THREE.Vector3(X(VX), 1.45, Z(VY));
    const st = mesh(new THREE.CylinderGeometry(0.005, 0.01, len, 5), M.stem);
    st.position.copy(base).addScaledVector(dir, len / 2);
    st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    for (let k = 0; k < 40; k++) blossoms.push(base.clone().addScaledVector(dir, len * (0.3 + rnd() * 0.7)).add(new THREE.Vector3((rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.1)));
  }
  const bm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.017, 1), M.bottle, blossoms.length);
  blossoms.forEach((p, i) => bm.setMatrixAt(i, mt.makeTranslation(p.x, p.y, p.z)));
  bm.castShadow = true;
  building.add(bm);

  floatEll(5, 3.7, 1.7, 1.7, 0.9); // Accessories
  for (let k = 0; k < 5; k++) { const a = (k * 2 * PI) / 5 + 0.3; tray(5 + Math.cos(a) * 1.02, 3.7 + Math.sin(a) * 1.02, 0.9, 0.56, 0.32, 3); }
  bottle(building, X(5), 0.9, Z(3.7), true, 0.24, 0.32);

  floatBox(0.3, 2.3, 4.7, 9.5, 1.0); // Industry & Supply
  for (let j = 0; j < 8; j++) for (const x of [0.85, 1.75]) { const w = 0.16 + rnd() * 0.14; bottle(building, X(x), 1, Z(5.05 + j * 0.6), true, w, 0.16 + rnd() * 0.28); }

  floatBox(17.8, 23.5, 7.9, 9.9, 0.9); // Olfactory Library
  const vials = new THREE.InstancedMesh(gC, M.bottle, 16 * 5);
  let vn = 0;
  for (let i = 0; i < 16; i++) for (let j = 0; j < 5; j++)
    vials.setMatrixAt(vn++, mt.compose(new THREE.Vector3(X(18.15 + i * 0.333), 0.98, Z(8.25 + j * 0.33)), new THREE.Quaternion(), new THREE.Vector3(0.07, 0.16, 0.07)));
  vials.castShadow = true;
  building.add(vials);

  const mc = niches(8.5, 2.3, 0.6, 6, 0.35, 2.05, [0.85, 1.3]); // Maison Cabinets, east wall, facing west
  mc.rotation.y = -PI / 2;
  mc.position.set(X(27.1), 0, Z(9.5));
  building.add(mc);

  // ---------- 10 Investment Lounge: fluted north wall ----------
  const fl = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 12).translate(0, 0.5, 0), M.wall, 148);
  for (let i = 0; i < 148; i++) fl.setMatrixAt(i, mt.makeTranslation(X(6.65 + i * 0.1), 0, Z(38.655)));
  fl.castShadow = fl.receiveShadow = true;
  building.add(fl);

  // ---------- 02 Distributor Lounge (x 16–28, y 10.5–16.5) ----------
  cur = lounge;
  const md = niches(8, 1.9, 0.4, 6, 0.18, 1.72, [0.62, 1.04]); // Maison Display, 6 niches, north wall
  md.position.set(X(17), 0.3, Z(16.025));
  lounge.add(md);
  box(17.3, 24.7, 16.05, 16.4, 0.27, 0.3, M.glow);
  pool(21, 16.1, 4.6, 0.9, LNG);
  ell(22.6, 13.5, 1.7, 0.3, 0, 0.05, M.glow); ell(22.6, 13.5, 1.85, 0.4, 0.05, 0.71); ell(22.6, 13.5, 2.5, 0.8, 0.71, 0.77); // Commercial Consultation
  pool(22.6, 13.5, 2.7, 1.1, LNG);
  const gSeat = new RoundedBoxGeometry(0.56, 0.44, 0.52, 4, 0.09), gBack = new RoundedBoxGeometry(0.56, 0.42, 0.13, 4, 0.06);
  function chair(px: number, py: number, tx: number, ty: number) {
    const g = new THREE.Group();
    mesh(gSeat, M.soft, g).position.set(0, 0.22, 0);
    mesh(gBack, M.soft, g).position.set(0, 0.6, 0.2);
    g.position.set(X(px), 0, Z(py));
    g.rotation.y = Math.atan2(-(X(tx) - X(px)), -(Z(ty) - Z(py)));
    lounge.add(g);
  }
  for (const x of [20.8, 22.7, 24.6]) { chair(x, 14.75, x, 13.5); chair(x, 12.25, x, 13.5); }
  chair(19.35, 13.5, 22.6, 13.5); chair(25.85, 13.5, 22.6, 13.5); // 8 chairs
  function sofa(x0: number, x1: number, y0: number, y1: number) {
    const L = x1 - x0, D = y1 - y0, g = new THREE.Group();
    mesh(new RoundedBoxGeometry(L, 0.42, D, 4, 0.1), M.soft, g).position.set(0, 0.21, 0);
    mesh(new RoundedBoxGeometry(L, 0.42, 0.24, 4, 0.1), M.soft, g).position.set(0, 0.6, D / 2 - 0.12);
    for (const s of [-1, 1]) mesh(new RoundedBoxGeometry(0.24, 0.26, D, 4, 0.1), M.soft, g).position.set(s * (L / 2 - 0.12), 0.52, 0);
    g.position.set(X((x0 + x1) / 2), 0, Z((y0 + y1) / 2));
    lounge.add(g);
  }
  sofa(16.7, 21.2, 10.6, 11.5); // Private Lounge sofa
  ell(18.9, 12.15, 0.8, 0.34, 0, 0.36); // coffee table
  sofa(22.12, 22.98, 10.6, 11.48); // lounge armchair
  const miTex = (() => {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 512);
    g.strokeStyle = 'rgba(110,100,88,.2)'; g.lineWidth = 3; g.strokeRect(40, 40, 560, 300);
    g.beginPath();
    for (let i = 0; i < 14; i++) { const x = 70 + i * 38, y = 300 - Math.sin(i * 0.6) * 60 - i * 12; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
    for (let i = 0; i < 7; i++) g.strokeRect(650 + i * 48, 340 - (60 + ((i * 28) % 140)), 28, 60 + ((i * 28) % 140));
    for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(140 + i * 170, 430, 26 + i * 4, 0, 2 * PI); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const miM = std(0xffffff, 1, { map: miTex, emissive: 0xfff1df, emissiveMap: miTex, emissiveIntensity: 0.6 });
  box(27.55, 27.7, 11.35, 15.65, 0.1, 2.3, [M.furn, miM, M.furn, M.furn, M.furn, M.furn]); // Market Intelligence Wall
  cur = building;

  // ---------- interior shell: ceilings, arched door heads, light ----------
  const ibox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: THREE.Material) => box(x0, x1, y0, y1, z0, z1, m, ceilG);
  const arch = new THREE.Shape();
  arch.moveTo(0, 3.5); arch.lineTo(1.5, 3.5); arch.lineTo(1.5, 2.1); arch.absarc(0.75, 2.1, 0.75, 0, PI, false); arch.lineTo(0, 3.5);
  const gArch = new THREE.ExtrudeGeometry(arch, { depth: 0.15, bevelEnabled: false, curveSegments: 24 });
  for (const c of doorY) for (const xc of [12, 16]) {
    const o = mesh(gArch, M.wall, ceilG);
    o.rotation.y = PI / 2;
    o.position.set(X(xc - 0.075), 0, Z(c - 0.75));
  }
  ibox(12.1, 15.9, 0, 0.3, 3.3, 4.5, M.wall); // head of the main entrance
  ibox(12, 16, 10.425, 10.575, 3.5, 4.5, M.wall); // soffit where the hall meets the spine
  const ceil = (x0: number, x1: number, y0: number, y1: number, h: number) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), M.ceil);
    o.rotation.x = PI / 2;
    o.position.set(X((x0 + x1) / 2), h, Z((y0 + y1) / 2));
    ceilG.add(o);
  };
  ceil(0.3, 27.7, 0.3, 10.5, 4.5);
  ceil(0.3, 27.7, 10.5, 38.7, 3.5);
  const dl: [number, number, number][] = [];
  for (const y of [2.4, 5.4, 8.4]) for (const x of [2.5, 6.5, 10.5, 14, 17.5, 21.5, 25.5]) dl.push([x, y, 4.5]);
  for (let y = 11.5; y < 34; y += 2) dl.push([14, y, 3.5]);
  for (let x = 8; x <= 20; x += 2) dl.push([x, 36.3, 3.5]);
  for (const x of [18.2, 21, 23.8, 26.6]) for (const y of [12.2, 14.8]) dl.push([x, y, 3.5]);
  const disc = new THREE.InstancedMesh(new THREE.CircleGeometry(0.065, 24).rotateX(PI / 2), M.lamp, dl.length);
  const ring = new THREE.InstancedMesh(new THREE.RingGeometry(0.065, 0.11, 24).rotateX(PI / 2), M.trim, dl.length);
  dl.forEach(([x, y, h], i) => { disc.setMatrixAt(i, mt.makeTranslation(X(x), h - 0.004, Z(y))); ring.setMatrixAt(i, mt.makeTranslation(X(x), h - 0.003, Z(y))); });
  ceilG.add(disc, ring);
  [[0.3, 27.7, 0.3, 0.34], [0.3, 12, 10.385, 10.425], [16, 27.7, 10.385, 10.425], [0.3, 0.34, 0.3, 10.425], [27.66, 27.7, 0.3, 10.425]].forEach(([a, b, c, d]) => ibox(a, b, c, d, 4.42, 4.47, M.cove));
  [[12.075, 12.105], [15.895, 15.925]].forEach(([a, b]) => ibox(a, b, 10.6, 34.5, 3.42, 3.47, M.cove));
  ibox(6.575, 21.425, 38.5, 38.54, 3.44, 3.48, M.cove);
  [[16.075, 27.7, 16.385, 16.425], [16.075, 27.7, 10.575, 10.615], [27.66, 27.7, 10.575, 16.425], [16.075, 16.115, 10.575, 12.75], [16.075, 16.115, 14.25, 16.425]].forEach(([a, b, c, d]) => ibox(a, b, c, d, 3.42, 3.47, M.cove));
  function rl(w: number, h: number, i: number, p: [number, number, number], t?: [number, number, number]) {
    const l = new THREE.RectAreaLight(0xfff7ef, i, w, h);
    l.position.set(...p);
    if (t) l.lookAt(...t);
    else l.rotation.x = -PI / 2;
    inner.add(l);
  }
  rl(14.5, 0.5, 6, [X(14), 3.42, Z(38.2)], [X(14), 0.8, Z(38.7)]); // fluted wall
  rl(3.4, 23, 0.9, [X(14), 3.45, Z(22.5)]); // spine
  rl(26, 9.2, 0.35, [X(14), 4.45, Z(5.3)]); // hall
  rl(11.4, 5.6, 0.45, [X(21.9), 3.45, Z(13.5)]); // room 02
  if (high) {
    const washers: [[number, number], [number, number], number][] = [[[0.75, 5.3], [0.3, 5.3], 10], [[27.25, 5.3], [27.7, 5.3], 10], [[14, 9.98], [14, 10.425], 27], [[14, 0.75], [14, 0.3], 27]];
    washers.forEach(([[x, y], [tx, ty], w]) => rl(w, 0.3, 2.6, [X(x), 4.36, Z(y)], [X(tx), 1.2, Z(ty)]));
    rl(11, 0.3, 2.2, [X(21.9), 3.36, Z(16.1)], [X(21.9), 1.2, Z(16.425)]); // Maison Display wall
    rl(5.6, 0.3, 2.2, [X(27.38), 3.36, Z(13.5)], [X(27.7), 1.2, Z(13.5)]); // Market Intelligence Wall
    rl(11, 0.3, 2, [X(21.9), 3.36, Z(10.9)], [X(21.9), 1.2, Z(10.575)]); // south wall
  }
  ceilG.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });

  // ---------- room 02 on its own: far walls at 2.4 m, camera-side walls low ----------
  const iw = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: THREE.Material | THREE.Material[] = M.wall) => {
    const o = box(x0, x1, y0, y1, z0, z1, m, isoG);
    if (z1 > 0) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), M.cap);
      c.rotation.x = -PI / 2;
      c.position.set(o.position.x, z1 + 0.002, o.position.z);
      isoG.add(c);
    }
  };
  iw(11.925, 28, 10.42, 16.58, -0.3, 0, [M.wall, M.wall, M.floor, M.wall, M.wall, M.wall]);
  iw(15.925, 27.7, 16.425, 16.575, 0, 2.4);
  iw(27.7, 28, 10.42, 16.58, 0, 2.4);
  iw(15.925, 27.7, 10.425, 10.575, 0, 0.6);
  for (const xc of [12, 16]) { iw(xc - 0.075, xc + 0.075, 10.42, 12.75, 0, 0.6); iw(xc - 0.075, xc + 0.075, 14.25, 16.58, 0, 0.6); }

  // ---------- floor numbers + north arrow ----------
  const labels: THREE.Mesh[] = [];
  const labelMat: THREE.MeshBasicMaterial[] = [];
  function paint(o: THREE.Mesh) {
    const { c, tex, t } = o.userData as { c: HTMLCanvasElement; tex: THREE.CanvasTexture; t: string };
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 512, 256);
    g.fillStyle = '#776f64';
    g.font = '400 190px Manrope, "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(t, 256, 138);
    tex.needsUpdate = true;
  }
  function label(t: string, px: number, py: number, s = 0.8, h = 0.006) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
    const o = new THREE.Mesh(new THREE.PlaneGeometry(s * 2, s), mat);
    o.rotation.order = 'YXZ'; o.rotation.x = -PI / 2;
    o.position.set(X(px), h, Z(py));
    o.renderOrder = 2;
    o.userData = { c, tex, t };
    building.add(o);
    labels.push(o); labelMat.push(mat);
    paint(o);
  }
  label('01', 14, 8.4, 1.6);
  ([['06', 10.5], ['05', 16.5], ['07', 22.5], ['09', 28.5]] as const).forEach(([t, y]) => label(t, 2.3, y + 5, 1.4));
  ([['02', 10.5], ['03', 16.5], ['04', 22.5], ['08', 28.5]] as const).forEach(([t, y]) => label(t, 17.9, y + 4.75, 1.4));
  label('10', 14, 36.9, 1.5);
  const ar = new THREE.Shape();
  ar.moveTo(0, 0.9); ar.lineTo(-0.42, -0.5); ar.lineTo(0, -0.25); ar.lineTo(0.42, -0.5); ar.lineTo(0, 0.9);
  const arm = mesh(new THREE.ShapeGeometry(ar), M.arrow);
  arm.rotation.x = -PI / 2;
  arm.position.set(X(31.5), -0.29, Z(37));
  label('N', 31.5, 35.2, 1.2, -0.29);
  document.fonts?.load('400 190px Manrope').then(() => { labels.forEach(paint); dirty = true; kick(); }).catch(() => {});

  // ---------- light ----------
  const hemi = new THREE.HemisphereLight(0xffffff, 0xdcd5cb, 0.95);
  const sun = new THREE.DirectionalLight(0xfff9f2, 1.6);
  scene.add(hemi, sun, sun.target);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 });
  sun.castShadow = true;
  sun.shadow.mapSize.set(high ? 4096 : 2048, high ? 4096 : 2048);
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;

  // ---------- camera, post ----------
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 900);
  cam.filmGauge = 36;
  cam.rotation.order = 'YXZ';
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, cam));
  let ao: GTAOPass | null = null;
  if (high) {
    ao = new GTAOPass(scene, cam, 2, 2);
    ao.blendIntensity = 0.9;
    ao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.2, thickness: 1, scale: 1, samples: 16 });
    composer.addPass(ao);
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(2, 2), 0.32, 0.5, 2.4));
  }
  composer.addPass(new OutputPass());
  const vignette = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amt: { value: 0 } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform sampler2D tDiffuse;uniform float amt;varying vec2 vUv;void main(){vec4 c=texture2D(tDiffuse,vUv);vec2 d=vUv-.5;gl_FragColor=vec4(c.rgb*(1.-amt*smoothstep(.15,.55,dot(d,d))),c.a);}',
  });
  composer.addPass(vignette);

  // ---------- modes ----------
  let mode: Mode | null = null;
  let wallK = -1;
  function setWalls(k: number) {
    // k = 0: cut at 2.4 m (plan reading) · k = 1: full height
    if (Math.abs(k - wallK) < 1e-4) return;
    wallK = k;
    for (const w of walls) {
      const h = Math.min(2.4, w.H) + (w.H - Math.min(2.4, w.H)) * k;
      w.m.scale.y = h;
      w.c.position.y = h + 0.002;
    }
    for (const l of leaves) l.scale.y = 2.2 + 0.4 * k;
    fl.scale.y = 2.3 + 1.14 * k;
    renderer.shadowMap.needsUpdate = true;
  }
  function setMode(m: Mode) {
    if (m === mode) return;
    mode = m;
    building.visible = m !== 'iso';
    lounge.visible = true;
    inner.visible = m === 'in';
    ceilG.visible = m === 'in';
    isoG.visible = m === 'iso';
    walls.forEach((w) => (w.c.visible = m === 'over'));
    if (m === 'in') { sun.position.set(-4, 40, -13); sun.intensity = 1.15; hemi.intensity = 0.42; scene.environmentIntensity = 0.32; renderer.toneMappingExposure = 1.14; vignette.uniforms.amt.value = 0.2; setWalls(1); }
    else if (m === 'iso') { sun.position.set(-18, 36, -14); sun.intensity = 1.9; hemi.intensity = 0.75; scene.environmentIntensity = 0.3; renderer.toneMappingExposure = 1.02; vignette.uniforms.amt.value = 0; }
    else { sun.position.set(-16, 38, 22); sun.intensity = 1.6; hemi.intensity = 0.95; scene.environmentIntensity = 0.3; renderer.toneMappingExposure = 1.02; vignette.uniforms.amt.value = 0; }
    renderer.shadowMap.needsUpdate = true;
  }

  // ---------- camera keys ----------
  // Orbit keys frame a box from far away with a long lens (reads as an axonometric).
  type Orbit = { p: number; az: number; el: number; box: Box; f: number };
  type Pose = { p: number; pos: THREE.Vector3; tgt: THREE.Vector3; f: number };
  type Eye = { p: number; x: number; y: number; h: number; yaw: number; f: number; s: number };
  const OVER: (Orbit | { p: number; at: [number, number, number]; look: [number, number, number]; f: number })[] = [
    { p: 0, az: 45, el: 48, box: ALL, f: 120 },
    { p: 0.12, az: 18, el: 62, box: ALL, f: 120 },
    { p: 0.19, az: 0, el: 89.5, box: ALL, f: 120 },
    { p: 0.25, az: 0, el: 89.5, box: ALL, f: 120 },
    { p: 0.3, at: [14, -34, 21], look: [14, 12, 0], f: 40 },
    { p: 0.335, at: [14, -6, 2.2], look: [14, 6, 1.7], f: 26 },
    { p: CUT_IN, at: [14, -1.4, 1.7], look: [14, 8, 1.6], f: 24 },
  ];
  const IN: Eye[] = [
    { p: CUT_IN, x: 14, y: 1, h: 1.6, yaw: 0, f: 24, s: 0 },
    { p: 0.46, x: 14, y: 8.4, h: 1.75, yaw: 0, f: 24, s: 0 },
    { p: 0.52, x: 14, y: 11.8, h: 1.65, yaw: 0, f: 24, s: 0 },
    { p: 0.57, x: 14, y: 13.2, h: 1.62, yaw: -60, f: 20, s: -0.1 },
    { p: 0.61, x: 14.8, y: 13.5, h: 1.6, yaw: -90, f: 18, s: -0.22 }, // C01 · Approach
    { p: 0.63, x: 14.8, y: 13.5, h: 1.6, yaw: -90, f: 18, s: -0.22 },
    { p: 0.69, x: 18.2, y: 13.5, h: 1.6, yaw: -90, f: 16, s: 0.12 }, // C02 · Interior
    { p: 0.72, x: 18.2, y: 13.5, h: 1.6, yaw: -90, f: 16, s: 0.12 },
    { p: 0.77, x: 21.6, y: 12.1, h: 1.6, yaw: 0, f: 18, s: 0.1 },
    { p: 0.82, x: 25.4, y: 12.075, h: 1.6, yaw: 85, f: 20, s: 0.08 }, // C03 · Return
    { p: CUT_ISO, x: 25.4, y: 12.075, h: 1.6, yaw: 85, f: 20, s: 0.08 },
  ];
  const ISO: Orbit[] = [
    { p: CUT_ISO, az: -48, el: 50, box: ROOM, f: 120 },
    { p: 0.95, az: -28, el: 54, box: ROOM, f: 120 },
    { p: 1, az: -24, el: 55, box: ROOM, f: 120 },
  ];
  let overPoses: Pose[] = [];
  let isoPoses: Pose[] = [];
  let aspect = 1;
  const sideShift = () => (aspect > 1.2 ? 0.12 : 0); // NDC: model centre moves right of the caption panel
  const upShift = () => (aspect < 0.9 ? 0.3 : 0); // phones: model sits above the caption panel
  const vfov = (f: number) => 2 * Math.atan(cam.filmGauge / Math.max(aspect, 1) / 2 / f);
  function orbitPose(k: Orbit): Pose {
    const [x0, x1, y0, y1, z0, z1] = k.box;
    const c = new THREE.Vector3(X((x0 + x1) / 2), (z0 + z1) / 2, Z((y0 + y1) / 2));
    const a = (k.az * PI) / 180, e = (k.el * PI) / 180;
    const dir = new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
    // fit the box: project its corners onto the camera plane (near-orthographic with a long lens)
    const m = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    const right = new THREE.Vector3().setFromMatrixColumn(m, 0), up = new THREE.Vector3().setFromMatrixColumn(m, 1);
    let mu = 0, mv = 0;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
      const v = new THREE.Vector3(X(x), z, Z(y)).sub(c);
      mu = Math.max(mu, Math.abs(v.dot(right)));
      mv = Math.max(mv, Math.abs(v.dot(up)));
    }
    const tv = Math.tan(vfov(k.f) / 2), th = tv * aspect;
    const dist = (Math.max(mv / (tv * (1 - upShift())), mu / (th * (1 - sideShift()))) / 0.82) + 20;
    return { p: k.p, pos: c.clone().addScaledVector(dir, dist), tgt: c, f: k.f };
  }
  function layoutKeys() {
    overPoses = OVER.map((k) => ('at' in k
      ? { p: k.p, pos: new THREE.Vector3(X(k.at[0]), k.at[2], Z(k.at[1])), tgt: new THREE.Vector3(X(k.look[0]), k.look[2], Z(k.look[1])), f: k.f }
      : orbitPose(k)));
    isoPoses = ISO.map(orbitPose);
  }
  const seg = <T extends { p: number }>(keys: T[], p: number): [T, T, number] => {
    let i = 0;
    while (i < keys.length - 2 && p > keys[i + 1].p) i++;
    const a = keys[i], b = keys[i + 1];
    return [a, b, smooth((p - a.p) / Math.max(1e-6, b.p - a.p))];
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const tmpTgt = new THREE.Vector3();
  function poseAt(keys: Pose[], p: number, shift = 0, lift = 0) {
    const [a, b, t] = seg(keys, p);
    cam.position.lerpVectors(a.pos, b.pos, t);
    tmpTgt.lerpVectors(a.tgt, b.tgt, t);
    cam.up.set(0, 1, 0);
    cam.lookAt(tmpTgt);
    cam.near = cam.position.distanceTo(tmpTgt) > 40 ? 1 : 0.05;
    cam.setFocalLength(lerp(a.f, b.f, t));
    cam.projectionMatrix.elements[8] = -shift;
    cam.projectionMatrix.elements[9] = -lift;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
  function eyeAt(p: number) {
    const [a, b, t] = seg(IN, p);
    cam.position.set(X(lerp(a.x, b.x, t)), lerp(a.h, b.h, t), Z(lerp(a.y, b.y, t)));
    cam.rotation.set(0, (lerp(a.yaw, b.yaw, t) * PI) / 180, 0);
    cam.near = 0.05;
    cam.setFocalLength(lerp(a.f, b.f, t));
    // shift lens: verticals stay straight while the horizon moves
    cam.projectionMatrix.elements[9] = -lerp(a.s, b.s, t);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  // ---------- frame ----------
  let target = 0, shown = -1, raf = 0, dirty = true, first = true, disposed = false;
  function draw(p: number) {
    const m: Mode = p < CUT_IN ? 'over' : p < CUT_ISO ? 'in' : 'iso';
    setMode(m);
    if (m === 'over') {
      setWalls(smooth((p - 0.27) / 0.06));
      const orbitK = 1 - smooth((p - 0.25) / 0.05);
      poseAt(overPoses, p, sideShift() * orbitK, upShift() * orbitK);
      ceilG.visible = p > 0.316; // the roof closes once the walls reach full height
      const lo = smooth((p - 0.1) / 0.05) * (1 - smooth((p - 0.25) / 0.03));
      const az = Math.atan2(cam.position.x - tmpTgt.x, cam.position.z - tmpTgt.z);
      labels.forEach((l, i) => { l.visible = lo > 0.01; labelMat[i].opacity = lo; l.rotation.y = az; });
      arm.visible = lo > 0.01;
    } else if (m === 'in') {
      eyeAt(p);
    } else {
      poseAt(isoPoses, p, sideShift() * 0.5, upShift());
    }
    composer.render();
    if (first) { first = false; opts.onFirstFrame?.(); }
  }
  function tick() {
    raf = 0;
    if (disposed) return;
    const k = opts.reducedMotion ? 1 : 0.14;
    const next = shown < 0 ? target : shown + (target - shown) * k;
    const settled = Math.abs(target - next) < 1e-4;
    if (settled || Math.abs(next - shown) > 1e-6 || dirty) {
      shown = settled ? target : next;
      dirty = false;
      draw(shown);
    }
    if (!settled) kick();
  }
  function kick() { if (!raf && !disposed) raf = requestAnimationFrame(tick); }

  return {
    setProgress(p: number) { target = clamp(p); kick(); },
    resize(w: number, h: number) {
      if (w < 2 || h < 2) return;
      aspect = w / h;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      cam.aspect = aspect;
      layoutKeys();
      renderer.shadowMap.needsUpdate = true;
      dirty = true;
      kick();
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      Object.values(M).forEach((m) => m.dispose());
      [poolTex, grid, miTex, envTex].forEach((t) => t.dispose());
      composer.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
