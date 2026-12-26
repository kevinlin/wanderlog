/**
 * Cinematic camera choreography for hopping between trip stops.
 *
 * The math is pure and framework-free so it can be unit-tested; `flyCamera`
 * is the thin requestAnimationFrame wrapper that drives a real map. A hop
 * eases the centre from one stop to the next while briefly pulling the zoom
 * out at the midpoint — so a long leg shows the whole journey before settling,
 * a short leg stays a quick pan.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

// Standard ease-in-out cubic: accelerate away from the origin, decelerate into
// the destination — the natural "vehicle" feel for a travelling camera.
export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Euclidean distance in degrees. Good enough as a visual heuristic for how far
// a leg is; we don't need geodesic accuracy to decide how much to pull back.
export const legDistance = (from: LatLng, to: LatLng): number => Math.hypot(to.lat - from.lat, to.lng - from.lng);

// How many zoom levels to pull back at the midpoint. Near stops stay flat (a
// plain pan); long legs pull back a little so both ends come into frame —
// gentle on purpose, so even the longest leg only eases out ~2 levels.
export const hopArcDepth = (distance: number): number => clamp((distance - 0.2) * 1.6, 0, 2);

// Longer legs take a little longer, capped so the hop always feels quick.
export const hopDuration = (distance: number): number => clamp(520 + distance * 220, 520, 920);

/**
 * Camera state at eased progress `t` (0..1). `t` should already be eased.
 * The `sin(π·t)` term dips the zoom out at the midpoint and returns it,
 * layered on top of the linear start→end zoom interpolation.
 */
export const cameraAtProgress = (
  from: LatLng,
  to: LatLng,
  fromZoom: number,
  toZoom: number,
  arcDepth: number,
  t: number
): { center: LatLng; zoom: number } => ({
  center: {
    lat: from.lat + (to.lat - from.lat) * t,
    lng: from.lng + (to.lng - from.lng) * t,
  },
  zoom: fromZoom + (toZoom - fromZoom) * t - arcDepth * Math.sin(Math.PI * t),
});

const TILE_PX = 256;
const OVERVIEW_MARGIN_PX = 56;
const OVERVIEW_MAX_ZOOM = 12;

// Web Mercator: how far down the square world a latitude sits, 0 to 1.
const latToWorldY = (lat: number): number => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
const worldYToLat = (y: number): number => (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90;

// The camera that shows every point. fitBounds would do it, but only as a cut, and it never says where it will land.
// `labelPx` is room kept free on the right, for the name beside a pin.
export const overviewCamera = (
  points: LatLng[],
  width: number,
  height: number,
  { labelPx = 0, maxZoom = OVERVIEW_MAX_ZOOM }: { labelPx?: number; maxZoom?: number } = {}
): { center: LatLng; zoom: number } => {
  const spread = points.map((point) => point.lng);
  // Across the 180th meridian the short way round runs past 180.
  const isAcross = Math.max(...spread) - Math.min(...spread) > 180;
  const lngs = spread.map((lng) => (isAcross && lng < 0 ? lng + 360 : lng));
  const ys = points.map((point) => latToWorldY(point.lat));
  const [west, east, top, bottom] = [Math.min(...lngs), Math.max(...lngs), Math.min(...ys), Math.max(...ys)];
  const zoomFor = (px: number, span: number): number => Math.log2(Math.max(px - 2 * OVERVIEW_MARGIN_PX, 1) / (TILE_PX * span));
  const zoom = clamp(Math.min(zoomFor(width - labelPx, (east - west) / 360), zoomFor(height, bottom - top)), 0, maxZoom);
  const labelLng = ((labelPx / 2) * 360) / (TILE_PX * 2 ** zoom);
  return { center: { lat: worldYToLat((top + bottom) / 2), lng: (west + east) / 2 + labelLng }, zoom };
};

// Pulling back from a place: it glides across the window to its spot on the wider map.
// A straight move of the centre would throw it out of view before the zoom catches up.
export const pullBackCenter = (from: LatLng, to: LatLng, zoom: number, toZoom: number, e: number): LatLng => {
  const share = e * 2 ** (toZoom - zoom);
  return { lat: from.lat + (to.lat - from.lat) * share, lng: from.lng + (to.lng - from.lng) * share };
};

// The same for either direction: zooming in is the pull-back played backwards.
export const glideCenter = (from: LatLng, to: LatLng, fromZoom: number, toZoom: number, zoom: number, e: number): LatLng =>
  toZoom < fromZoom ? pullBackCenter(from, to, zoom, toZoom, e) : pullBackCenter(to, from, zoom, fromZoom, 1 - e);

// The point a share `t` (0..1) of the way along a path, and the path up to it.
export const pathUpTo = (path: LatLng[], t: number): LatLng[] => {
  const lengths = path.slice(1).map((point, i) => legDistance(path[i], point));
  let left = lengths.reduce((sum, length) => sum + length, 0) * t;
  const walked = [path[0]];
  for (const [i, length] of lengths.entries()) {
    if (left < length) {
      const share = left / length;
      const [a, b] = [path[i], path[i + 1]];
      walked.push({ lat: a.lat + (b.lat - a.lat) * share, lng: a.lng + (b.lng - a.lng) * share });
      break;
    }
    walked.push(path[i + 1]);
    left -= length;
  }
  return walked;
};

export interface FlyCameraOptions {
  // Both default to what the distance asks for.
  arcDepth?: number;
  duration?: number;
  from: LatLng;
  fromZoom: number;
  onDone?: () => void;
  /** Called every frame with the camera state and eased progress `e` (0..1). */
  onFrame: (center: LatLng, zoom: number, e: number) => void;
  to: LatLng;
  toZoom: number;
}

/** Drives a hop over rAF. Returns a cancel function (safe to call any time). */
export function flyCamera({
  from,
  to,
  fromZoom,
  toZoom,
  onFrame,
  onDone,
  arcDepth = hopArcDepth(legDistance(from, to)),
  duration = hopDuration(legDistance(from, to)),
}: FlyCameraOptions): () => void {
  let raf = 0;
  let startTs = 0;
  let cancelled = false;

  const step = (ts: number) => {
    if (cancelled) return;
    if (!startTs) startTs = ts;
    const raw = clamp((ts - startTs) / duration, 0, 1);
    const e = easeInOutCubic(raw);
    const { center, zoom } = cameraAtProgress(from, to, fromZoom, toZoom, arcDepth, e);
    onFrame(center, zoom, e);
    if (raw < 1) {
      raf = requestAnimationFrame(step);
    } else {
      onDone?.();
    }
  };

  raf = requestAnimationFrame(step);

  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
  };
}
