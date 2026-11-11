import {describe, expect, it} from 'vitest'

import {length} from './path/metrics'
import {fuse} from './path/modifiers'
import {arc, circle, polyline as polylineOf} from './path/primitives'

describe('fuse', () => {
	const polyline = polylineOf([0, 0], [0, 10], [10, 10], [10, 0])

	it('closes two open curves that meet at both ends, with one vertex at each', () => {
		const fused = fuse([polyline, polylineOf([0, 0], [5, -5], [10, 0])])
		expect(fused.curves).toHaveLength(1)
		expect(fused.curves[0].closed).toBe(true)
		expect(fused.curves[0].vertices.map(v => [...v.point])).toEqual([
			[0, 0],
			[0, 10],
			[10, 10],
			[10, 0],
			[5, -5],
		])
	})

	it('reverses a curve that goes the other way', () => {
		const fused = fuse([polyline, polylineOf([10, 0], [5, -5], [0, 0])])
		expect(fused.curves).toHaveLength(1)
		expect(fused.curves[0].closed).toBe(true)
		expect(fused.curves[0].vertices).toHaveLength(5)
	})

	it('goes on from either end, and stays open where nothing meets', () => {
		const fused = fuse([
			polylineOf([10, 0], [20, 0]),
			polylineOf([0, 0], [10, 0]),
			polylineOf([30, 5], [20, 0]),
		])
		expect(fused.curves).toHaveLength(1)
		expect(fused.curves[0].closed).toBe(false)
		expect(fused.curves[0].vertices.map(v => [...v.point])).toEqual([
			[0, 0],
			[10, 0],
			[20, 0],
			[30, 5],
		])
	})

	it('leaves apart what does not touch, and a closed curve as it is', () => {
		const round = circle([50, 50], 5)
		const fused = fuse([polyline, polylineOf([40, 0], [50, 0]), round])
		expect(fused.curves).toHaveLength(3)
		expect(fused.curves.map(c => c.closed)).toEqual([false, false, true])
	})

	it('keeps the commands of what it fuses', () => {
		const half = arc([5, 0], 5, 0, 180)
		const fused = fuse([polylineOf([10, 0], [10, -10], [0, -10], [0, 0]), half])
		expect(fused.curves[0].closed).toBe(true)
		expect(fused.curves[0].vertices.some(v => v.command !== 'L')).toBe(true)
		expect(length(fused)).toBeCloseTo(30 + Math.PI * 5, 3)
	})
})
