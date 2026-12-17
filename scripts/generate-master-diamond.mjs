import { writeFileSync } from "node:fs";

// A 45° turn of an octagonal gem loops seamlessly. Project the four visible
// faces once so the card needs no per-frame JavaScript.
const steps = 20;
const turn = Math.PI / 4;
const height = 40;
// Leave transparent space between frames. WebKit can paint beyond the
// viewBox when a small badge lands between device pixels.
const stride = height * 2;
const frames = Array.from({ length: steps }, (_, i) => i);

function frame(index) {
  const x = side =>
    Math.round(23 * Math.sin((side + index / steps - 2.5) * turn));
  const faces = [];
  for (let side = 0; side < 5; side++) {
    const a = x(side);
    const b = x(side + 1);
    if (b <= a) continue;
    const c = Math.round(a * 0.59);
    const d = Math.round(b * 0.59);
    const mid = (a + b) / 2;
    const glint = (0.25 + 0.75 * Math.exp(-(((mid + 6) / 8) ** 2))).toFixed(2);
    faces.push(
      `<path fill="url(#crown)" d="M${c} 2H${d}L${b} 14H${a}Z"/>`,
      `<path fill="#fff" opacity=".8" d="M${c} 2H${d}L${mid} 14Z"/>`,
      `<path fill="url(#ice)" d="M${a} 14H${b}L0 38Z"/>`,
      `<path fill="#fff" opacity="${glint}" d="M${a} 14H${mid}L0 38Z"/>`
    );
  }
  return `<g transform="translate(24 ${stride * index})">${faces.join("")}</g>`;
}

// Step in SVG units. WebKit rounds CSS sprite positions at fractional badge
// sizes, exposing part of the neighbouring frame on high-density screens.
const sprite = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 ${height}">
  <defs>
    <linearGradient id="crown" x2=".8" y2=".5">
      <stop stop-color="#347de8"/><stop offset=".45" stop-color="#eaffff"/><stop offset="1" stop-color="#6845df"/>
    </linearGradient>
    <linearGradient id="ice" x2=".85" y2=".45">
      <stop stop-color="#2630bb"/><stop offset=".4" stop-color="#29aaff"/><stop offset=".6" stop-color="#68eaff"/><stop offset="1" stop-color="#4225b1"/>
    </linearGradient>
  </defs>
  <g stroke="#efffff" stroke-width=".8" stroke-linejoin="round">
    <animateTransform attributeName="transform" type="translate" calcMode="discrete" dur="0.9s" repeatCount="indefinite" values="${frames.map(i => `0 ${-stride * i}`).join(";")}"/>
    ${frames.map(frame).join("\n    ")}
  </g>
</svg>`;

writeFileSync(
  new URL("../styles/master/spin.svg", import.meta.url),
  sprite + "\n"
);
