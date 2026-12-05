import './cm.js';
import * as THREE from 'three';

/** A small seeded random generator (mulberry32), so every visit paints the same strokes. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Brush strokes on a mid grey, tileable: the "paint" every surface is
 * modulated by (walls, ground, cloud edges, the wobble of the ink lines).
 * R: short strokes laid mostly level (walls), G: a softer, rounder dabbing,
 * B: fine grain.
 */
export function brushTexture(size = 512) {
  const out = canvas(size);
  const ctx = out.getContext('2d');
  const layer = (seed, n, len, wid, tilt, alpha, blur) => {
    const c = canvas(size);
    const g = c.getContext('2d');
    g.fillStyle = 'rgb(128,128,128)';
    g.fillRect(0, 0, size, size);
    g.lineCap = 'round';
    const r = rng(seed);
    for (let i = 0; i < n; i++) {
      const x = r() * size;
      const y = r() * size;
      const L = len[0] + r() * (len[1] - len[0]);
      const W = wid[0] + r() * (wid[1] - wid[0]);
      const a = (r() - 0.5) * tilt;
      const v = Math.round(70 + r() * 116);
      g.strokeStyle = `rgba(${v},${v},${v},${alpha[0] + r() * (alpha[1] - alpha[0])})`;
      g.lineWidth = W;
      const bend = (r() - 0.5) * L * 0.35;
      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          const cx = x + dx;
          const cy = y + dy;
          if (cx < -L || cx > size + L || cy < -L || cy > size + L) continue;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          g.beginPath();
          g.moveTo(cx - (ca * L) / 2, cy - (sa * L) / 2);
          g.quadraticCurveTo(cx - sa * bend, cy + ca * bend, cx + (ca * L) / 2, cy + (sa * L) / 2);
          g.stroke();
        }
      }
    }
    if (blur) {
      const b = canvas(size);
      const bg = b.getContext('2d');
      // (blur the tile with its own wrap-around, so the seams stay invisible)
      bg.filter = `blur(${blur}px)`;
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) bg.drawImage(c, dx, dy);
      return b;
    }
    return c;
  };
  const strokes = layer(11, 1700, [18, 64], [5, 15], 0.55, [0.14, 0.3], 0.6);
  const dabs = layer(23, 900, [6, 16], [10, 26], 6.3, [0.12, 0.24], 1.2);
  const grain = layer(37, 5200, [2, 5], [1.5, 3], 6.3, [0.2, 0.4], 0);
  // Pack the three greys into R, G and B.
  const px = (c) => c.getContext('2d').getImageData(0, 0, size, size).data;
  const [a, b, g] = [px(strokes), px(dabs), px(grain)];
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = a[i];
    img.data[i + 1] = b[i];
    img.data[i + 2] = g[i];
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/**
 * A clump of leaves for the foliage cards: alpha is the cut-out, R the shade
 * of each leaf (so a card is never one flat colour), G how far from the clump's
 * middle (the rim catches more light).
 */
export function leafTexture(size = 256, seed = 5) {
  const c = canvas(size);
  const g = c.getContext('2d');
  const r = rng(seed);
  const C = size / 2;
  const leaves = [];
  for (let i = 0; i < 95; i++) {
    // denser in the middle, a few leaves reaching out past the rim
    const d = Math.pow(r(), 0.7) * size * 0.4;
    const a = r() * Math.PI * 2;
    leaves.push({ x: C + Math.cos(a) * d, y: C + Math.sin(a) * d, a, d });
  }
  // far ones first, so the middle sits on top
  leaves.sort((p, q) => q.d - p.d);
  for (const l of leaves) {
    const len = size * (0.09 + r() * 0.07);
    const wid = len * (0.42 + r() * 0.2);
    const turn = l.a + (r() - 0.5) * 1.3;
    const v = Math.round(120 + r() * 135);
    const rim = Math.round(Math.min(255, (l.d / (size * 0.4)) * 255));
    g.save();
    g.translate(l.x, l.y);
    g.rotate(turn);
    g.fillStyle = `rgb(${v},${rim},0)`;
    // a pointed leaf: two arcs meeting at the tip
    g.beginPath();
    g.moveTo(-len * 0.5, 0);
    g.quadraticCurveTo(0, -wid, len * 0.5, 0);
    g.quadraticCurveTo(0, wid, -len * 0.5, 0);
    g.fill();
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.premultiplyAlpha = false;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

/**
 * Hanging ivy: four single strands side by side (one per quarter of the
 * width), each thinning toward its loose end. Alpha is the cut-out, R the
 * shade of each leaf.
 */
export function ivyTexture(w = 256, h = 512, seed = 9) {
  const c = canvas(w, h);
  const g = c.getContext('2d');
  const r = rng(seed);
  const col = w / 4;
  for (let s = 0; s < 4; s++) {
    let x = col * s + col / 2;
    const len = h * (0.55 + r() * 0.45);
    let side = 1;
    for (let y = 2; y < len; y += 4 + r() * 5) {
      const k = y / len; // 0 top .. 1 tip
      x += (r() - 0.5) * 4;
      x = Math.max(col * s + 14, Math.min(col * (s + 1) - 14, x));
      side = -side;
      const sz = (15 + r() * 10) * (1 - k * 0.5);
      const v = Math.round(110 + r() * 145);
      g.fillStyle = `rgb(${v},0,0)`;
      g.save();
      g.translate(x + side * (3 + r() * 6) * (1 - k * 0.5), y);
      g.rotate(side * (0.5 + r() * 0.7) + Math.PI / 2);
      g.beginPath();
      g.moveTo(-sz * 0.5, 0);
      g.quadraticCurveTo(0, -sz * 0.55, sz * 0.5, 0);
      g.quadraticCurveTo(0, sz * 0.55, -sz * 0.5, 0);
      g.fill();
      g.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}
