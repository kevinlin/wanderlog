import { describe, expect, it } from 'vitest';
import {
  cameraAtProgress,
  easeInOutCubic,
  glideCenter,
  hopArcDepth,
  hopDuration,
  type LatLng,
  legDistance,
  overviewCamera,
  pathUpTo,
  pullBackCenter,
} from '../mapCamera';

describe('mapCamera', () => {
  describe('overviewCamera', () => {
    it('centres the trip and leaves a margin on the tighter side', () => {
      // 90 degrees wide is a quarter of the world: 256px at zoom 2, inside 368px less two 56px margins.
      const { center, zoom } = overviewCamera(
        [
          { lat: 0, lng: 0 },
          { lat: 0, lng: 90 },
        ],
        368,
        2000
      );
      expect(center.lng).toBe(45);
      expect(center.lat).toBeCloseTo(0, 6);
      expect(zoom).toBeCloseTo(2, 6);
    });

    it('stays at a town-wide view when the whole trip is one place', () => {
      expect(overviewCamera([{ lat: 30, lng: 104 }], 500, 900)).toEqual({ center: { lat: expect.closeTo(30, 6), lng: 104 }, zoom: 12 });
    });
  });

  describe('pullBackCenter', () => {
    it('starts on the place, ends on the overview, and keeps the place in view between', () => {
      const from = { lat: 0, lng: 0 };
      const to = { lat: 4, lng: 8 };
      expect(pullBackCenter(from, to, 14, 6, 0)).toEqual(from);
      expect(pullBackCenter(from, to, 6, 6, 1)).toEqual(to);
      // Halfway, four levels above the end: half the way on screen is a 32nd of it on the ground.
      expect(pullBackCenter(from, to, 10, 6, 0.5)).toEqual({ lat: 0.125, lng: 0.25 });
    });
  });

  // Where a point is in the window, in pixels from the top left.
  const onScreen = (point: LatLng, center: LatLng, zoom: number, width: number, height: number) => {
    const size = 256 * 2 ** zoom;
    const y = ({ lat }: LatLng) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
    return { x: width / 2 + ((point.lng - center.lng) / 360) * size, y: height / 2 + (y(point) - y(center)) * size };
  };
  const chongqing = { lat: 29.56, lng: 106.58 };
  const chengdu = { lat: 30.66, lng: 104.06 };

  describe('overviewCamera options', () => {
    it('takes the short way across the date line', () => {
      const { center, zoom } = overviewCamera(
        [
          { lat: -18, lng: 178 },
          { lat: -14, lng: -172 },
        ],
        576,
        900
      );
      expect(center.lng).toBeCloseTo(183);
      expect(zoom).toBeGreaterThan(4);
    });

    it('stops at the zoom it is given', () => {
      expect(overviewCamera([chongqing, { lat: 29.561, lng: 106.581 }], 576, 900, { maxZoom: 16 }).zoom).toBe(16);
    });

    it('keeps room for a label right of every point', () => {
      const points = [chongqing, chengdu, { lat: 31, lng: 103.6 }];
      const { center, zoom } = overviewCamera(points, 576, 900, { labelPx: 140, maxZoom: 16 });
      for (const point of points) {
        const { x, y } = onScreen(point, center, zoom, 576, 900);
        expect(x).toBeGreaterThanOrEqual(56 - 0.01);
        expect(x).toBeLessThanOrEqual(576 - 56 - 140 + 0.01);
        expect(y).toBeGreaterThanOrEqual(56 - 0.01);
        expect(y).toBeLessThanOrEqual(900 - 56 + 0.01);
      }
    });
  });

  describe('glideCenter', () => {
    const steps = Array.from({ length: 11 }, (_, i) => i / 10);
    const glide = (fromZoom: number, toZoom: number, t: number) => {
      const { zoom } = cameraAtProgress(chongqing, chengdu, fromZoom, toZoom, 0, t);
      return { center: glideCenter(chongqing, chengdu, fromZoom, toZoom, zoom, t), zoom };
    };

    it.each([
      [14, 7],
      [7, 14],
      [12, 12],
    ])('goes from one point to the other between zoom %i and %i', (fromZoom, toZoom) => {
      expect(glide(fromZoom, toZoom, 0).center.lng).toBeCloseTo(chongqing.lng);
      expect(glide(fromZoom, toZoom, 1).center.lng).toBeCloseTo(chengdu.lng);
      expect(glide(fromZoom, toZoom, 1).center.lat).toBeCloseTo(chengdu.lat);
    });

    it.each([
      ['the origin', 'out', 14, 7, chongqing],
      ['the destination', 'in', 7, 14, chengdu],
    ])('keeps %s in the window while it zooms %s', (_, __, fromZoom, toZoom, point) => {
      for (const t of steps) {
        const { center, zoom } = glide(fromZoom as number, toZoom as number, t);
        const { x, y } = onScreen(point as LatLng, center, zoom, 576, 900);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(576);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(900);
      }
    });
  });

  describe('pathUpTo', () => {
    const path = [
      { lat: 0, lng: 0 },
      { lat: 0, lng: 1 },
      { lat: 0, lng: 4 },
    ];
    it('walks the path by distance, not by point', () => {
      expect(pathUpTo(path, 0)).toEqual([path[0], path[0]]);
      expect(pathUpTo(path, 0.5)).toEqual([path[0], path[1], { lat: 0, lng: 2 }]);
      expect(pathUpTo(path, 1)).toEqual(path);
    });
  });

  describe('easeInOutCubic', () => {
    it('pins the endpoints and midpoint', () => {
      expect(easeInOutCubic(0)).toBe(0);
      expect(easeInOutCubic(1)).toBe(1);
      expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 5);
    });

    it('is symmetric about the midpoint', () => {
      expect(easeInOutCubic(0.25)).toBeCloseTo(1 - easeInOutCubic(0.75), 5);
    });
  });

  describe('legDistance', () => {
    it('measures euclidean degrees', () => {
      expect(legDistance({ lat: 0, lng: 0 }, { lat: 3, lng: 4 })).toBe(5);
    });
  });

  describe('hopArcDepth', () => {
    it('stays flat for a near hop', () => {
      expect(hopArcDepth(0.1)).toBe(0);
    });

    it('grows with distance and caps at 2', () => {
      expect(hopArcDepth(0.6)).toBeCloseTo(0.64, 2);
      expect(hopArcDepth(10)).toBe(2);
    });
  });

  describe('hopDuration', () => {
    it('floors at 520ms and caps at 920ms', () => {
      expect(hopDuration(0)).toBe(520);
      expect(hopDuration(100)).toBe(920);
    });
  });

  describe('cameraAtProgress', () => {
    const from = { lat: 0, lng: 0 };
    const to = { lat: 2, lng: 4 };

    it('sits at the start with no arc at t=0', () => {
      const { center, zoom } = cameraAtProgress(from, to, 7, 14, 3, 0);
      expect(center).toEqual({ lat: 0, lng: 0 });
      expect(zoom).toBe(7);
    });

    it('lands exactly on the destination at t=1', () => {
      const { center, zoom } = cameraAtProgress(from, to, 7, 14, 3, 1);
      expect(center).toEqual({ lat: 2, lng: 4 });
      expect(zoom).toBeCloseTo(14, 5);
    });

    it('dips the zoom out at the midpoint by the arc depth', () => {
      const arcDepth = 3;
      const { zoom } = cameraAtProgress(from, to, 14, 14, arcDepth, 0.5);
      // Linear zoom is flat at 14; the sin arc pulls it out by the full depth.
      expect(zoom).toBeCloseTo(14 - arcDepth, 5);
    });
  });
});
