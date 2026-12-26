import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SplitHandle } from '../SplitHandle';

const WINDOW_WIDTH = 1000;

// jsdom has no pointer capture, so the component's capture checks are stubbed here.
const capturedPointers = new Map<number, Element>();

const Harness = ({ onChange, value: initial = 40 }: { onChange?: (share: number) => void; value?: number }) => {
  const [share, setShare] = useState(initial);
  return (
    <SplitHandle
      label="Map width"
      max={60}
      min={25}
      onChange={(next) => {
        onChange?.(next);
        setShare(next);
      }}
      value={share}
    />
  );
};

const renderHandle = (onChange?: (share: number) => void, value = 40) => {
  render(<Harness onChange={onChange} value={value} />);
  return screen.getByRole('separator', { name: 'Map width' });
};

const drag = (handle: HTMLElement, from: number, to: number, pointerId = 1) => {
  fireEvent.pointerDown(handle, { button: 0, clientX: from, pointerId });
  fireEvent.pointerMove(handle, { clientX: to, pointerId });
};

describe('SplitHandle', () => {
  beforeEach(() => {
    Object.defineProperty(Element.prototype, 'setPointerCapture', {
      configurable: true,
      value(this: Element, pointerId: number) {
        capturedPointers.set(pointerId, this);
      },
    });
    Object.defineProperty(Element.prototype, 'hasPointerCapture', {
      configurable: true,
      value(this: Element, pointerId: number) {
        return capturedPointers.get(pointerId) === this;
      },
    });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: WINDOW_WIDTH });
  });

  afterEach(() => {
    capturedPointers.clear();
    Reflect.deleteProperty(Element.prototype, 'setPointerCapture');
    Reflect.deleteProperty(Element.prototype, 'hasPointerCapture');
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });

  it('reports the map share and its limits to a screen reader', () => {
    const handle = renderHandle(undefined, 39.7);

    expect(handle).toHaveAttribute('aria-orientation', 'vertical');
    expect(handle).toHaveAttribute('aria-valuemin', '25');
    expect(handle).toHaveAttribute('aria-valuemax', '60');
    expect(handle).toHaveAttribute('aria-valuenow', '40');
    expect(handle).toHaveAttribute('aria-valuetext', '40%');
    expect(handle).toHaveAttribute('tabindex', '0');
  });

  it('follows the pointer while it holds the capture, and only when the share changes', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange);

    drag(handle, 600, 700);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(30);

    fireEvent.pointerMove(handle, { clientX: 700, pointerId: 1 });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('clamps the share at both ends', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange);

    drag(handle, 600, 5000);
    expect(onChange).toHaveBeenLastCalledWith(25);

    fireEvent.pointerMove(handle, { clientX: -5000, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(60);
  });

  it('ignores moves without a capture, and a secondary button', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange);

    fireEvent.pointerMove(handle, { clientX: 700, pointerId: 1 });
    fireEvent.pointerDown(handle, { button: 2, clientX: 600, pointerId: 2 });
    fireEvent.pointerMove(handle, { clientX: 700, pointerId: 2 });

    expect(onChange).not.toHaveBeenCalled();
    expect(handle).not.toHaveFocus();
    expect(capturedPointers.size).toBe(0);
  });

  it('takes the capture and the focus on a primary press, without selecting text', () => {
    const handle = renderHandle();

    const notPrevented = fireEvent.pointerDown(handle, { button: 0, clientX: 600, pointerId: 7 });

    expect(notPrevented).toBe(false);
    expect(handle).toHaveFocus();
    expect(capturedPointers.get(7)).toBe(handle);
  });

  it('widens the map with ArrowLeft and narrows it with ArrowRight', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange);

    expect(fireEvent.keyDown(handle, { key: 'ArrowLeft' })).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(42);

    expect(fireEvent.keyDown(handle, { key: 'ArrowRight' })).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(40);
  });

  it('goes to the narrowest map with Home and the widest with End', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange);

    expect(fireEvent.keyDown(handle, { key: 'Home' })).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(25);

    expect(fireEvent.keyDown(handle, { key: 'End' })).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(60);
  });

  it('stops at the widest map', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange, 59);

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(60);

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('stops at the narrowest map', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange, 26);

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(25);

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('leaves every other key alone', () => {
    const onChange = vi.fn();
    const handle = renderHandle(onChange);

    for (const key of ['a', 'ArrowUp', 'ArrowDown', 'PageUp', 'Tab', ' ']) {
      expect(fireEvent.keyDown(handle, { key })).toBe(true);
    }
    expect(onChange).not.toHaveBeenCalled();
  });
});
