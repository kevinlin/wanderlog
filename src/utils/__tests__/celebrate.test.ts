import { describe, expect, it } from 'vitest';
import { tickFlightKeyframes } from '../celebrate';

const position = (frame: Keyframe) => {
  const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(String(frame.transform));
  return { x: Number(match?.[1]), y: Number(match?.[2]) };
};

describe('tickFlightKeyframes', () => {
  it('starts on the box and lands on the target, gone by the end', () => {
    const frames = tickFlightKeyframes(120, -300);
    expect(position(frames[0])).toEqual({ x: 0, y: 0 });
    expect(frames[0].opacity).toBe(1);
    expect(position(frames.at(-1) as Keyframe)).toEqual({ x: 120, y: -300 });
    expect(frames.at(-1)?.opacity).toBe(0);
    expect(frames.at(-1)?.borderRadius).toBe('50%');
  });

  it('rises above the target, so the check drops into the tab from above', () => {
    const highest = Math.min(...tickFlightKeyframes(120, -300).map((frame) => position(frame).y));
    expect(highest).toBeLessThan(-300);
  });
});
