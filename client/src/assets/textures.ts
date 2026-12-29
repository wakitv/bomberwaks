import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

/* Every texture in the game is drawn here, on a canvas, when the game loads. */

type Paint = (ctx: CanvasRenderingContext2D, size: number) => void;

function canvasTexture(size: number, draw: Paint, color = true): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const texture = new CanvasTexture(canvas);
  if (color) texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** A repeatable stream of pseudo-random numbers, so textures look the same every time. */
function grainSource(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function speckle(ctx: CanvasRenderingContext2D, size: number, count: number, alpha: number, seed: number): void {
  const random = grainSource(seed);
  for (let i = 0; i < count; i++) {
    const light = random() > 0.5;
    ctx.fillStyle = light ? `rgba(255,255,255,${alpha * random()})` : `rgba(60,40,30,${alpha * random()})`;
    const r = 0.5 + random() * (size / 128);
    ctx.beginPath();
    ctx.ellipse(random() * size, random() * size, r * (1 + random()), r, random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The game's emblem: a firework bursting into eight long and eight short rays. */
export function traceBurst(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const long = i % 2 === 0;
    const angle = (i / 16) * Math.PI * 2 - Math.PI / 2;
    const outer = radius * (long ? 1 : 0.62);
    const inner = radius * (long ? 0.34 : 0.3);
    const spread = long ? 0.13 : 0.1;
    ctx.moveTo(x + Math.cos(angle - spread) * inner, y + Math.sin(angle - spread) * inner);
    ctx.lineTo(x + Math.cos(angle - spread * 0.62) * outer * 0.86, y + Math.sin(angle - spread * 0.62) * outer * 0.86);
    ctx.lineTo(x + Math.cos(angle) * outer, y + Math.sin(angle) * outer);
    ctx.lineTo(x + Math.cos(angle + spread * 0.62) * outer * 0.86, y + Math.sin(angle + spread * 0.62) * outer * 0.86);
    ctx.lineTo(x + Math.cos(angle + spread) * inner, y + Math.sin(angle + spread) * inner);
    ctx.closePath();
  }
  ctx.moveTo(x + radius * 0.2, y);
  ctx.arc(x, y, radius * 0.2, 0, Math.PI * 2);
}

function carve(ctx: CanvasRenderingContext2D, draw: () => void, width: number, dark: string, light: string): void {
  ctx.lineWidth = width;
  ctx.save();
  ctx.translate(width * 0.5, width * 0.5);
  ctx.strokeStyle = light;
  draw();
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = dark;
  draw();
  ctx.stroke();
}

/** Floor tile. Drawn nearly white, because each tile is tinted when it is placed. */
export function floorTexture(ornate: boolean): Texture {
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#f4f0ea';
    ctx.fillRect(0, 0, s, s);
    const glow = ctx.createRadialGradient(s * 0.45, s * 0.4, s * 0.05, s / 2, s / 2, s * 0.75);
    glow.addColorStop(0, 'rgba(255,255,255,0.55)');
    glow.addColorStop(1, 'rgba(150,120,90,0.3)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 420, 0.16, ornate ? 71 : 23);
    const inset = s * 0.1;
    carve(
      ctx,
      () => {
        ctx.beginPath();
        ctx.roundRect(inset, inset, s - inset * 2, s - inset * 2, s * 0.07);
      },
      s * 0.014,
      'rgba(110,78,50,0.5)',
      'rgba(255,255,255,0.75)',
    );
    if (!ornate) return;
    for (const [x, y] of [[0.19, 0.19], [0.81, 0.19], [0.19, 0.81], [0.81, 0.81]] as const) {
      ctx.fillStyle = 'rgba(120,84,52,0.38)';
      ctx.beginPath();
      ctx.arc(s * x, s * y, s * 0.022, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    traceBurst(ctx, s / 2 + 1.5, s / 2 + 1.5, s * 0.2);
    ctx.fill();
    ctx.fillStyle = 'rgba(130,92,58,0.42)';
    traceBurst(ctx, s / 2, s / 2, s * 0.2);
    ctx.fill();
  });
}

/** Rough-cut stone, also nearly white so it can be tinted. */
export function stoneTexture(): Texture {
  return canvasTexture(256, (ctx, s) => {
    ctx.fillStyle = '#e9e9ee';
    ctx.fillRect(0, 0, s, s);
    const random = grainSource(97);
    for (let i = 0; i < 60; i++) {
      const x = random() * s;
      const y = random() * s;
      const r = s * (0.04 + random() * 0.12);
      const patch = ctx.createRadialGradient(x, y, 0, x, y, r);
      const tone = random() > 0.5 ? '255,255,255' : '70,70,110';
      patch.addColorStop(0, `rgba(${tone},${0.1 + random() * 0.12})`);
      patch.addColorStop(1, `rgba(${tone},0)`);
      ctx.fillStyle = patch;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    speckle(ctx, s, 500, 0.2, 5);
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const x = random() * s;
      const y = random() * s;
      const length = s * (0.03 + random() * 0.07);
      ctx.strokeStyle = `rgba(60,60,100,${0.12 + random() * 0.16})`;
      ctx.lineWidth = 1 + random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length, y + length * (random() - 0.2));
      ctx.stroke();
    }
  });
}

/** One board: long fibres that bend around a knot here and there, darker towards its worn edges. */
function board(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tone: string, random: () => number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = tone;
  ctx.fillRect(x, y, w, h);
  // Broad stripes where the tree grew faster or slower.
  for (let i = 0; i < 7; i++) {
    const [sy, sh] = [y + random() * h, h * (0.08 + random() * 0.2)];
    const stripe = ctx.createLinearGradient(0, sy - sh, 0, sy + sh);
    const color = random() > 0.45 ? '74,36,12' : '255,214,150';
    stripe.addColorStop(0, `rgba(${color},0)`);
    stripe.addColorStop(0.5, `rgba(${color},${0.1 + random() * 0.16})`);
    stripe.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = stripe;
    ctx.fillRect(x, sy - sh, w, sh * 2);
  }
  const knots = Array.from({ length: random() > 0.45 ? 1 : 0 }, () => ({ x: x + w * (0.15 + random() * 0.7), y: y + h * (0.3 + random() * 0.4), r: h * (0.09 + random() * 0.07) }));
  /** Fibres give way to a knot. */
  const around = (px: number, py: number): number =>
    knots.reduce((sum, knot) => {
      const [dx, dy] = [(px - knot.x) / (knot.r * 3), py - knot.y];
      return sum + Math.sign(dy || 1) * knot.r * 1.5 * Math.exp(-dx * dx) * Math.exp(-Math.abs(dy) / (knot.r * 2.5));
    }, py);
  for (let i = 0; i < h * 0.85; i++) {
    const [fy, sway, phase] = [y + random() * h, h * 0.02 * random(), random() * 6];
    const dark = random() > 0.3;
    ctx.strokeStyle = dark ? `rgba(66,30,8,${0.06 + random() * 0.24})` : `rgba(255,226,176,${0.05 + random() * 0.16})`;
    ctx.lineWidth = 0.5 + random() * 1.3;
    const from = random() > 0.6 ? x + random() * w * 0.7 : x;
    const to = random() > 0.6 ? from + (x + w - from) * (0.2 + random() * 0.6) : x + w;
    ctx.beginPath();
    for (let px = from; px <= to; px += 6) ctx.lineTo(px, around(px, fy + Math.sin(px * 0.02 + phase) * sway));
    ctx.stroke();
  }
  for (const { x: kx, y: ky, r } of knots) {
    for (let ring = 4; ring > 0; ring--) {
      ctx.fillStyle = `rgba(${58 + ring * 12},${26 + ring * 7},${8 + ring * 3},0.4)`;
      ctx.beginPath();
      ctx.ellipse(kx, ky, (r * 1.5 * ring) / 4, (r * ring) / 4, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Cracks from drying, at the ends.
  for (let i = 0; i < 3; i++) {
    const [left, cy, length] = [random() > 0.5, y + random() * h, w * (0.05 + random() * 0.14)];
    ctx.strokeStyle = 'rgba(38,16,4,0.65)';
    ctx.lineWidth = 0.8 + random();
    ctx.beginPath();
    ctx.moveTo(left ? x : x + w, cy);
    ctx.lineTo(left ? x + length : x + w - length, cy + (random() - 0.5) * 5);
    ctx.stroke();
  }
  ctx.restore();
}

function nail(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  // Rust that has run into the wood.
  const stain = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 3);
  stain.addColorStop(0, 'rgba(50,20,6,0.55)');
  stain.addColorStop(1, 'rgba(50,20,6,0)');
  ctx.fillStyle = stain;
  ctx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
  ctx.fillStyle = '#4d4347';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#a79c9c';
  ctx.beginPath();
  ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
}

let crate: Texture | null = null;

/**
 * Crate atlas. Left half: side planks (bottom) and the stencilled lid (top).
 * Right half: plain grain for the frame.
 */
export function crateTexture(): Texture {
  return (crate ??= canvasTexture(1024, (ctx, s) => {
    const random = grainSource(41);
    const h = s / 2;
    const tones = ['#c98a50', '#b97a42', '#d39a5f', '#ad7140'];
    const planks = (oy: number) => {
      for (let i = 0; i < 4; i++) {
        const [y, each] = [oy + (h / 4) * i, h / 4];
        board(ctx, 0, y, h, each, tones[(i + (oy ? 1 : 0)) % 4]!, random);
        // Worn, darker edges, and a deep gap to the next board.
        const edge = ctx.createLinearGradient(0, y, 0, y + each);
        edge.addColorStop(0, 'rgba(34,14,4,0.6)');
        edge.addColorStop(0.1, 'rgba(34,14,4,0)');
        edge.addColorStop(0.88, 'rgba(34,14,4,0)');
        edge.addColorStop(1, 'rgba(34,14,4,0.55)');
        ctx.fillStyle = edge;
        ctx.fillRect(0, y, h, each);
        ctx.fillStyle = '#1c0b03';
        ctx.fillRect(0, y, h, 5);
      }
    };
    planks(0);
    planks(h);
    for (let i = 0; i < 4; i++) for (const x of [0.2, 0.8]) for (const oy of [0, h]) nail(ctx, h * x, oy + (h / 4) * (i + 0.5), 5);
    for (let i = 0; i < 4; i++) board(ctx, h, (s / 4) * i, h, s / 4, ['#e0b57c', '#d6a86c'][i % 2]!, random);
  }));
}

/** A round inlay for a player's starting tile: the face of their character, or the game's emblem as long as there is none. */
export function spawnTexture(main: string, deep: string, face: CanvasImageSource | null): Texture {
  return canvasTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const m = s / 2;
    ctx.fillStyle = deep;
    ctx.beginPath();
    ctx.arc(m, m, s * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.arc(m, m, s * 0.41, 0, Math.PI * 2);
    ctx.fill();
    if (face) {
      ctx.fillStyle = '#fff0cc';
      ctx.beginPath();
      ctx.arc(m, m, s * 0.37, 0, Math.PI * 2);
      ctx.fill();
      // The shoulders end at the ring, the ears may reach over it.
      ctx.beginPath();
      ctx.arc(m, m, s * 0.37, 0, Math.PI);
      ctx.lineTo(0, 0);
      ctx.lineTo(s, 0);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(face, s * 0.1, s * 0.05, s * 0.8, s * 0.8);
      return;
    }
    ctx.strokeStyle = '#fff0cc';
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.arc(m, m, s * 0.36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fff0cc';
    traceBurst(ctx, m, m, s * 0.3);
    ctx.fill();
  });
}

/** Brass ring around a power-up pad. */
export function padTexture(): Texture {
  return canvasTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const m = s / 2;
    ctx.lineWidth = s * 0.055;
    ctx.strokeStyle = '#8a5a17';
    ctx.beginPath();
    ctx.arc(m, m + 2, s * 0.41, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = s * 0.04;
    ctx.strokeStyle = '#f2bd52';
    ctx.beginPath();
    ctx.arc(m, m, s * 0.41, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(242,189,82,0.9)';
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(m + Math.cos(angle) * s * 0.31, m + Math.sin(angle) * s * 0.31, s * (i % 3 === 0 ? 0.022 : 0.012), 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** White in the middle, fading to nothing. Used for every kind of glow. */
export function glowTexture(): Texture {
  return canvasTexture(128, (ctx, s) => {
    const gradient = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(0.6, 'rgba(255,255,255,0.13)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, s, s);
  });
}

/** A glow with an empty middle, for objects that a full glow would wash out. */
export function haloTexture(): Texture {
  return canvasTexture(128, (ctx, s) => {
    const gradient = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gradient.addColorStop(0.46, 'rgba(255,255,255,0)');
    gradient.addColorStop(0.6, 'rgba(255,255,255,0.62)');
    gradient.addColorStop(0.74, 'rgba(255,255,255,0.2)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, s, s);
  });
}
