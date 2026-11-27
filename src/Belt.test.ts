import {vec2} from 'linearly'
import {describe, expect, it} from 'vitest'

import {Path, Segment} from './index'
import type {BeltPulley} from './path/belt'

/** A reproducible list of circles that are clear of each other. */
const sets = (() => {
	let seed = 7
	const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
	return Array.from({length: 40}, () => {
		const pulleys: BeltPulley[] = []
		while (pulleys.length < 4) {
			const next = {
				center: [rnd() * 400, rnd() * 400] as vec2,
				radius: 2 + rnd() * 30,
				clockwise: rnd() < 0.5,
			}
			const clear = pulleys.every(
				p => vec2.distance(p.center, next.center) > p.radius + next.radius + 1
			)
			if (clear) pulleys.push(next)
		}
		return pulleys
	})
})()

const expectTaut = (path: Path, pulleys: readonly BeltPulley[], closed: boolean) => {
	const segs = Path.segments(path)
	const pairs = closed ? segs.length : segs.length - 1
	for (let i = 0; i < pairs; i++) {
		const [a, b] = [segs[i], segs[(i + 1) % segs.length]]
		expect(vec2.distance(a.point, b.start)).toBeLessThan(1e-9)
		// A corner is only where it goes through a circle of no radius
		const d = vec2.distance(Segment.tangent(a, 1), Segment.tangent(b, 0))
		expect(d).toBeLessThan(1e-6)
	}
	// Every arc is on one of the circles, going around it the way it says
	for (const s of segs) {
		if (s.command !== 'A') continue
		const on = pulleys.find(
			p =>
				Math.abs(vec2.distance(p.center, s.start) - p.radius) < 1e-6 &&
				Math.abs(vec2.distance(p.center, s.point) - p.radius) < 1e-6 &&
				s.args[0][0] === p.radius
		)
		expect(on).toBeDefined()
		expect(s.args[3]).toBe(on!.clockwise ?? true)
	}
}

describe('Path.belt', () => {
	it('is tangent to every circle it goes around, open or closed', () => {
		for (const pulleys of sets) {
			for (const closed of [false, true]) {
				expectTaut(Path.belt(pulleys, {closed}), pulleys, closed)
			}
		}
	})

	it('goes along the outside of two circles gone around the same way', () => {
		const p = Path.belt(
			[
				{center: [0, 0], radius: 10},
				{center: [100, 0], radius: 10},
			],
			{closed: true}
		)
		expect(p.curves).toHaveLength(1)
		expect(p.curves[0].closed).toBe(true)
		// A stadium: two straight sides and half a circle at each end
		expect(Path.length(p)).toBeCloseTo(200 + 20 * Math.PI, 6)
		const {min, max} = boundsOf(p)
		expect(min[0]).toBeCloseTo(-10)
		expect(min[1]).toBeCloseTo(-10)
		expect(max[0]).toBeCloseTo(110)
		expect(max[1]).toBeCloseTo(10)
	})

	it('crosses over between two circles gone around opposite ways', () => {
		const [from, to] = Path.beltTangent(
			{center: [0, 0], radius: 10, clockwise: true},
			{center: [100, 0], radius: 10, clockwise: false}
		)
		// Clockwise on a Y-down canvas, it leaves the first going right from above it
		expect(from[1]).toBeLessThan(0)
		expect(to[1]).toBeGreaterThan(0)
		const [same, same2] = Path.beltTangent(
			{center: [0, 0], radius: 10},
			{center: [100, 0], radius: 10}
		)
		expect(same).toEqual([0, -10])
		expect(same2).toEqual([100, -10])
	})

	it('starts where it leaves the first circle and ends where it arrives on the last, if open', () => {
		const p = Path.belt([
			{center: [0, 0], radius: 10},
			{center: [100, 0], radius: 10},
			{center: [100, 100], radius: 10},
		])
		expect(p.curves[0].closed).toBe(false)
		const segs = Path.segments(p)
		expect(segs[0].start).toEqual([0, -10])
		expect(segs.at(-1)!.point[0]).toBeCloseTo(110)
		expect(segs.at(-1)!.point[1]).toBeCloseTo(100)
		expect(Path.length(p)).toBeCloseTo(200 + 5 * Math.PI, 6)
	})

	it('only goes through a circle of no radius, as a corner', () => {
		const p = Path.belt(
			[
				{center: [0, 0], radius: 0},
				{center: [100, 0], radius: 0},
				{center: [100, 100], radius: 0},
			],
			{closed: true}
		)
		expect(p.curves[0].vertices.every(v => v.command === 'L')).toBe(true)
		expect(Path.length(p)).toBeCloseTo(200 + Math.hypot(100, 100), 6)
	})

	it('does not go once around a circle that it only passes straight by', () => {
		const p = Path.belt([
			{center: [0, 0], radius: 10},
			{center: [100, 0], radius: 10},
			{center: [200, 0], radius: 10},
		])
		expect(Path.length(p)).toBeCloseTo(200, 6)
	})

	it('is the circle itself around one, closed, and nothing open or of none', () => {
		const one = [{center: [5, 5] as vec2, radius: 10}]
		expect(Path.length(Path.belt(one, {closed: true}))).toBeCloseTo(20 * Math.PI, 6)
		expect(Path.belt(one).curves).toEqual([])
		expect(Path.belt([], {closed: true}).curves).toEqual([])
	})

	it('still joins up where one circle is inside another, with no line tangent to both', () => {
		const p = Path.belt(
			[
				{center: [0, 0], radius: 50},
				{center: [5, 0], radius: 10},
				{center: [0, 0], radius: 10},
			],
			{closed: true}
		)
		const segs = Path.segments(p)
		for (const s of segs) {
			expect(s.point.every(Number.isFinite)).toBe(true)
		}
		for (let i = 0; i < segs.length; i++) {
			const next = segs[(i + 1) % segs.length]
			expect(vec2.distance(segs[i].point, next.start)).toBeLessThan(1e-9)
		}
	})
})

function boundsOf(p: Path) {
	const [min, max] = Path.bounds(p)
	return {min, max}
}
