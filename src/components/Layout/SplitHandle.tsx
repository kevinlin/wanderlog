import type React from 'react';

interface SplitHandleProps {
  label: string;
  max: number;
  min: number;
  onChange: (share: number) => void;
  value: number;
}

const KEY_STEP = 2;

const clampShare = (share: number, min: number, max: number): number => Math.round(Math.min(max, Math.max(min, share)) * 10) / 10;

// The map is on the right, so its share is what lies right of the pointer.
const shareAt = (clientX: number, min: number, max: number): number =>
  clampShare(100 * (1 - clientX / document.documentElement.clientWidth), min, max);

export const SplitHandle: React.FC<SplitHandleProps> = ({ label, max, min, onChange, value }) => {
  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Capture keeps the drag alive over the map and past the window's edge, where this element is no longer under the pointer.
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.currentTarget.focus();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const share = shareAt(event.clientX, min, max);
    if (share !== value) onChange(share);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = value + KEY_STEP;
        break;
      case 'ArrowRight':
        next = value - KEY_STEP;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      default:
        return;
    }
    event.preventDefault();
    const share = clampShare(next, min, max);
    if (share !== value) onChange(share);
  };

  const percent = Math.round(value);

  return (
    // <hr> is a void element and cannot hold the line and the grip; this separator is a drag control, not a thematic break.
    // biome-ignore lint/a11y/useSemanticElements: a separator that must contain its line and grip
    <div
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemax={max}
      aria-valuemin={min}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%`}
      className="group fixed inset-y-0 right-(--map-width) z-20 hidden w-6 translate-x-1/2 cursor-col-resize touch-none items-center justify-center outline-hidden lg:flex"
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      role="separator"
      tabIndex={0}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-gray-900/10" />
      <span
        aria-hidden="true"
        className="relative h-12 w-1.5 rounded-full bg-gray-400 transition-colors group-hover:bg-alpine-teal-deep group-focus-visible:bg-alpine-teal-deep group-focus-visible:outline-2 group-focus-visible:outline-alpine-teal group-focus-visible:outline-offset-2 group-active:bg-alpine-teal-deep"
      />
    </div>
  );
};
