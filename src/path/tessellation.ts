import {vec2} from 'linearly'

import type {Path} from '../index'
import {intersect} from './boolean'
import {bounds} from './metrics'
import {of, type PathLike} from './primitives'
import {contains} from './queries'

type Triangle = [number, number, number]

/** The circle through three points, as its center and the square of its radius. Null for points in a line. */
function circumcircle(
	[ax, ay]: vec2,
	[bx, by]: vec2,
	[cx, cy]: vec2
): {x: number; y: number; r2: number} | null {
	const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
	if (Math.abs(d) < 1e-12) return null
	const a2 = ax * ax + ay * ay
	const b2 = bx * bx + by * by
	const c2 = cx * cx + cy * cy
	const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d
	const y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d
	return {x, y, r2: (ax - x) ** 2 + (ay - y) ** 2}
}

/**
 * The Delaunay triangulation of the points, as triples of their indices: no point is inside the circle through the corners of any triangle. Points at the same position as an earlier one are left out, and points all in one line give no triangles.
 *
 * Triangles are added one point at a time (Bowyer–Watson), which takes time in proportion to the square of how many points there are.
 * @param points The points to triangulate
 * @returns The triangles, each as three indices into `points`
 * @category Tessellation
 */
export function delaunayTriangles(points: readonly vec2[]): Triangle[] {
	const seen = new Set<string>()
	const indices = points.flatMap(([x, y], i) => {
		const key = `${x},${y}`
		if (seen.has(key) || !Number.isFinite(x) || !Number.isFinite(y)) return []
		seen.add(key)
		return [i]
	})
	if (indices.length < 3) return []

	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
	for (const i of indices) {
		const [x, y] = points[i]
		left = Math.min(left, x)
		top = Math.min(top, y)
		right = Math.max(right, x)
		bottom = Math.max(bottom, y)
	}
	const span = Math.max(right - left, bottom - top, 1e-9) * 1000
	const [mx, my] = [(left + right) / 2, (top + bottom) / 2]
	// Three points far enough out that every point is inside the triangle of them
	const all: vec2[] = [
		...points,
		[mx - span, my - span],
		[mx + span, my - span],
		[mx, my + span],
	]
	const n = points.length

	interface Held {
		corners: Triangle
		circle: {x: number; y: number; r2: number}
	}
	const hold = (corners: Triangle): Held | null => {
		const circle = circumcircle(
			all[corners[0]],
			all[corners[1]],
			all[corners[2]]
		)
		return circle === null ? null : {corners, circle}
	}

	let triangles: Held[] = [hold([n, n + 1, n + 2])!]

	for (const i of indices) {
		const [x, y] = all[i]
		const kept: Held[] = []
		// The edges of the triangles that the point is in the circle of, each once: the hole it fills
		const edges = new Map<string, [number, number]>()
		for (const triangle of triangles) {
			const {circle, corners} = triangle
			if ((x - circle.x) ** 2 + (y - circle.y) ** 2 > circle.r2) {
				kept.push(triangle)
				continue
			}
			for (let e = 0; e < 3; e++) {
				const a = corners[e]
				const b = corners[(e + 1) % 3]
				const key = a < b ? `${a},${b}` : `${b},${a}`
				if (edges.has(key)) edges.delete(key)
				else edges.set(key, [a, b])
			}
		}
		for (const [a, b] of edges.values()) {
			const made = hold([a, b, i])
			if (made !== null) kept.push(made)
		}
		triangles = kept
	}

	return triangles
		.map(({corners}) => corners)
		.filter(corners => corners.every(corner => corner < n))
}

const polygon = (points: readonly vec2[]): Path => ({
	curves: [
		{
			vertices: points.map(point => ({point, command: 'L' as const})),
			closed: true,
		},
	],
})

/**
 * The Delaunay triangulation of the points, as a path for each triangle. With an `outline`, only the triangles whose middle is inside it are kept, so that a shape with a dent or a hole is not bridged over.
 * @param points The points to triangulate
 * @param outline The path the triangles are kept inside
 * @returns The triangles, each a closed path
 * @category Tessellation
 */
export function delaunay(
	points: readonly vec2[],
	outline?: PathLike
): Path[] {
	const within = outline === undefined ? null : of(outline)
	return delaunayTriangles(points).flatMap(([a, b, c]) => {
		const corners = [points[a], points[b], points[c]]
		const middle: vec2 = [
			(corners[0][0] + corners[1][0] + corners[2][0]) / 3,
			(corners[0][1] + corners[1][1] + corners[2][1]) / 3,
		]
		return within === null || contains(within, middle)
			? [polygon(corners)]
			: []
	})
}

/** The part of a convex polygon nearer to `site` than to `other`. */
function nearerPart(
	corners: readonly vec2[],
	site: vec2,
	other: vec2
): vec2[] {
	const [nx, ny] = [other[0] - site[0], other[1] - site[1]]
	const limit = (nx * (site[0] + other[0]) + ny * (site[1] + other[1])) / 2
	const side = ([x, y]: vec2) => nx * x + ny * y - limit
	const kept: vec2[] = []
	corners.forEach((corner, i) => {
		const next = corners[(i + 1) % corners.length]
		const [from, to] = [side(corner), side(next)]
		if (from <= 0) kept.push(corner)
		if (from < 0 !== to < 0 && from !== to) {
			const t = from / (from - to)
			kept.push(vec2.lerp(corner, next, t))
		}
	})
	return kept
}

/**
 * The Voronoi diagram of the points inside `outline`: for each point, the part of the outline nearer to it than to any other point. The cells are in the order of the points, and a point whose cell has nothing of the outline in it gives an empty path. A cell can be several curves, where the outline cuts it into pieces or has a hole in it.
 *
 * Each cell is cut out of a box around everything by the lines halfway to the points it is joined to in the Delaunay triangulation, and then intersected with the outline.
 * @param points The points, one to a cell
 * @param outline The path that the cells divide between them
 * @returns The cells, one for each point
 * @category Tessellation
 */
export function voronoi(points: readonly vec2[], outline: PathLike): Path[] {
	const within = of(outline)
	const [[left, top], [right, bottom]] = bounds(within)
	if (![left, top, right, bottom].every(Number.isFinite)) {
		return points.map(() => ({curves: []}))
	}
	const margin = Math.max(right - left, bottom - top, 1)
	const box: vec2[] = [
		[left - margin, top - margin],
		[right + margin, top - margin],
		[right + margin, bottom + margin],
		[left - margin, bottom + margin],
	]

	const joined = points.map(() => new Set<number>())
	for (const [a, b, c] of delaunayTriangles(points)) {
		joined[a].add(b).add(c)
		joined[b].add(a).add(c)
		joined[c].add(a).add(b)
	}
	// Points in a line, or too few, are joined by no triangle: each is held against all of the others
	const everyOther = joined.every(others => others.size === 0)
	const first = new Map<string, number>()
	points.forEach(([x, y], i) => {
		if (!first.has(`${x},${y}`)) first.set(`${x},${y}`, i)
	})

	return points.map((site, i): Path => {
		// One of two points at the same position has all of the cell, and the other none
		if (first.get(`${site[0]},${site[1]}`) !== i) return {curves: []}
		const others = everyOther
			? points.flatMap((other, j) =>
					j === i || vec2.equals(other, site) ? [] : [j]
				)
			: [...joined[i]]
		let corners = box
		for (const j of others) {
			corners = nearerPart(corners, site, points[j])
			if (corners.length < 3) return {curves: []}
		}
		return intersect([polygon(corners), within])
	})
}
