import {describe, expect, it} from 'vitest'

import {Path} from './index'
import {area} from './path/metrics'
import {delaunay, delaunayTriangles, voronoi} from './path/tessellation'

const square = Path.rect([0, 0], [100, 100])
const total = (paths: Path[]) =>
	paths.reduce((sum, path) => sum + Math.abs(area(path)), 0)

/** A sequence that is the same every time. */
const seeded = () => {
	let n = 0
	return () => ((n = (n * 1103515245 + 12345) % 2147483648), n / 2147483648)
}
const scattered = (count: number) => {
	const random = seeded()
	return Array.from(
		{length: count},
		(): [number, number] => [random() * 100, random() * 100]
	)
}

describe('delaunayTriangles', () => {
	it('joins four corners with two triangles', () => {
		expect(
			delaunayTriangles([
				[0, 0],
				[10, 0],
				[10, 8],
				[0, 8],
			])
		).toHaveLength(2)
	})

	it('has no point inside the circle of any triangle', () => {
		const points = scattered(60)
		const triangles = delaunayTriangles(points)
		expect(triangles.length).toBeGreaterThan(60)
		for (const [a, b, c] of triangles) {
			const [[ax, ay], [bx, by], [cx, cy]] = [points[a], points[b], points[c]]
			const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
			const x =
				((ax * ax + ay * ay) * (by - cy) +
					(bx * bx + by * by) * (cy - ay) +
					(cx * cx + cy * cy) * (ay - by)) /
				d
			const y =
				((ax * ax + ay * ay) * (cx - bx) +
					(bx * bx + by * by) * (ax - cx) +
					(cx * cx + cy * cy) * (bx - ax)) /
				d
			const r = Math.hypot(ax - x, ay - y)
			points.forEach(([px, py], i) => {
				if (i === a || i === b || i === c) return
				expect(Math.hypot(px - x, py - y)).toBeGreaterThan(r - 1e-6)
			})
		}
	})

	it('gives nothing for points in a line, or too few', () => {
		expect(delaunayTriangles([[0, 0], [5, 5], [10, 10]])).toEqual([])
		expect(delaunayTriangles([[0, 0], [5, 5]])).toEqual([])
	})
})

describe('delaunay', () => {
	it('covers the hull of the points', () => {
		const corners: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100], [50, 50]]
		expect(total(delaunay(corners))).toBeCloseTo(10000)
	})

	it('keeps only the triangles inside an outline', () => {
		// An L: the corner cut away is bridged over by a triangle that is left out
		const points: [number, number][] = [[0, 0], [100, 0], [100, 50], [50, 50], [50, 100], [0, 100]]
		const outline = Path.polygon(...points)
		expect(total(delaunay(points))).toBeCloseTo(8750)
		expect(total(delaunay(points, outline))).toBeCloseTo(7500)
	})
})

describe('voronoi', () => {
	it('divides the outline between the points, each in its own cell', () => {
		const points = scattered(40)
		const cells = voronoi(points, square)
		expect(cells).toHaveLength(40)
		expect(total(cells)).toBeCloseTo(10000, 3)
		cells.forEach((cell, i) => {
			expect(Path.contains(cell, points[i])).toBe(true)
			points.forEach((other, j) => {
				if (j !== i) expect(Path.contains(cell, other)).toBe(false)
			})
		})
	})

	it('halves a square between two points, and gives all of it to one', () => {
		const cells = voronoi([[25, 50], [75, 50]], square)
		expect(cells.map(cell => Math.abs(area(cell)))).toEqual([5000, 5000])
		expect(total(voronoi([[25, 50]], square))).toBeCloseTo(10000)
	})

	it('fills a round outline, with curved edges kept', () => {
		const circle = Path.circle([50, 50], 50)
		const cells = voronoi(scattered(20), circle)
		expect(total(cells)).toBeCloseTo(Math.abs(area(circle)), 3)
	})
})
