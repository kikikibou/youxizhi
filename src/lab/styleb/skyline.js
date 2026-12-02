import './cm.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { inSea } from '../../three/sea.js';
import { solidMaterial } from './paint.js';

/*
 * The site's ring of quiet distant blocks (World.buildSkyline), block for
 * block: the same random sequences, so they stand where they do on the site,
 * moved into the frame of the page shown here (each page's building stands
 * on the plaza's rim, see World.buildSites). Far off, the haze takes them
 * (paint.js aerial).
 */
const PLAZA_RADIUS = 56;

/** The page's building's frame on the plaza (World.buildSites). */
function siteMatrix(i, n) {
  const a = -(i / n) * Math.PI * 2;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(Math.sin(a) * PLAZA_RADIUS, 0, Math.cos(a) * PLAZA_RADIUS),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a + Math.PI),
    new THREE.Vector3(1, 1, 1),
  );
}

export function createSkyline(pages, pageIndex) {
  const n = pages.length;
  const toPage = siteMatrix(pageIndex, n).invert();
  const seaIndex = pages.findIndex((p) => p.scene.sea);
  const toSea = seaIndex >= 0 ? siteMatrix(seaIndex, n).invert() : null;
  const geos = [];
  const wins = [];
  const lit = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let seed2 = 90211;
  const r2 = () => ((seed2 = (seed2 * 16807) % 2147483647) / 2147483647);
  const v = new THREE.Vector3();
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2 + rnd() * 0.05;
    const d = 170 + rnd() * 120;
    const w = 14 + rnd() * 26;
    const h = 10 + rnd() * 45;
    const dd = 10 + rnd() * 20;
    if (toSea) {
      v.set(Math.sin(a) * d, 0, Math.cos(a) * d).applyMatrix4(toSea);
      if (inSea(v.x, v.z)) continue;
    }
    const place = (g) => {
      g.rotateY(a);
      g.translate(Math.sin(a) * d, h / 2, Math.cos(a) * d);
      g.applyMatrix4(toPage);
      return g;
    };
    geos.push(place(new THREE.BoxGeometry(w, h, dd)));
    const pane = (pw, ph, x, y, list) => {
      const p = new THREE.PlaneGeometry(pw, ph);
      p.rotateY(Math.PI);
      p.translate(x, y - h / 2, -dd / 2 - 0.15);
      list.push(place(p));
    };
    const style = r2();
    const fh = 3.2 + r2() * 0.8;
    if (style < 0.5) {
      const sx = 2.4 + r2() * 1.2;
      const pw = sx * (0.42 + r2() * 0.2);
      const ph = fh * (0.45 + r2() * 0.15);
      const cols = Math.floor((w - 3) / sx);
      const x0 = -((cols - 1) * sx) / 2;
      for (let y = 3; y + ph < h - 1.5; y += fh) {
        for (let c = 0; c < cols; c++) pane(pw, ph, x0 + c * sx, y + ph / 2, r2() < 0.22 ? lit : wins);
      }
    } else if (style < 0.85) {
      const pw = w - 2.4 - r2() * 2;
      const ph = fh * (0.35 + r2() * 0.15);
      for (let y = 3; y + ph < h - 1.5; y += fh) pane(pw, ph, 0, y + ph / 2, r2() < 0.18 ? lit : wins);
    }
    for (let k = Math.floor(r2() * 3); k > 0; k--) {
      const bw = 2 + r2() * 4;
      const bh = 1 + r2() * 3;
      const bd = 2 + r2() * 4;
      const g = new THREE.BoxGeometry(bw, bh, bd);
      g.translate((r2() - 0.5) * (w - bw - 1), h / 2 + bh / 2, (r2() - 0.5) * (dd - bd - 1));
      geos.push(place(g));
    }
  }
  const group = new THREE.Group();
  // (a plain wall, a soft window tone between wall and glass, some lit at night)
  const wall = solidMaterial(0xeae3d8, 0, { colorA: 0xf1e0d4 });
  const win = solidMaterial(0x8f98a3, 0, { colorA: 0xa39a9f });
  const winLit = solidMaterial(0x8f98a3, 2, { colorA: 0xa39a9f, glow: 0xffc890, glowDay: 0 });
  const blocks = new THREE.Mesh(mergeGeometries(geos), wall);
  blocks.receiveShadow = true;
  group.add(blocks);
  for (const [list, mat] of [
    [wins, win],
    [lit, winLit],
  ]) {
    if (list.length) group.add(new THREE.Mesh(mergeGeometries(list), mat));
  }
  return group;
}
