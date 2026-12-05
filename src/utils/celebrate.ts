import confetti from 'canvas-confetti';

// Brand + rainbow-timeline colors so a burst reads as "this trip", not generic party.
const BRAND_COLORS = ['#4a9e9e', '#6bb6d6', '#5b8c5a', '#10b981', '#f59e0b', '#0ea5e9'];

const prefersReducedMotion = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A quick, contained burst for finishing every activity at a single stop.
 * The toast carries the message; confetti is the pleasant surprise on top.
 */
export function celebrateStopComplete(): void {
  if (prefersReducedMotion()) return;

  confetti({
    particleCount: 90,
    spread: 72,
    startVelocity: 42,
    ticks: 160,
    gravity: 1.1,
    scalar: 0.9,
    origin: { y: 0.72 },
    colors: BRAND_COLORS,
    disableForReducedMotion: true,
  });
}

/**
 * A fuller, two-sided finale reserved for the whole trip being done.
 * Rarer than the stop burst, so it earns the extra flourish.
 */
export function celebrateTripComplete(): void {
  if (prefersReducedMotion()) return;

  const shared = {
    particleCount: 70,
    startVelocity: 50,
    ticks: 200,
    spread: 60,
    colors: BRAND_COLORS,
    disableForReducedMotion: true,
  } as const;

  confetti({ ...shared, angle: 60, origin: { x: 0, y: 0.75 } });
  confetti({ ...shared, angle: 120, origin: { x: 1, y: 0.75 } });
}

// The flight leaves as the check pop settles, just before the card starts to fade.
const LIFT_MS = 240;
const FLIGHT_MS = 440;
const FLIGHT_STEPS = 16;
const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

// A toss along a quadratic curve that rises above both ends, so the chip drops
// into the tab from above. It lifts, shrinks and rounds into the Journal's
// check node on the way, and melts into the count on arrival.
export function tickFlightKeyframes(dx: number, dy: number): Keyframe[] {
  const cx = dx * 0.25;
  const cy = Math.min(0, dy) - 110;
  return Array.from({ length: FLIGHT_STEPS + 1 }, (_, i) => {
    const t = i / FLIGHT_STEPS;
    const x = 2 * (1 - t) * t * cx + t * t * dx;
    const y = 2 * (1 - t) * t * cy + t * t * dy;
    const scale = t <= 0.15 ? lerp(1, 1.15, t / 0.15) : lerp(1.15, 0.5, (t - 0.15) / 0.85);
    const lifted = Math.min(1, t / 0.15) * (1 - t);
    return {
      transform: `translate(${x}px, ${y}px) scale(${scale})`,
      borderRadius: `${lerp(30, 50, Math.min(1, t / 0.6))}%`,
      boxShadow: `0 ${10 * lifted}px ${15 * lifted}px rgba(0, 0, 0, ${0.15 * lifted})`,
      opacity: Math.min(1, (1 - t) / 0.15),
    };
  });
}

// The tick's token: a copy of the filled checkbox lifts off the ticked card and
// arcs into the Journal tab. Returns false when it won't run (no Web Animations,
// reduced motion), so the caller shows the new count at once instead. The target
// is looked up at launch: an earlier landing may have remounted it.
export function flyTickToJournal(box: HTMLElement, getTarget: () => HTMLElement | null, onLand: () => void): boolean {
  if (typeof box.animate !== 'function' || prefersReducedMotion()) return false;

  window.setTimeout(() => {
    const target = getTarget();
    if (!(box.isConnected && target)) {
      onLand();
      return;
    }
    // Cloned now, not at the tap: by now the box has re-rendered filled.
    const chip = box.cloneNode(true) as HTMLElement;
    for (const node of [chip, ...chip.querySelectorAll<HTMLElement | SVGElement>('*')]) {
      node.style.animation = 'none';
    }
    const from = box.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const size = box.offsetWidth;
    chip.setAttribute('aria-hidden', 'true');
    Object.assign(chip.style, {
      position: 'fixed',
      left: `${from.left + from.width / 2 - size / 2}px`,
      top: `${from.top + from.height / 2 - size / 2}px`,
      margin: '0',
      pointerEvents: 'none',
      zIndex: '50',
    });
    document.body.append(chip);

    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const remove = () => chip.remove();
    chip
      .animate(tickFlightKeyframes(dx, dy), { duration: FLIGHT_MS, easing: 'cubic-bezier(0.5, 0, 0.5, 1)', fill: 'forwards' })
      .finished.then(remove, remove);
    // Lands as the chip reaches the count: the count-tick waits 80ms before it
    // rises, which is the chip's own melt, so the number comes up as it goes in.
    window.setTimeout(onLand, FLIGHT_MS - 80);
  }, LIFT_MS);
  return true;
}
