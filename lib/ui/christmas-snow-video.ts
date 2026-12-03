export const CHRISTMAS_SNOW_VIDEO = "/assets/card-effects/christmas-snow.mp4";
export const CHRISTMAS_SNOW_POSTER =
  "/assets/card-effects/christmas-snow-still.webp";
export const SNOW_CANVAS_WIDTH = 180;
export const SNOW_CANVAS_HEIGHT = 252;

const CHRISTMAS_SNOW_PLAYBACK_RATE = 0.65;
const surfaces = new Set<CanvasRenderingContext2D>();
let video: HTMLVideoElement | undefined;
let frame = 0;
let lastDraw = -Infinity;

export function setChristmasSnowSpeed(video: HTMLVideoElement | null) {
  if (!video) return;
  video.defaultPlaybackRate = CHRISTMAS_SNOW_PLAYBACK_RATE;
  video.playbackRate = CHRISTMAS_SNOW_PLAYBACK_RATE;
}

function drawSnow(timestamp: number) {
  const source = video;
  if (!source || !surfaces.size) return;

  if (source.readyState >= 2 && timestamp - lastDraw >= 32) {
    lastDraw = timestamp;
    // Match object-fit: cover on the standalone shop preview.
    const scale = Math.max(
      SNOW_CANVAS_WIDTH / source.videoWidth,
      SNOW_CANVAS_HEIGHT / source.videoHeight
    );
    const width = SNOW_CANVAS_WIDTH / scale;
    const height = SNOW_CANVAS_HEIGHT / scale;
    for (const context of surfaces) {
      context.drawImage(
        source,
        (source.videoWidth - width) / 2,
        (source.videoHeight - height) / 2,
        width,
        height,
        0,
        0,
        SNOW_CANVAS_WIDTH,
        SNOW_CANVAS_HEIGHT
      );
    }
  }
  frame = requestAnimationFrame(drawSnow);
}

export function attachChristmasSnow(canvas: HTMLCanvasElement | null) {
  const context = canvas?.getContext("2d");
  if (!context) return;

  // Every visible card in the compatible grid uses the same decoded video.
  if (!video) {
    video = document.createElement("video");
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.src = CHRISTMAS_SNOW_VIDEO;
    setChristmasSnowSpeed(video);
  }
  surfaces.add(context);
  if (surfaces.size === 1) {
    void video.play().catch(() => {});
    frame = requestAnimationFrame(drawSnow);
  }
  return () => {
    surfaces.delete(context);
    if (surfaces.size === 0) {
      cancelAnimationFrame(frame);
      video?.pause();
    }
  };
}
