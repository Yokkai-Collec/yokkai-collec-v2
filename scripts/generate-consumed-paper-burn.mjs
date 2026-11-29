import { fileURLToPath } from "node:url";
import sharp from "sharp";

const assets = new URL("../public/assets/card-effects/", import.meta.url);
const width = 192;
const height = 269;
const frames = 40;
const atlasWidth = width * frames;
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

// Uneven clusters rise and recede at different points of the paper.
const hotSpots = [
  { x: 0.12, y: 0.08, phase: 0.1, depth: 7.8 },
  { x: 0.94, y: 0.08, phase: 0.52, depth: 7.3 },
  { x: 0.04, y: 0.54, phase: 0.39, depth: 4.5 },
  { x: 0.96, y: 0.62, phase: 0.74, depth: 4.9 },
  { x: 0.06, y: 0.92, phase: 0.27, depth: 6.8 },
  { x: 0.91, y: 0.93, phase: 0.83, depth: 9 }
];

const cutout = Buffer.alloc(atlasWidth * height * 4);
const heat = Buffer.alloc(cutout.length);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const index = y * width + x;
    const depth = outerDepth[index];
    if (depth === 0) continue;
    const weights = hotSpots.map(spot =>
      Math.exp(
        -Math.pow((x / width - spot.x) / 0.16, 2) -
          Math.pow((y / height - spot.y) / 0.13, 2)
      )
    );
    const roughness =
      Math.sin(x * 0.67 + y * 0.51) * 0.46 +
      Math.sin(x * 1.9 - y * 0.81) * 0.32;
    for (let frame = 0; frame < frames; frame++) {
      const offset = (y * atlasWidth + frame * width + x) * 4;
      const time = frame / frames;
      let burn = 0;
      let glow = 0;
      hotSpots.forEach((spot, index) => {
        const phase = cycle * (time + spot.phase);
        const intensity = 0.5 + 0.5 * Math.sin(phase);
        const spread = weights[index] * Math.pow(intensity, 2.4);
        burn = Math.max(burn, spread * spot.depth);
        glow = Math.max(glow, spread * (0.82 + Math.cos(phase) * 0.18));
      });
      const exposed = depth - burn - roughness * clamp(burn) - 0.5;
      cutout[offset + 3] = Math.round(clamp(exposed + 0.5) * 255);
      if (exposed <= 0) continue;

      const flicker =
        0.76 +
        0.13 * Math.sin(x * 1.2 + y * 0.85 - 4 * cycle * time) +
        0.11 * Math.sin(x * 0.56 - y * 1.31 + 3 * cycle * time);
      const inset = innerDepth[index];
      const rim = Math.exp(-Math.pow((inset - 1.2 - glow * 0.6) / 1.05, 2));
      const halo = Math.exp(-inset / 1.85);
      const flame =
        inset > 0 && inset <= 5 && paper[index] >= 38
          ? clamp(glow * flicker * clamp(exposed) * (rim * 2.1 + halo * 0.3))
          : 0;
      const soot = clamp(burn / 3) * clamp(1 - exposed / 4) * 0.72;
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

const raw = { width: atlasWidth, height, channels: 4 };
await Promise.all([
  sharp(cutout, { raw })
    .webp({ lossless: true, effort: 6 })
    .toFile(fileURLToPath(new URL("consumed-paper-burn-cutout.webp", assets))),
  sharp(heat, { raw })
    .webp({ quality: 85, alphaQuality: 100, effort: 6 })
    .toFile(fileURLToPath(new URL("consumed-paper-inner-heat.webp", assets)))
]);
