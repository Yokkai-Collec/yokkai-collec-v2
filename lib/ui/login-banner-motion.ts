import type { LoginBannerId } from "@/components/login-banner";
const { sin, cos, PI } = Math;
export function bannerPainter(c: CanvasRenderingContext2D, id: LoginBannerId) {
  let n = 782;
  function rand() {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  }
  const points = Array.from({ length: 200 }, () => [
    rand(),
    rand(),
    rand(),
    rand()
  ]);
  function glow(x: number, y: number, r: number, colour: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colour);
    g.addColorStop(1, colour.slice(0, 7) + "00");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  function gleam(x: number, y: number, l: number, col: string) {
    glow(x, y, l * 2, col + "77");
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(x, y - l);
    c.quadraticCurveTo(x + 0.5, y - 0.5, x + l * 1.25, y);
    c.quadraticCurveTo(x + 0.5, y + 0.5, x, y + l);
    c.quadraticCurveTo(x - 0.5, y + 0.5, x - l * 1.25, y);
    c.quadraticCurveTo(x - 0.5, y - 0.5, x, y - l);
    c.fill();
  }
  function water(t: number, red: boolean) {
    for (const [x, y, z, p] of points.slice(0, 85)) {
      const w = (red ? 165 : 120) * (x - 0.5) * 2;
      c.globalAlpha = 0.55 * (0.5 + 0.5 * cos(t * 2.7 + z * 28)) ** 2;
      c.fillStyle = red ? "#ff8b31" : "#bcf4ff";
      c.fillRect(
        770 + w + 5 * sin(t * 1.4 + p * 7),
        (red ? 326 : 366) + y * (red ? 72 : 31),
        z * 22,
        1 + p * 1.3
      );
    }
  }
  function stars(t: number) {
    c.globalCompositeOperation = "screen";
    for (const [x, y, z, p] of points) {
      const s = (0.5 + 0.5 * sin(p * 40 + t * (0.8 + z))) ** 3;
      if (y > 0.7 || (y > 0.5 && x > 0.55)) continue;
      c.globalAlpha = s;
      gleam(x * 1200, y * 400, 1 + z ** 6 * 5, "#c7fcff");
    }
    c.globalAlpha = 0.44 + 0.28 * sin(t * 1.7);
    glow(774, 139, 74, "#38dfffaa");
    gleam(774, 139, 13 + sin(t * 1.7) * 5, "#ffffff");
    const v = ((t + 1.3) % 7) / 1.9;
    if (v < 1) {
      const x = 694 - v * 441,
        y = 6 + v * 203,
        g = c.createLinearGradient(x, y, x + 170, y - 78);
      g.addColorStop(0, "#fafcff");
      g.addColorStop(1, "#73f4ff00");
      c.globalAlpha = sin(v * PI);
      c.strokeStyle = g;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 170, y - 78);
      c.stroke();
      gleam(x, y, 6, "#ddffff");
    }
    water(t, false);
  }
  function sun(t: number) {
    c.globalCompositeOperation = "screen";
    for (let i = 0; i < 6; i++) {
      c.save();
      c.translate(
        160 + 176 * i + 85 * sin(t * 0.24 + i),
        281 + 17 * cos(i + t * 0.36)
      );
      c.scale(1, 0.114);
      glow(0, 0, 220, "#ffd9b84b");
      c.restore();
    }
    for (const [x, y, z, p] of points.slice(0, 27)) {
      c.globalAlpha = 0.33 + 0.3 * cos(x * 13 + t);
      glow(
        (x * 1200 + t * 11) % 1210,
        301 - y * 219 + 17 * sin(t * 0.52 + z * 6),
        2 + p * 2,
        "#ffb94fee"
      );
    }
    water(t, true);
  }
  function rooftop(t: number) {
    c.globalCompositeOperation = "screen";
    const beacon = Math.max(0, cos(t * 3.1)) ** 12;
    c.globalAlpha = 0.12 + 0.83 * beacon;
    glow(787, 63, 8, "#ff7356ff");
    glow(787, 63, 2.1, "#ffedcbff");
    for (const [x, y, z, p] of points) {
      const v = ((y * 434 + t * (166 + 167 * z)) % 434) - 24;
      const u = x * 1220 - 10 - v * 0.037,
        len = 4 + 13 * z;
      c.strokeStyle = "#c2dafb";
      c.lineWidth = 0.55 + z * 0.55;
      c.globalAlpha = 0.045 + 0.17 * p;
      c.beginPath();
      c.moveTo(u, v);
      c.lineTo(u - 0.037 * len, v + len);
      c.stroke();
    }
    for (const [x, y, z, p] of points.slice(0, 33)) {
      const age = (t * (0.26 + p * 0.23) + z) % 1;
      if (age > 0.38) continue;
      const a = age / 0.38,
        u = 120 + x * 1040;
      c.globalAlpha = (1 - a) ** 2 * 0.56;
      c.strokeStyle = Math.abs(u - 787) < 42 ? "#ffc793" : "#acbfea";
      c.lineWidth = 0.88;
      c.beginPath();
      c.ellipse(u, 359 + y * 40, 1 + 22 * a, 0.5 + 3 * a, 0, 0, 2 * PI);
      c.stroke();
    }
    for (const [x, y, z, p] of points.slice(0, 26)) {
      c.globalAlpha = 0.38 * (0.5 + 0.5 * cos(t * 2.7 + z * 21)) ** 2;
      c.fillStyle = "#ffae68";
      c.fillRect(
        780 + (x - 0.5) * 37 + 3 * sin(t * 2 + p * 7),
        355 + 44 * y,
        3 + z * 13,
        1 + p * 1.1
      );
    }
  }

  const paint = { nebula: stars, ink_sun: sun, tokyo_rain: rooftop }[id];
  return (t: number) => {
    c.clearRect(0, 0, 1200, 400);
    c.save();
    paint(t);
    c.restore();
  };
}
