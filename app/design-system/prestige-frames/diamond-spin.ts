// A 45° turn of an octagonal gem loops seamlessly. Project the four visible
// faces into a sprite once so the preview needs no per-frame JavaScript.
const steps = 20;
const turn = Math.PI / 4;

function frame(index: number) {
  const x = (side: number) =>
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
  return `<g transform="translate(24 ${40 * index})">${faces.join("")}</g>`;
}

const sprite = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 ${40 * (steps + 1)}">
  <defs>
    <linearGradient id="crown" x2=".8" y2=".5">
      <stop stop-color="#347de8"/><stop offset=".45" stop-color="#eaffff"/><stop offset="1" stop-color="#6845df"/>
    </linearGradient>
    <linearGradient id="ice" x2=".85" y2=".45">
      <stop stop-color="#2630bb"/><stop offset=".4" stop-color="#29aaff"/><stop offset=".6" stop-color="#68eaff"/><stop offset="1" stop-color="#4225b1"/>
    </linearGradient>
  </defs>
  <g stroke="#efffff" stroke-width=".8" stroke-linejoin="round">
    ${Array.from({ length: steps + 1 }, (_, i) => frame(i)).join("")}
  </g>
</svg>`;

export const diamondSpin = {
  "--gem-strip": `url("data:image/svg+xml,${encodeURIComponent(sprite)}")`,
  "--gem-steps": steps
} as React.CSSProperties;
