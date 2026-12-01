import {vec2} from 'linearly'
import {describe, expect, it} from 'vitest'

import {Path, Segment} from './index'

/** How far the nearest of many points along `of` is from each of many points along `path`, at most. */
const farthest = (path: Path, of: Path): number => {
	const along = (p: Path) =>
		Path.segments(p).flatMap(seg =>
			Array.from({length: 41}, (_, i) => Segment.point(seg, {time: i / 40}))
		)
	const targets = along(of)
	return Math.max(
		...along(path).map(a => Math.min(...targets.map(b => vec2.distance(a, b))))
	)
}

const expectSmooth = (path: Path) => {
	const segs = Path.segments(path)
	for (let i = 0; i < segs.length; i++) {
		const [a, b] = [segs[i], segs[(i + 1) % segs.length]]
		expect(vec2.distance(a.point, b.start)).toBeLessThan(1e-9)
		const d = vec2.distance(Segment.tangent(a, 1), Segment.tangent(b, 0))
		expect(d).toBeLessThan(1e-6)
	}
}

describe('balloon', () => {
	it('has one vertex in the middle of each side of a rectangle, and no corner', () => {
		const b = Path.balloon(Path.rect([0, 0], [100, 60]))
		const [curve] = b.curves
		expect(curve.closed).toBe(true)
		expect(curve.vertices.every(v => v.command === 'C')).toBe(true)
		const points = curve.vertices.map(v => v.point)
		for (const middle of [[50, 0], [100, 30], [50, 60], [0, 30]] as vec2[]) {
			expect(points.some(p => vec2.distance(p, middle) < 1e-9)).toBe(true)
		}
		expect(points).toHaveLength(4)
		expectSmooth(b)
	})

	it('stays within the rectangle, and near to it', () => {
		const rect = Path.rect([0, 0], [100, 100])
		const b = Path.balloon(rect)
		const {min, max} = {
			min: Path.bounds(b)[0],
			max: Path.bounds(b)[1],
		}
		expect(min[0]).toBeGreaterThan(-1e-6)
		expect(max[0]).toBeLessThan(100 + 1e-6)
		// Nearer than a circle through the middles of the sides would be, which is 20.7 off at the corners
		expect(farthest(rect, b)).toBeLessThan(14)
	})

	it('takes a side of many segments as one', () => {
		// A stadium has two corners only if it is cut: here a D, whose round side is two arcs
		const d = Path.fuse([
			Path.line([0, 0], [0, 100]),
			Path.arc([0, 50], 50, 90, -90),
		])
		const closed: Path = {
			curves: [{vertices: d.curves[0].vertices, closed: true}],
		}
		const b = Path.balloon(closed)
		expect(b.curves[0].vertices).toHaveLength(2)
		const points = b.curves[0].vertices.map(v => v.point)
		expect(points.some(p => vec2.distance(p, [50, 50]) < 1e-6)).toBe(true)
		expect(points.some(p => vec2.distance(p, [0, 50]) < 1e-6)).toBe(true)
		expectSmooth(b)
	})

	it('leaves a closed curve with no corner as it is', () => {
		const circle = Path.circle([0, 0], 10)
		expect(Path.balloon(circle).curves[0]).toBe(circle.curves[0])
	})

	it('keeps the ends of an open curve', () => {
		const b = Path.balloon(Path.polyline([0, 0], [100, 0], [100, 100]))
		const [curve] = b.curves
		expect(curve.closed).toBe(false)
		const points = curve.vertices.map(v => v.point)
		expect(points).toEqual([
			[0, 0],
			[50, 0],
			[100, 50],
			[100, 100],
		])
	})

	it('goes around from the one side of a drop and back to it', () => {
		// A circle with one corner pulled out of it
		const drop: Path = {
			curves: [
				{
					vertices: [
						{command: 'L', point: [0, -60]},
						{command: 'L', point: [30, 0]},
						{command: 'A', args: [[30, 30], 0, false, true], point: [-30, 0]},
					],
					closed: true,
				},
			],
		}
		const b = Path.balloon(drop, {angle: 30})
		expect(b.curves[0].vertices.length).toBeGreaterThanOrEqual(1)
		for (const v of b.curves[0].vertices) {
			expect(Number.isFinite(v.point[0]) && Number.isFinite(v.point[1])).toBe(true)
		}
	})

	it('is straight between the middles with no tension, and swells with more', () => {
		const rect = Path.rect([0, 0], [100, 100])
		const flat = Path.balloon(rect, {tension: 0})
		expect(flat.curves[0].vertices.every(v => v.command === 'L')).toBe(true)
		const area = (p: Path) => Math.abs(Path.area(p))
		expect(area(Path.balloon(rect, {tension: 1.2}))).toBeGreaterThan(
			area(Path.balloon(rect))
		)
		expect(area(Path.balloon(rect))).toBeGreaterThan(area(flat))
	})
})
