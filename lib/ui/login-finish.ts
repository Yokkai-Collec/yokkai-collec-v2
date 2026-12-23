// Drawing coordinates follow the 5:7 card interior. Only loaded by visible finishes.
type Brush = CanvasRenderingContext2D;
type Shard = [Path2D, number, number, number, number, number];
const W = 300,
  H = 420,
  { sin, cos, abs, pow } = Math,
  tau = Math.PI * 2;
function seed(n: number) {
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function circle(c: Brush, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
}
function gradient(
  c: Brush,
  x: number,
  y: number,
  xx: number,
  yy: number,
  colors: string[]
) {
  const l = c.createLinearGradient(x, y, xx, yy);
  colors.forEach((v, i) => l.addColorStop(i / (colors.length - 1), v));
  return l;
}
const fore = new Path2D(
  "M0 0 C8 -18 26 -41 44 -42 C52 -40 47 -18 42 -11 C34 1 17 2 0 0Z"
);
const hind = new Path2D(
  "M0 1 Q26 -7 33 -1 C41 6 36 14 29 18 Q24 26 18 24 Q9 31 5 19 Z"
);
const shards = (() => {
  const r = seed(560),
    rows: number[][][] = [],
    result: Shard[] = [];
  for (let j = 0; j < 20; j++) {
    const row: number[][] = [];
    for (let i = 0; i < 15; i++)
      row.push([(i - 1) * 25 + r() * 22 - 10, (j - 1) * 25 + r() * 23 - 10]);
    rows.push(row);
  }
  for (let j = 0; j < 19; j++)
    for (let i = 0; i < 14; i++) {
      const a = rows[j][i],
        b = rows[j][i + 1],
        d = rows[j + 1][i],
        e = rows[j + 1][i + 1];
      for (const [x, y, z] of r() > 0.5
        ? [
            [a, b, e],
            [a, e, d]
          ]
        : [
            [a, b, d],
            [d, e, b]
          ]) {
        const p = new Path2D();
        p.moveTo(x[0], x[1]);
        p.lineTo(y[0], y[1]);
        p.lineTo(z[0], z[1]);
        p.closePath();
        result.push([p, x[0], x[1], r(), r(), r()]);
      }
    }
  return result;
})();
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const colour = (a: number[], b: number[], f: number) =>
  "rgb(" + a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",") + ")";

function pixels(img: HTMLImageElement | null) {
  if (!img?.naturalWidth) return null;
  const buf = document.createElement("canvas");
  buf.width = 30;
  buf.height = 42;
  const ctx = buf.getContext("2d");
  if (!ctx) return null;
  try {
    const scale = Math.max(30 / img.naturalWidth, 42 / img.naturalHeight);
    const w = img.naturalWidth * scale,
      h = img.naturalHeight * scale;
    ctx.drawImage(img, (30 - w) * 0.5, (42 - h) * 0.5, w, h);
    return ctx.getImageData(0, 0, 30, 42).data;
  } catch {
    return null;
  } // Cross-origin artwork without CORS keeps the neutral palette.
}
function profile(img: HTMLImageElement | null, opal: boolean) {
  const grid = pixels(img) ?? new Uint8ClampedArray(30 * 42 * 4).fill(106);
  const lum: number[] = [];
  const sum = [0, 0, 0];
  let total = 0;
  for (let k = 0; k < grid.length; k += 4) {
    const rgb = [grid[k], grid[k + 1], grid[k + 2]];
    const l = (0.22 * rgb[0] + 0.68 * rgb[1] + 0.1 * rgb[2]) / 255;
    lum.push(l);
    const weight =
      (Math.max(...rgb) - Math.min(...rgb)) ** 2 * (1 - abs(l - 0.5));
    rgb.forEach((v, j) => (sum[j] += weight * v));
    total += weight;
  }
  const mix =
    total === 0
      ? [57, 92, 156]
      : sum.map(x => Math.round(x / Math.max(1, total)));
  function brightness(x: number, y: number) {
    let n = 0,
      v = 0;
    for (
      let i = Math.max(0, Math.floor(x / 10) - 3);
      i < Math.min(30, Math.floor(x / 10) + 4);
      i++
    )
      for (
        let j = Math.max(0, Math.floor(y / 10) - 3);
        j < Math.min(42, Math.floor(y / 10) + 4);
        j++
      ) {
        n++;
        v += lum[j * 30 + i];
      }
    return v / n;
  }
  const borders = opal
    ? shards
        .map(([path, x, y, a, b, d]) => {
          const xx = x + 10,
            yy = y + 10,
            side = clamp((abs(xx - 150) - 65 + 24 * a) / 82),
            base = clamp((yy - 234 + 28 * b) / 93);
          const strength = Math.max(side ** 1.25, base ** 1.7 * 0.77);
          if (strength < 0.045 || y < 30 || y > 358) return;
          const l = brightness(xx, yy),
            lit = l > 0.62,
            blue = lit ? [86, 133, 204] : [145, 217, 248],
            violet = lit ? [124, 81, 172] : [212, 172, 255],
            pearl = lit ? [66, 145, 145] : [255, 226, 194];
          return {
            path,
            x,
            y,
            a,
            b,
            d,
            strength,
            lit,
            col: colour([blue, violet, pearl][Math.floor(b * 3)], mix, 0.25),
            tone: l
          };
        })
        .filter(f => f !== undefined)
    : [];
  return { mix, brightness, borders };
}
type Palette = ReturnType<typeof profile>;
function quietWing(
  c: Brush,
  p: Palette,
  x: number,
  y: number,
  z: number,
  angle: number,
  t: number
) {
  const bright = p.brightness(x, y),
    pale = bright > 0.59;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(z, z);
  const flap = 0.53 + 0.47 * (0.5 + 0.5 * cos(t * 2.35 + 0.3 * sin(t))) ** 0.62;
  const edge = colour([11, 41, 97], p.mix, 0.24),
    mid = colour([32, 167, 255], p.mix, 0.18),
    top = colour([115, 244, 255], p.mix, 0.12);
  c.globalAlpha = 0.88;
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side * (flap + (side === 1 ? 0.06 : 0)), 1);
    for (const wing of [hind, fore]) {
      c.fillStyle = gradient(c, 1, 6, 46, -24, [edge, mid, top, mid, edge]);
      c.fill(wing);
      c.strokeStyle = pale ? "#253356" : "#bbebff";
      c.lineWidth = 2.1;
      c.stroke(wing);
      c.save();
      c.clip(wing);
      c.strokeStyle = "#112956a9";
      c.lineWidth = 1.5;
      for (let i = -4; i <= 4; i++) {
        c.beginPath();
        c.moveTo(0, 1);
        c.quadraticCurveTo(14, -4 + i * 3, 45 - abs(i), i * 12);
        c.stroke();
      }
      c.restore();
    }
    for (const [u, v] of [
      [43, -34],
      [41, -26],
      [38, -14],
      [33, -8],
      [29, 11],
      [17, 19]
    ]) {
      circle(c, u, v, 1.9);
      c.fillStyle = "#edffff";
      c.fill();
    }
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(3, -16, 10, -20);
    c.strokeStyle = pale ? edge : top;
    c.lineWidth = 1.3;
    c.stroke();
    c.restore();
  }
  c.beginPath();
  c.ellipse(0, 1, 2.4, 14, 0, 0, tau);
  c.fillStyle = "#172139";
  c.fill();
  c.restore();
}
function softMorpho(c: Brush, t: number, p: Palette) {
  quietWing(
    c,
    p,
    43 + 6 * sin(t * 0.71),
    276 + 10 * cos(t * 0.85) + 3 * sin(t * 1.35),
    0.69,
    -0.38 + 0.15 * sin(t * 0.73),
    t
  );
  quietWing(
    c,
    p,
    266 + 4 * cos(0.82 * t),
    222 + 9 * sin(0.66 * t),
    0.47,
    0.56 + 0.17 * cos(0.85 * t),
    t + 0.95
  );
}
function softOpal(c: Brush, t: number, p: Palette) {
  const beam = 140 + 216 * sin(t * 0.57);
  for (const { path, x, y, a, b, d, strength, lit, col, tone } of p.borders) {
    const shine = pow(
      0.5 + 0.5 * cos((x + 0.41 * y - beam - 86) * 0.025 + a * 2.2),
      5
    );
    c.globalAlpha =
      strength * (0.1 + 0.11 * d + 0.45 * shine) * (0.83 + tone * 0.37);
    c.fillStyle =
      shine > 0.65 && !lit ? colour([111, 217, 255], [234, 159, 255], b) : col;
    c.fill(path);
    if (b > 0.38) {
      c.strokeStyle = lit ? "#565197" : "#defaff";
      c.globalAlpha = strength * (0.11 + 0.42 * shine);
      c.lineWidth = 0.95;
      c.stroke(path);
    }
    if (shine > 0.72 && d > 0.45) {
      c.globalAlpha = (shine - 0.72) * strength * 0.96;
      c.fillStyle = lit ? "#546691" : "#fff";
      c.fill(path);
    }
  }
}

export function createFinish(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement | null,
  butterfly: boolean,
  opal: boolean
) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const palette = profile(img, opal);
  const phase =
    Array.from(img?.currentSrc || img?.src || "").reduce(
      (n, ch) => (n * 31 + ch.charCodeAt(0)) % 629,
      0
    ) / 100;
  return (t: number) => {
    c.clearRect(0, 0, W, H);
    if (opal) softOpal(c, t + phase, palette);
    if (butterfly) softMorpho(c, t + phase, palette);
  };
}
