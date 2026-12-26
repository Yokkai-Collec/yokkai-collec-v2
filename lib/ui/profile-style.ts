import { readableNameColor } from "@/lib/ui/name-contrast";
import type { CSSProperties } from "react";

// The UI supplies the base type size. Match the optical height and density
// of each face relative to Sora, without scaling the row or its badges.
export const NAME_FONTS = [
  {
    id: "modern",
    label: "Modern",
    family: "var(--font-sora), sans-serif",
    weight: 600,
    scale: 1,
    tracking: "normal"
  },
  {
    id: "classic",
    label: "Classic",
    family: "var(--font-cinzel), Georgia, serif",
    weight: 700,
    scale: 1,
    tracking: "normal"
  },
  {
    id: "mono",
    label: "Mono",
    family: '"IBM Plex Mono", Consolas, monospace',
    weight: 600,
    scale: 1.03,
    tracking: "normal"
  },
  {
    id: "bold",
    label: "Bold",
    family: '"Anton", Impact, sans-serif',
    weight: 400,
    scale: 0.9,
    tracking: "0.035em"
  },
  {
    id: "editorial",
    label: "Editorial",
    family: '"Fraunces", Georgia, serif',
    weight: 700,
    scale: 1.04,
    tracking: "normal"
  },
  {
    id: "script",
    label: "Script",
    family: '"Kalam", "Segoe Script", cursive',
    weight: 700,
    scale: 1.06,
    tracking: "normal"
  },
  {
    id: "arcade",
    label: "Arcade",
    family: '"Press Start 2P", monospace',
    weight: 400,
    scale: 0.79,
    tracking: "normal"
  },
  {
    id: "comic",
    label: "Manga",
    family: '"Bangers", Impact, sans-serif',
    weight: 400,
    scale: 1.08,
    tracking: "0.045em"
  },
  {
    id: "gothic",
    label: "Gothic",
    family: '"UnifrakturCook", Georgia, serif',
    weight: 700,
    scale: 1.09,
    tracking: "0.025em"
  },
  {
    id: "signature",
    label: "Signature",
    family: '"Dancing Script", cursive',
    weight: 600,
    scale: 1.14,
    tracking: "normal"
  },
  {
    id: "retro",
    label: "Retro",
    family: '"Pacifico", cursive',
    weight: 400,
    scale: 0.99,
    tracking: "normal"
  },
  {
    id: "tech",
    label: "Futuristic",
    family: '"Orbitron", sans-serif',
    weight: 700,
    scale: 0.96,
    tracking: "normal"
  },
  {
    id: "condensed",
    label: "Esports",
    family: '"Rajdhani", sans-serif',
    weight: 600,
    scale: 1.14,
    tracking: "0.01em"
  },
  {
    id: "stencil",
    label: "Stencil",
    family: '"Black Ops One", Impact, sans-serif',
    weight: 400,
    scale: 1.04,
    tracking: "0.01em"
  }
] as const;
export const NAME_EFFECTS = [
  { id: "solid", label: "Solid" },
  { id: "gradient", label: "Gradient" },
  { id: "neon", label: "Neon" },
  { id: "outline", label: "Outline" },
  { id: "pop", label: "Pop" },
  { id: "shimmer", label: "Shimmer" },
  { id: "prism", label: "Prism" },
  { id: "aurora", label: "Aurora" },
  { id: "chrome", label: "Chrome" },
  { id: "fire", label: "Fire" },
  { id: "frost", label: "Frost" },
  { id: "hologram", label: "Hologram" },
  { id: "glitch", label: "Glitch" },
  { id: "pulse", label: "Pulse" }
] as const;
export const NAME_COLORS = [
  { label: "Lavender", value: "#b69aff" },
  { label: "Rose", value: "#ff83bc" },
  { label: "Mint", value: "#75e5bd" },
  { label: "Sky", value: "#7ac9ff" },
  { label: "Gold", value: "#f3cb78" },
  { label: "Peach", value: "#ffb08d" },
  { label: "Pearl", value: "#eeebff" }
] as const;
export const STYLE_BADGES = [
  { id: "comet", label: "Comet", color: "#f3cb78" },
  { id: "bloom", label: "Bloom", color: "#ff83bc" },
  { id: "crystal", label: "Crystal", color: "#9ccaff" },
  { id: "orbit", label: "Orbit", color: "#b69aff" },
  { id: "flame", label: "Flame", color: "#ffb08d" },
  { id: "moon", label: "Moon", color: "#75e5bd" },
  { id: "crown", label: "Crown", color: "#f6ce72" },
  { id: "bolt", label: "Lightning", color: "#bca5ff" },
  { id: "heart", label: "Heart", color: "#ff7fa7" },
  { id: "swords", label: "Swords", color: "#b8d6ef" },
  { id: "gamepad", label: "Gamepad", color: "#91d8c4" },
  { id: "cat", label: "Cat", color: "#ffc496" },
  { id: "ghost", label: "Ghost", color: "#c6baff" },
  { id: "butterfly", label: "Butterfly", color: "#e9a6ef" }
] as const;
export type StyleBadge = (typeof STYLE_BADGES)[number]["id"];
// The existing lunar slot now displays Black hole. No saved profile needs rewriting.
export const AVATAR_FRAMES = [
  { id: "none", category: "all", isNew: false },
  { id: "inferno", category: "fantasy", isNew: true },
  { id: "angel", category: "pop", isNew: true },
  { id: "snowfall", category: "pop", isNew: true },
  { id: "darkmoon", category: "cosmos", isNew: true },
  { id: "nether", category: "fantasy", isNew: true },
  { id: "ink", category: "fantasy", isNew: true },
  { id: "scarlet", category: "fantasy", isNew: true },
  { id: "noir", category: "fantasy", isNew: true },
  { id: "lunar", category: "cosmos", isNew: true },
  { id: "koi", category: "nature", isNew: true },
  { id: "phoenix", category: "fantasy", isNew: true },
  { id: "tempest", category: "nature", isNew: true },
  { id: "aurora", category: "cosmos", isNew: true },
  { id: "wisteria", category: "nature", isNew: true },
  { id: "spirits", category: "pop", isNew: true },
  { id: "clockwork", category: "fantasy", isNew: true },
  { id: "lava", category: "nature", isNew: true },
  { id: "enchanted", category: "fantasy", isNew: true },
  { id: "serpent", category: "fantasy", isNew: true },
  { id: "comets", category: "cosmos", isNew: true },
  { id: "frost", category: "nature", isNew: true },
  { id: "flame", category: "nature", isNew: false },
  { id: "ocean", category: "nature", isNew: false },
  { id: "dragon", category: "fantasy", isNew: false },
  { id: "shadow", category: "cosmos", isNew: false },
  { id: "bloodmoon", category: "cosmos", isNew: false },
  { id: "rage", category: "pop", isNew: false },
  { id: "cat", category: "pop", isNew: false },
  { id: "bloom", category: "nature", isNew: false },
  { id: "fox", category: "pop", isNew: false },
  { id: "wings", category: "fantasy", isNew: false },
  { id: "sakura", category: "nature", isNew: false },
  { id: "pixel", category: "pop", isNew: false },
  { id: "electric", category: "pop", isNew: false },
  { id: "crystal", category: "fantasy", isNew: false },
  { id: "royal", category: "fantasy", isNew: false },
  { id: "orbit", category: "cosmos", isNew: false },
  { id: "roses", category: "nature", isNew: false }
] as const;
export type AvatarFrame = (typeof AVATAR_FRAMES)[number]["id"];
export type ProfileStyle = {
  font: (typeof NAME_FONTS)[number]["id"];
  effect: (typeof NAME_EFFECTS)[number]["id"];
  color: string;
  secondary: string;
  badges: StyleBadge[];
  theme?: "default" | "amethyst" | "midnight" | "rose" | "ocean";
  avatarFrame?: AvatarFrame;
  showcaseEffect?: "none" | "glow" | "sparkle" | "prism";
  showcaseColor?: string;
  showcaseScene?:
    | "velvet"
    // Legacy starry sky value; normalized to velvet and no longer selectable.
    | "stars"
    | "cyber"
    // Legacy storage value reused by the VHS / CRT replacement scene.
    | "cosmos"
    | "sakura"
    // Legacy saved values are normalized to the two scenes above.
    | "marble"
    | "lightning"
    | "flames"
    | "mist"
    | "aurora"
    | "embers"
    | "frost"
    | "feathers"
    | "vhs";
  showcaseLayout?: "row" | "fan" | "spotlight";
  showcaseIntensity?: number;
  showcaseTitle?: string;
  backgroundUrl?: string;
  cardBackUrl?: string;
};
export const DEFAULT_PROFILE_STYLE: ProfileStyle = {
  font: "classic",
  effect: "solid",
  color: "#eeebff",
  secondary: "#b69aff",
  badges: []
};
export function normalizeProfileStyle(input: ProfileStyle): ProfileStyle {
  const hex = (value: string, fallback: string) =>
    /^#[a-f\d]{6}$/i.test(value) ? value : fallback;
  // Retired lookalikes keep a similar appearance without remaining selectable.
  const fontId = ["rounded", "display"].includes(input.font)
    ? "modern"
    : input.font;
  const showcaseScene =
    input.showcaseScene === "marble"
      ? "cyber"
      : input.showcaseScene === "aurora"
        ? "feathers"
        : input.showcaseScene === "cosmos"
          ? "vhs"
          : input.showcaseScene === "stars"
            ? "velvet"
            : input.showcaseScene === "flames"
              ? "sakura"
              : input.showcaseScene;
  return {
    theme: ["default", "amethyst", "midnight", "rose", "ocean"].includes(
      input.theme ?? ""
    )
      ? input.theme
      : "default",
    avatarFrame: AVATAR_FRAMES.some(frame => frame.id === input.avatarFrame)
      ? input.avatarFrame
      : "none",
    showcaseEffect: ["none", "glow", "sparkle", "prism"].includes(
      input.showcaseEffect ?? ""
    )
      ? input.showcaseEffect
      : "none",
    ...(typeof input.showcaseColor === "string" &&
    /^#[a-f\d]{6}$/i.test(input.showcaseColor)
      ? { showcaseColor: input.showcaseColor }
      : {}),
    ...([
      "velvet",
      "cyber",
      "sakura",
      "lightning",
      "mist",
      "embers",
      "frost",
      "feathers",
      "vhs"
    ].includes(showcaseScene ?? "")
      ? { showcaseScene }
      : {}),
    ...(["row", "fan", "spotlight"].includes(input.showcaseLayout ?? "")
      ? { showcaseLayout: input.showcaseLayout }
      : {}),
    ...(Number.isInteger(input.showcaseIntensity) &&
    input.showcaseIntensity! >= 0 &&
    input.showcaseIntensity! <= 100
      ? { showcaseIntensity: input.showcaseIntensity }
      : {}),
    ...(typeof input.showcaseTitle === "string"
      ? {
          showcaseTitle: input.showcaseTitle
            .replace(/[\u0000-\u001f\u007f]/g, "")
            .trim()
            .slice(0, 60)
        }
      : {}),
    ...(safeStyleMedia(input.backgroundUrl)
      ? { backgroundUrl: input.backgroundUrl }
      : {}),
    ...(safeStyleMedia(input.cardBackUrl)
      ? { cardBackUrl: input.cardBackUrl }
      : {}),
    font: NAME_FONTS.some(font => font.id === fontId) ? fontId : "classic",
    effect: NAME_EFFECTS.some(effect => effect.id === input.effect)
      ? input.effect
      : "solid",
    color: hex(input.color, "#eeebff"),
    secondary: hex(input.secondary, "#b69aff"),
    badges: [...new Set(Array.isArray(input.badges) ? input.badges : [])]
      .filter(id => STYLE_BADGES.some(badge => badge.id === id))
      .slice(0, 3)
  };
}
export function nameFontVariables(font: (typeof NAME_FONTS)[number]) {
  return {
    "--name-font": font.family,
    "--name-weight": font.weight,
    "--name-scale": font.scale,
    "--name-tracking": font.tracking
  };
}
export function nameStyleVariables(style: ProfileStyle) {
  const safe = normalizeProfileStyle(style);
  const font = NAME_FONTS.find(font => font.id === safe.font)!;
  return {
    ...nameFontVariables(font),
    "--name-readable-color": readableNameColor(safe.color),
    "--name-readable-secondary": readableNameColor(safe.secondary),
    "--name-color": safe.color,
    "--name-secondary": safe.secondary
  };
}
export function profileThemeVariables(style: ProfileStyle) {
  const safe = normalizeProfileStyle(style);
  return {
    "--profile-theme-primary": safe.color,
    "--profile-theme-accent": safe.secondary
  };
}
export function showcaseColorVariables(
  style?: Pick<ProfileStyle, "showcaseColor">
) {
  const color = style?.showcaseColor;
  return typeof color === "string" && /^#[a-f\d]{6}$/i.test(color)
    ? { "--showcase-color": color }
    : {};
}
export function safeStyleMedia(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["127.0.0.1", "localhost"].includes(url.hostname))) &&
      url.pathname.startsWith("/storage/v1/object/public/avatars/")
    );
  } catch {
    return false;
  }
}
export function randomProfileStyle(random = Math.random): ProfileStyle {
  function pick<T>(values: readonly T[]) {
    return values[
      Math.min(
        values.length - 1,
        Math.max(0, Math.floor(random() * values.length))
      )
    ];
  }
  return {
    font: pick(NAME_FONTS).id,
    effect: pick(NAME_EFFECTS).id,
    color: pick(NAME_COLORS).value,
    secondary: pick(NAME_COLORS).value,
    badges: [pick(STYLE_BADGES).id]
  };
}

export const PROFILE_WIDGET_LABELS: Record<string, string> = {
  "ANIME/MANGA": "favoriteanimemanga",
  "VIDEO GAMES": "favoritegames",
  KPOP: "kpopgroups",
  FILM: "favoritemovies",
  SERIE: "favoriteseries",
  KDRAMA: "favoriteKdramas",
  COMICS: "favoritecomics",
  ARTIST: "favoriteartists",
  VOCALOID: "favoriteVocaloids",
  MANWHA: "favoritemanhwa",
  MANHWA: "favoritemanhwa",
  SPORT: "favoritesports",
  "DISNEY CHANNEL": "disneyChannel",
  MEME: "favoritememes",
  BRAINROT: "favoritebrainrot"
};

export function profileWidgetLabel(
  category: string,
  translate: (key: string) => string
) {
  return PROFILE_WIDGET_LABELS[category]
    ? translate(`profileUi.${PROFILE_WIDGET_LABELS[category]}`)
    : category;
}

export function tiltShowcaseCard(event: {
  currentTarget: HTMLElement;
  clientX: number;
  clientY: number;
  pointerType: string;
}) {
  if (
    event.pointerType !== "mouse" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const card = event.currentTarget,
    box = card.getBoundingClientRect();
  card.style.setProperty(
    "--showcase-tilt-x",
    `${((event.clientX - box.left) / box.width - 0.5) * 8}deg`
  );
  card.style.setProperty(
    "--showcase-tilt-y",
    `${(0.5 - (event.clientY - box.top) / box.height) * 8}deg`
  );
}
export function resetShowcaseCard(event: { currentTarget: HTMLElement }) {
  event.currentTarget.style.removeProperty("--showcase-tilt-x");
  event.currentTarget.style.removeProperty("--showcase-tilt-y");
}

export function showcaseCardPosition(index: number, count: number) {
  return {
    "--showcase-fan-angle": `${(index - (count - 1) / 2) * Math.min(4, 20 / Math.max(1, count))}deg`
  };
}

export function showcaseDesignAttributes(style?: Partial<ProfileStyle>) {
  return {
    "data-showcase-scene": style?.showcaseScene,
    "data-showcase-layout": style?.showcaseLayout,
    style: {
      "--showcase-intensity": (style?.showcaseIntensity ?? 60) / 100
    } as CSSProperties
  };
}

export function showcaseSelection<T extends { instanceId: string }>(
  cards: T[],
  ids: Iterable<string>
) {
  const copies = new Map(cards.map(card => [card.instanceId, card]));
  return Array.from(ids).flatMap(id =>
    copies.has(id) ? [copies.get(id)!] : []
  );
}

export function resetProfileAppearance(style: ProfileStyle): ProfileStyle {
  return {
    ...DEFAULT_PROFILE_STYLE,
    badges: [],
    ...Object.fromEntries(
      Object.entries(style).filter(([key]) => key.startsWith("showcase"))
    )
  };
}
export const PROFILE_CARD_IMAGE_SIZES =
  "(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 190px";

/** Keep native touch/keyboard scrolling and distinguish a drag from a card click. */
export function showcaseScrollRef(element: HTMLDivElement | null) {
  if (!element) return;
  let drag: { id: number; x: number; left: number; moved: boolean } | null =
    null;
  let suppressClick = false;
  const wheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.shiftKey) return;
    const delta =
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;
    const distance =
      delta *
      (event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? element.clientWidth
          : 1);
    const next = Math.max(
      0,
      Math.min(
        element.scrollWidth - element.clientWidth,
        element.scrollLeft + distance
      )
    );
    if (Math.abs(next - element.scrollLeft) < 0.5) return;
    event.preventDefault();
    element.scrollLeft = next;
  };
  const down = (event: PointerEvent) => {
    suppressClick = false;
    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      element.scrollWidth <= element.clientWidth
    )
      return;
    drag = {
      id: event.pointerId,
      x: event.clientX,
      left: element.scrollLeft,
      moved: false
    };
  };
  const move = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.moved && Math.abs(event.clientX - drag.x) < 6) return;
    drag.moved = true;
    suppressClick = true;
    element.dataset.dragging = "true";
    if (!element.hasPointerCapture(event.pointerId))
      element.setPointerCapture(event.pointerId);
    element.scrollLeft = drag.left - (event.clientX - drag.x);
    event.preventDefault();
  };
  const end = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    drag = null;
    delete element.dataset.dragging;
    if (element.hasPointerCapture(event.pointerId))
      element.releasePointerCapture(event.pointerId);
  };
  const click = (event: MouseEvent) => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  };
  const preventImageDrag = (event: DragEvent) => event.preventDefault();
  element.addEventListener("wheel", wheel, { passive: false });
  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  element.addEventListener("lostpointercapture", end);
  element.addEventListener("click", click, true);
  element.addEventListener("dragstart", preventImageDrag);
  return () => {
    element.removeEventListener("wheel", wheel);
    element.removeEventListener("pointerdown", down);
    element.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    element.removeEventListener("lostpointercapture", end);
    element.removeEventListener("click", click, true);
    element.removeEventListener("dragstart", preventImageDrag);
    delete element.dataset.dragging;
  };
}
