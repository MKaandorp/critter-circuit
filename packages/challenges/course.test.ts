import { describe, expect, it } from 'vitest';
import { measureCourse, normalizeWorld, worldPreset } from './index.ts';

const measure = (world: unknown) => measureCourse(normalizeWorld(world));
const at = (r: ReturnType<typeof measure>, x: number) => r.lane.find((p) => p.x === x)!;

describe('measureCourse', () => {
	it('measures steps without false ones at the seams', () => {
		const r = measure({
			obstacles: [{ type: 'steps', x: 1.5, count: 4, depth: 0.4, height: 0.05 }]
		});
		expect(r.steps.map((s) => s.rise)).toEqual([0.05, 0.05, 0.05, 0.05, -0.2]);
		expect(r.steps[0].x).toBeCloseTo(1.5, 1);
		expect(r.extent).toEqual([1.5, 3.1]);
		expect(r.highest).toBe(0.2);
	});

	it('measures slopes and gaps', () => {
		const r = measure({
			ground: { gaps: [[8, 8.5]] },
			obstacles: [{ type: 'ramp', x: 2, length: 4, rise: 0.4, top: 1 }]
		});
		expect(r.slopes).toHaveLength(1);
		expect(r.slopes[0].degrees).toBeCloseTo(5.7, 1);
		expect(r.slopes[0].to).toBeCloseTo(6, 1);
		expect(r.gaps).toHaveLength(1);
		expect(r.gaps[0].from).toBeCloseTo(8, 1);
		expect(r.gaps[0].to).toBeCloseTo(8.5, 1);
		expect(at(r, 7.5).height).toBe(0);
		expect(at(r, 8).height).toBe(-2);
		expect(r.steps.every((s) => s.rise < 0.5)).toBe(true);
	});

	it('measures headroom and walls', () => {
		const r = measure({
			obstacles: [
				{ type: 'box', pos: [3, 0.6, 0], size: [1, 0.2, 2] },
				{ type: 'box', pos: [3, 0.2, -1.05], size: [4, 0.4, 0.1] }
			]
		});
		expect(at(r, 3)).toMatchObject({ height: 0, headroom: 0.5, left: 1, right: null });
		expect(at(r, 6)).toMatchObject({ headroom: null, left: null });
	});

	it('still sees the walls beside a gap', () => {
		const wall = (z: number) => ({ type: 'box', pos: [4, 0.2, z], size: [10, 0.4, 0.1] });
		const r = measure({ ground: { gaps: [[3.9, 4.2]] }, obstacles: [wall(-1.05), wall(1.05)] });
		expect(at(r, 4)).toMatchObject({ height: -2, left: 1, right: 1 });
	});

	it('follows the heading of the course', () => {
		const obstacles = [{ type: 'box', pos: [0, 0.05, -3], size: [1, 0.1, 1] }];
		const r = measure({ obstacles, objective: { type: 'forward', heading: 90 } });
		expect(at(r, 3).height).toBe(0.1);
		expect(r.extent).toEqual([2.5, 3.5]);
	});

	it('finds the walls of the Obstacle Course', () => {
		const r = measureCourse(worldPreset('course'));
		expect(at(r, 5)).toMatchObject({ left: 1, right: 1 });
	});
});
