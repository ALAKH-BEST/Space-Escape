/**
 * The look of the space the ship flies through: stars in three depths, a distant planet, soft
 * clouds, streaks that show speed, and a red glow at the edges when something is about to hit.
 * The helpers that decide where things are and how strong they are take plain numbers so they can
 * be tested; the draw functions only paint. None of it touches the game's own random numbers, so
 * the seeded daily course is never affected.
 */

type Random = () => number;

export type Layer = 0 | 1 | 2;

export type DepthStar = {
  x: number;
  y: number;
  size: number;
  /** Pixels per 60Hz frame at rest. */
  speed: number;
  /** 0 far and faint, 1 middle, 2 near and bright. */
  layer: Layer;
  phase: number;
};

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const LAYER_SHAPES = [
  { share: 0.55, size: [0.5, 1], speed: [0.08, 0.18], alpha: 0.4 },
  { share: 0.3, size: [1, 1.6], speed: [0.25, 0.45], alpha: 0.65 },
  { share: 0.15, size: [1.6, 2.4], speed: [0.6, 1.0], alpha: 0.9 },
] as const;

/** Stars spread over three depths: many far, fewer near. Nearer ones are bigger, brighter and faster. */
export function makeDepthStars(count: number, width: number, height: number, random: Random = Math.random): DepthStar[] {
  const stars: DepthStar[] = [];
  LAYER_SHAPES.forEach((shape, layer) => {
    const inLayer = Math.round(count * shape.share);
    for (let i = 0; i < inLayer; i++) {
      stars.push({
        x: random() * width,
        y: random() * height,
        size: shape.size[0] + random() * (shape.size[1] - shape.size[0]),
        speed: shape.speed[0] + random() * (shape.speed[1] - shape.speed[0]),
        layer: layer as Layer,
        phase: random() * Math.PI * 2,
      });
    }
  });
  return stars;
}

/** How fast the game feels, from 0 at the start to 1 once the pace is at its fastest. */
export function paceFor(pacingScore: number) {
  return clamp(pacingScore / 1500, 0, 1);
}

/** Moves stars left, quicker as the pace rises, and brings the ones that leave back in on the right. */
export function stepDepthStars(stars: DepthStar[], width: number, frameScale: number, pace: number, worldSpeed = 1) {
  const boost = (1 + pace * 1.5) * worldSpeed;
  for (const star of stars) {
    star.x -= star.speed * boost * frameScale;
    if (star.x < 0) star.x += width;
  }
}

export function starAlpha(star: DepthStar, timestamp: number) {
  const twinkle = 0.8 + 0.2 * Math.sin(timestamp * 0.0016 + star.phase);
  return LAYER_SHAPES[star.layer].alpha * twinkle;
}

export type Streak = { x: number; y: number; length: number; speed: number; alpha: number };

const MAX_STREAKS = 16;

/**
 * Thin lines that rush past when the game is fast. `intensity` is 0 to 1; at 0 there are none and
 * the ones left fly off. `limit` lowers the cap on weaker devices.
 */
export function stepStreaks(
  streaks: Streak[],
  width: number,
  height: number,
  frameScale: number,
  intensity: number,
  random: Random = Math.random,
  limit = MAX_STREAKS,
) {
  for (let i = streaks.length - 1; i >= 0; i--) {
    streaks[i].x -= streaks[i].speed * frameScale;
    if (streaks[i].x + streaks[i].length < 0) streaks.splice(i, 1);
  }
  const cap = Math.round(limit * clamp(intensity, 0, 1));
  if (streaks.length < cap && random() < 0.35 * frameScale) {
    // Weighted towards the top and bottom edges so the middle, where you play, stays clear.
    const edge = random() < 0.5 ? random() * 0.28 : 1 - random() * 0.28;
    streaks.push({
      x: width + 20,
      y: edge * height,
      length: 40 + random() * 90 * intensity,
      speed: 14 + random() * 14 + intensity * 12,
      alpha: 0.12 + random() * 0.2 * intensity,
    });
  }
}

export type Planet = { x: number; y: number; radius: number; speed: number; ring: boolean };

export function makePlanet(width: number, height: number, random: Random = Math.random, onScreen = true): Planet {
  const radius = Math.max(40, Math.min(width, height) * (0.14 + random() * 0.1));
  return {
    x: onScreen ? width * (0.55 + random() * 0.3) : width + radius * 1.6,
    y: height * (0.18 + random() * 0.64),
    radius,
    speed: 0.035 + random() * 0.03,
    ring: random() < 0.4,
  };
}

/** A planet crawls left and, long after it has left the screen, a new one rises on the right. */
export function stepPlanet(planet: Planet, width: number, height: number, frameScale: number, worldSpeed = 1, random: Random = Math.random) {
  planet.x -= planet.speed * frameScale * worldSpeed;
  if (planet.x + planet.radius * 2 < 0) Object.assign(planet, makePlanet(width, height, random, false));
}

/**
 * How close the ship is to being hit, 0 (nothing near) to 1 (touching). Only obstacles that are
 * still ahead of the ship count; ones it has passed are no danger. `reach` is the gap, in pixels
 * between the two edges, at which the warning begins.
 */
export function dangerLevel(
  player: { x: number; y: number },
  playerSize: number,
  obstacles: ReadonlyArray<{ x: number; y: number; size: number }>,
  reach = 130,
) {
  let level = 0;
  for (const obstacle of obstacles) {
    if (obstacle.x < player.x - obstacle.size) continue;
    const gap = Math.hypot(obstacle.x - player.x, obstacle.y - player.y) - obstacle.size - playerSize;
    const closeness = clamp(1 - gap / reach, 0, 1);
    if (closeness > level) level = closeness;
  }
  return level * level;
}

/** Eases a shown level towards the real one: up quickly so a threat reads at once, down slowly so it doesn't flicker. */
export function easeLevel(current: number, target: number, frameScale: number) {
  const rate = target > current ? 0.3 : 0.05;
  return current + (target - current) * (1 - Math.pow(1 - rate, frameScale));
}

// --- drawing -------------------------------------------------------------------------------

export function drawDepthStars(ctx: CanvasRenderingContext2D, stars: DepthStar[], timestamp: number) {
  for (const star of stars) {
    ctx.fillStyle = `rgba(255, 255, 255, ${starAlpha(star, timestamp).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

const CLOUDS = [
  { x: 0.2, y: 0.3, size: 0.5, speed: 0.004, alpha: "26" },
  { x: 0.7, y: 0.7, size: 0.6, speed: 0.007, alpha: "20" },
  { x: 1.1, y: 0.45, size: 0.4, speed: 0.011, alpha: "1c" },
];

/** Large, soft clouds in the sector's colour, drifting at different speeds so they slide over each other. */
export function drawClouds(ctx: CanvasRenderingContext2D, width: number, height: number, color: string, timestamp: number, count = CLOUDS.length) {
  const span = width * 1.6;
  for (const cloud of CLOUDS.slice(0, count)) {
    const radius = Math.max(width, height) * cloud.size * 0.55;
    const x = ((cloud.x * width - timestamp * cloud.speed * width * 0.1) % span + span) % span - width * 0.3;
    const y = cloud.y * height + Math.sin(timestamp * 0.00012 + cloud.x * 9) * height * 0.03;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `${color}${cloud.alpha}`);
    gradient.addColorStop(1, `${color}00`);
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
}

export function drawPlanet(ctx: CanvasRenderingContext2D, planet: Planet, color: string, accent: string) {
  const { x, y, radius } = planet;
  ctx.save();
  if (planet.ring) {
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2, radius * 0.07);
    ctx.beginPath();
    ctx.ellipse(x, y, radius * 1.7, radius * 0.38, -0.35, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.5;
  const body = ctx.createRadialGradient(x - radius * 0.4, y - radius * 0.4, radius * 0.1, x, y, radius);
  body.addColorStop(0, accent);
  body.addColorStop(0.35, color);
  body.addColorStop(1, "#02040a");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawStreaks(ctx: CanvasRenderingContext2D, streaks: Streak[]) {
  ctx.lineWidth = 1;
  for (const streak of streaks) {
    ctx.strokeStyle = `rgba(255, 255, 255, ${streak.alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(streak.x, streak.y);
    ctx.lineTo(streak.x + streak.length, streak.y);
    ctx.stroke();
  }
}

let vignetteCache: { width: number; height: number; gradient: CanvasGradient } | null = null;

/** A red glow around the edges that grows as `level` (0 to 1) rises and beats faster the closer the threat. */
export function drawDangerVignette(ctx: CanvasRenderingContext2D, width: number, height: number, level: number, timestamp: number) {
  if (level < 0.02) return;
  if (!vignetteCache || vignetteCache.width !== width || vignetteCache.height !== height) {
    const gradient = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.hypot(width, height) * 0.55);
    gradient.addColorStop(0, "rgba(239, 68, 68, 0)");
    gradient.addColorStop(1, "rgba(239, 68, 68, 1)");
    vignetteCache = { width, height, gradient };
  }
  const beat = 0.8 + 0.2 * Math.sin(timestamp * (0.006 + level * 0.012));
  ctx.save();
  ctx.globalAlpha = clamp(level * 0.5 * beat, 0, 0.55);
  ctx.fillStyle = vignetteCache.gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
