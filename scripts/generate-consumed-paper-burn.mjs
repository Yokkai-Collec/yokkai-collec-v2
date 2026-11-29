import { fileURLToPath } from "node:url";
import sharp from "sharp";

const assets = new URL("../public/assets/card-effects/", import.meta.url);
const width = 160;
const height = 224;
// The CSS traverses one row every 640 ms, then advances to the next row.
const columns = 16;
const rows = 15;
const frames = columns * rows;
const atlasWidth = width * columns;
const atlasHeight = height * rows;
const scale = width / 192;
const cycle = Math.PI * 2;
const clamp = value => Math.max(0, Math.min(1, value));

const readAlpha = async name =>
  sharp(fileURLToPath(new URL(name, assets)))
    .resize(width, height)
    .ensureAlpha()
    .extractChannel("alpha")
    .raw()
    .toBuffer();

const [outline, paper] = await Promise.all([
  readAlpha("consumed-paper-cutout.webp"),
  readAlpha("consumed-paper.webp")
]);

const neighbours = [
  { dx: -1, dy: 0, cost: 1 },
  { dx: -1, dy: -1, cost: Math.SQRT2 },
  { dx: 0, dy: -1, cost: 1 },
  { dx: 1, dy: -1, cost: Math.SQRT2 }
];

function distanceFrom(isOrigin) {
  const distance = Float32Array.from({ length: width * height }, (_, index) =>
    isOrigin(index) ? 0 : width
  );
  for (const direction of [1, -1]) {
    for (
      let index = direction === 1 ? 0 : distance.length - 1;
      index >= 0 && index < distance.length;
      index += direction
    ) {
      if (distance[index] === 0) continue;
      const x = index % width;
      const y = Math.floor(index / width);
      for (const { dx, dy, cost } of neighbours) {
        const nx = x + dx * direction;
        const ny = y + dy * direction;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
          distance[index] = Math.min(
            distance[index],
            distance[ny * width + nx] + cost
          );
        }
      }
    }
  }
  return distance;
}

const outerDepth = distanceFrom(index => outline[index] < 128);

// The connected transparent middle defines where the parchment meets the art.
// Seeding it from the center excludes transparent pixels around the outer rim.
const opening = new Uint8Array(width * height);
const queue = [];
function visitOpening(x, y) {
  if (x < 0 || x >= width || y < 0 || y >= height) return;
  const index = y * width + x;
  if (opening[index] || outerDepth[index] <= 1 || paper[index] >= 38) return;
  opening[index] = 1;
  queue.push(index);
}

visitOpening(Math.floor(width / 2), Math.floor(height / 2));
for (let head = 0; head < queue.length; head++) {
  const x = queue[head] % width;
  const y = Math.floor(queue[head] / width);
  visitOpening(x - 1, y);
  visitOpening(x + 1, y);
  visitOpening(x, y - 1);
  visitOpening(x, y + 1);
}
if (queue.length < opening.length / 2) {
  throw new Error(
    "The paper texture must leave a clear center for the artwork."
  );
}
const innerDepth = distanceFrom(index => opening[index] === 1);
const artDepth = distanceFrom(index => opening[index] === 0);

// The four corner burns are deeper and brighter than the two side embers.
const hotSpots = [
  { x: 0.22, y: 0.055, width: 0.27, height: 0.11, phase: 0.92, depth: 6.1 },
  { x: 0.88, y: 0.06, width: 0.17, height: 0.14, phase: 0.65, depth: 5.6 },
  { x: 0.085, y: 0.925, width: 0.17, height: 0.14, phase: 0.41, depth: 6.4 },
  { x: 0.9, y: 0.94, width: 0.17, height: 0.14, phase: 0.18, depth: 6.8 },
  {
    x: 0.06,
    y: 0.47,
    width: 0.085,
    height: 0.15,
    phase: 0.28,
    depth: 2.65,
    glow: 0.54
  },
  {
    x: 0.94,
    y: 0.57,
    width: 0.085,
    height: 0.15,
    phase: 0.78,
    depth: 2.65,
    glow: 0.54
  }
];

const timeline = Array.from({ length: frames }, (_, frame) => {
  const time = frame / frames;
  const column = frame % columns;
  const row = Math.floor(frame / columns);
  return {
    time,
    offset: (row * height * atlasWidth + column * width) * 4,
    sources: hotSpots.map(spot => {
      const phase = cycle * (time + spot.phase);
      const strength = (0.5 + 0.5 * Math.sin(phase)) ** 2.4;
      return {
        burn: strength * spot.depth,
        glow: strength * (spot.glow ?? 1) * (0.82 + Math.cos(phase) * 0.18)
      };
    })
  };
});
const cutout = Buffer.alloc(atlasWidth * atlasHeight * 4);
const heat = Buffer.alloc(cutout.length);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const index = y * width + x;
    const depth = outerDepth[index] / scale;
    if (depth === 0) continue;
    const weights = hotSpots.map(spot => {
      const dx = (x / width - spot.x) / spot.width;
      const dy = (y / height - spot.y) / spot.height;
      return clamp(1 - dx * dx - dy * dy) ** 1.5;
    });
    const seam = opening[index]
      ? (artDepth[index] - 0.5) / scale
      : (0.5 - innerDepth[index]) / scale;
    const textureX = x / scale;
    const textureY = y / scale;
    const roughness =
      Math.sin(textureX * 0.67 + textureY * 0.51) * 0.46 +
      Math.sin(textureX * 1.9 - textureY * 0.81) * 0.32;
    for (const frame of timeline) {
      const offset = frame.offset + (y * atlasWidth + x) * 4;
      let burn = 0;
      let glow = 0;
      frame.sources.forEach((source, index) => {
        burn = Math.max(burn, weights[index] * source.burn);
        glow = Math.max(glow, weights[index] * source.glow);
      });
      // Open one notch to the outside so no strip of paper creates a second rim.
      const outerEdge = depth - 0.5;
      const approach = clamp(burn / 1.35);
      const advance = Math.max(0, burn - 1.35);
      const front =
        outerEdge * (1 - approach) +
        seam * approach -
        advance -
        roughness * approach;
      const exposed = Math.min(outerEdge, front);
      cutout[offset + 3] = Math.round(clamp(exposed * scale + 0.5) * 255);
      if (exposed <= 0 || seam <= 0 || approach < 1) continue;

      const flicker =
        0.76 +
        0.13 *
          Math.sin(textureX * 1.2 + textureY * 0.85 - 4 * cycle * frame.time) +
        0.11 *
          Math.sin(textureX * 0.56 - textureY * 1.31 + 3 * cycle * frame.time);
      const rim = Math.exp(-Math.pow((front - 1.55) / 0.9, 2));
      const halo = Math.exp(-Math.max(0, front) / 2.25);
      const flame =
        clamp(advance / 0.45) *
        clamp(glow * flicker * clamp(exposed) * (rim * 1.9 + halo * 0.38));
      const soot = clamp(burn / 3) * clamp(1 - Math.max(0, front) / 4) * 0.72;
      const opacity = flame + soot * (1 - flame);
      if (opacity < 0.012) continue;

      const hot = flame / opacity;
      heat[offset] = Math.round(28 + 227 * hot);
      heat[offset + 1] = Math.round(13 + (37 + 141 * flame) * hot);
      heat[offset + 2] = Math.round(8 + (5 + 59 * flame) * hot);
      heat[offset + 3] = Math.round(opacity * 255);
    }
  }
}

const raw = { width: atlasWidth, height: atlasHeight, channels: 4 };
await Promise.all([
  sharp(cutout, { raw })
    .webp({ lossless: true, effort: 6 })
    .toFile(fileURLToPath(new URL("consumed-paper-front-cutout.webp", assets))),
  sharp(heat, { raw })
    .webp({ quality: 85, alphaQuality: 100, effort: 6 })
    .toFile(fileURLToPath(new URL("consumed-paper-front-heat.webp", assets)))
]);
