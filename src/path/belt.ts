/**
 * Belts: the shape of a rope wound around circles and pulled tight. Between two circles it is
 * a straight line tangent to both, and on each circle it is an arc from where it arrives to
 * where it leaves. Which of the four common tangents joins two circles follows from the way the
 * rope goes around each: an outer one for the same way, and an inner one for opposite ways.
 */
import {vec2} from 'linearly'

import type {Path} from '../index'
import type {Vertex} from './types'

/**
 * A circle that a belt goes around.
 * @category Types
 */
export interface BeltPulley {
	readonly center: vec2
	/** Zero makes it a corner that the belt only goes through. */
	readonly radius: number
	/**
	 * Which way the belt goes around it. Clockwise is as seen on a Y-down canvas, which is towards increasing angles.
	 * @default true
	 */
	readonly clockwise?: boolean
}

/**
 * @category Options
 */
export interface BeltOptions {
	/**
	 * Goes on from the last circle around to the first one, as a belt around pulleys does.
	 * @default false
	 */
	closed?: boolean
}

const TAU = Math.PI * 2

/** A piece turning by this many radians at most is safe to be one arc command. */
const MAX_ARC = Math.PI * 0.9

/** A turn this close to none or to a whole one is none, as it only comes of rounding. */
const NO_TURN = 1e-9

const signOf = ({clockwise = true}: BeltPulley) => (clockwise ? 1 : -1)

/**
 * Where the straight piece of a belt leaves the circle `a` and arrives on the circle `b`. Where one circle is so far inside the other that no line is tangent to both, the two points are on the line through the centers.
 * @param a The circle it leaves
 * @param b The circle it arrives on
 * @returns The points on `a` and on `b`
 * @category Utilities
 */
export function beltTangent(a: BeltPulley, b: BeltPulley): [vec2, vec2] {
	const [dx, dy] = vec2.sub(b.center, a.center)
	const dist = Math.hypot(dx, dy)
	const [sa, sb] = [signOf(a) * a.radius, signOf(b) * b.radius]

	// With `u` the way the line goes, each point is its center minus its signed radius along the
	// left of `u`, so that `b - a = len * u + k * left(u)`
	const k = sb - sa
	const len2 = dist * dist - k * k

	let ux: number, uy: number
	if (dist > 0 && len2 >= 0) {
		const len = Math.sqrt(len2)
		ux = (len * dx + k * dy) / (dist * dist)
		uy = (len * dy - k * dx) / (dist * dist)
	} else {
		const side = k < 0 ? -1 : 1
		const [ex, ey] = dist > 0 ? [dx / dist, dy / dist] : [1, 0]
		ux = side * ey
		uy = -side * ex
	}

	return [
		[a.center[0] + sa * uy, a.center[1] - sa * ux],
		[b.center[0] + sb * uy, b.center[1] - sb * ux],
	]
}

/**
 * Creates the path of a rope wound around the given circles in order and pulled tight: a straight line tangent to each two circles in a row, and an arc on each circle between them. Each circle says which way the rope goes around it, so the rope crosses over between two circles that it goes around in opposite ways. An open belt starts where it leaves the first circle and ends where it arrives on the last one.
 * @param pulleys The circles to go around, in order
 * @param options The options
 * @returns The newly created path
 * @category Primitives
 * @example
 * ```js:pave
 * const b = Path.belt(
 * 	[
 * 		{center: [25, 30], radius: 15},
 * 		{center: [75, 35], radius: 10, clockwise: false},
 * 		{center: [50, 75], radius: 12},
 * 	],
 * 	{closed: true}
 * )
 * stroke(b, 'tomato')
 * ```
 */
export function belt(
	pulleys: readonly BeltPulley[],
	{closed = false}: BeltOptions = {}
): Path {
	const n = pulleys.length
	if (n === 0) return {curves: []}

	if (n === 1) {
		// Around the only circle and back, or nowhere, as there is nowhere to come from or go to
		const {center, radius} = pulleys[0]
		if (!closed || !(radius > 0)) return {curves: []}
		const from: vec2 = [center[0] + radius, center[1]]
		return {
			curves: [{vertices: arcOn(pulleys[0], from, from, TAU), closed: true}],
		}
	}

	// The straight piece from each circle to the next
	const count = closed ? n : n - 1
	const lines = Array.from({length: count}, (_, i) =>
		beltTangent(pulleys[i], pulleys[(i + 1) % n])
	)

	const start = lines[0][0]
	const vertices: Vertex[] = []

	for (let i = 0; i < count; i++) {
		const arrives = lines[i][1]
		vertices.push({command: 'L', point: arrives})

		// On around the circle it has come to, as far as where it leaves for the next
		const next = lines[i + 1] ?? (closed ? lines[0] : undefined)
		if (next) vertices.push(...arcOn(pulleys[(i + 1) % n], arrives, next[0]))
	}

	if (!closed) {
		return {
			curves: [{vertices: [{command: 'L', point: start}, ...vertices], closed: false}],
		}
	}

	// A closed curve begins with the piece that comes back to where it starts
	const last = vertices.pop()!
	return {
		curves: [{vertices: [{...last, point: start}, ...vertices], closed: true}],
	}
}

/** The arc commands around `pulley` from `from` to `to`, both on it, the way it is gone around. */
function arcOn(
	pulley: BeltPulley,
	from: vec2,
	to: vec2,
	turn?: number
): Vertex[] {
	const {center, radius} = pulley
	if (!(radius > 0)) return []

	const sign = signOf(pulley)
	const angle = Math.atan2(from[1] - center[1], from[0] - center[0])
	const end = Math.atan2(to[1] - center[1], to[0] - center[0])
	const amount = turn ?? (((sign * (end - angle)) % TAU) + TAU) % TAU
	if (amount < NO_TURN || (turn === undefined && amount > TAU - NO_TURN)) {
		return []
	}

	const steps = Math.ceil(amount / MAX_ARC)
	return Array.from({length: steps}, (_, k): Vertex => {
		const at = angle + (sign * amount * (k + 1)) / steps
		return {
			command: 'A',
			args: [[radius, radius], 0, false, sign > 0],
			// Rounding errors must not leave a gap before the next line
			point:
				k === steps - 1
					? to
					: [center[0] + Math.cos(at) * radius, center[1] + Math.sin(at) * radius],
		}
	})
}
