/**
 * Balloons: a path with one vertex in the middle of each of its sides, which swells between its
 * corners like a bun. A side is what goes on smoothly from one corner to the next, of however many
 * segments, and the handles of its vertex reach out along it as far as stays nearest to what
 * was there.
 */
import {vec2} from 'linearly'

import {Curve, type Path, Segment} from '../index'
import {fitSingleCubic} from './fitting'
import {of, type PathLike} from './primitives'
import type {Vertex} from './types'

/**
 * @category Options
 */
export interface BalloonOptions {
	/**
	 * How much a path has to turn at a vertex for it to be a corner, in degrees.
	 * @default 1
	 */
	angle?: number
	/**
	 * How far the handles reach, relative to what is nearest to the original: 0 makes straight lines between the middles of the sides, and more than 1 swells further.
	 * @default 1
	 */
	tension?: number
}

/** How many points of the original a piece between two vertices is fitted to. */
const SAMPLES = 32

/** A side: the segments from one corner to the next, with how long each is. */
interface Side {
	readonly segs: readonly Segment[]
	readonly lengths: readonly number[]
	readonly length: number
}

const sideOf = (segs: readonly Segment[]): Side => {
	const lengths = segs.map(seg => Segment.length(seg))
	return {segs, lengths, length: lengths.reduce((a, b) => a + b, 0)}
}

/** The segment of a side that is `offset` along it, and how far along that segment it is. */
const locate = ({segs, lengths}: Side, offset: number): [Segment, number] => {
	let rest = offset
	for (let i = 0; i < segs.length - 1; i++) {
		if (rest <= lengths[i]) return [segs[i], rest]
		rest -= lengths[i]
	}
	const last = segs.length - 1
	return [segs[last], Math.min(Math.max(rest, 0), lengths[last])]
}

const pointAt = (side: Side, offset: number): vec2 => {
	const [seg, at] = locate(side, offset)
	return Segment.point(seg, {offset: at})
}

/** The way a side goes at `offset` along it, of length one. */
const tangentAt = (side: Side, offset: number): vec2 => {
	const [seg, at] = locate(side, offset)
	const tangent = Segment.tangent(seg, {offset: at})
	if (Number.isFinite(tangent[0]) && vec2.sqrLen(tangent) > 0.5) return tangent
	// A handle of no length leaves no way to go at an end: the way across the segment stands in
	const across = vec2.normalize(vec2.sub(seg.point, seg.start))
	return Number.isFinite(across[0]) ? across : [1, 0]
}

/** Whether a path turns enough between two segments in a row to be a corner. */
const turns = (seg: Segment, next: Segment, angle: number): boolean => {
	const turn = vec2.angle(Segment.tangent(seg, 1), Segment.tangent(next, 0))
	return Number.isFinite(turn) && Math.abs(turn) >= angle
}

/** A stretch of a side, from one offset along it to another. */
type Stretch = readonly [side: Side, from: number, to: number]

/** The cubic from the start of the stretches to their end, going each way as they do there. */
function swell(stretches: readonly Stretch[], tension: number): Vertex {
	const total = stretches.reduce((sum, [, from, to]) => sum + (to - from), 0)
	const [first, last] = [stretches[0], stretches[stretches.length - 1]]
	const start = pointAt(first[0], first[1])
	const end = pointAt(last[0], last[2])
	const leaving = tangentAt(first[0], first[1])
	const arriving = vec2.negate(tangentAt(last[0], last[2]))

	if (!(total > 0) || tension === 0) return {command: 'L', point: end}

	let control1: vec2, control2: vec2
	if (vec2.distance(start, end) < total * 1e-6) {
		// Around and back to where it began, which no fit has a chord to go by
		control1 = vec2.scaleAndAdd(start, leaving, total / 3)
		control2 = vec2.scaleAndAdd(end, arriving, total / 3)
	} else {
		// Evenly along all of it, so that a long segment counts for as much as it is
		const points: vec2[] = []
		for (let i = 0; i <= SAMPLES; i++) {
			let rest = (total * i) / SAMPLES
			let at = stretches.length - 1
			for (let j = 0; j < stretches.length - 1; j++) {
				const span = stretches[j][2] - stretches[j][1]
				if (rest <= span) {
					at = j
					break
				}
				rest -= span
			}
			const [side, from, to] = stretches[at]
			points.push(pointAt(side, Math.min(from + rest, to)))
		}
		// Both ends are exactly where the vertices are
		points[0] = start
		points[SAMPLES] = end
		;[control1, control2] = fitSingleCubic(points, leaving, arriving)
	}

	return {
		command: 'C',
		args: [
			vec2.lerp(start, control1, tension),
			vec2.lerp(end, control2, tension),
		],
		point: end,
	}
}

function balloonCurve(curve: Curve, angle: number, tension: number): Curve {
	const segs = Curve.segments(curve).filter(seg => !Segment.isZero(seg))
	const n = segs.length
	if (n === 0) return curve

	// The joints that are corners, each by the segment that ends there
	const corners: number[] = []
	const joints = curve.closed ? n : n - 1
	for (let i = 0; i < joints; i++) {
		if (turns(segs[i], segs[(i + 1) % n], angle)) corners.push(i)
	}

	if (curve.closed) {
		// With no corner there is no side to be in the middle of
		if (corners.length === 0) return curve

		const sides = corners.map((corner, k) => {
			const from = corners[(k - 1 + corners.length) % corners.length] + 1
			const count = ((corner - from + n) % n) + 1
			return sideOf(Array.from({length: count}, (_, i) => segs[(from + i) % n]))
		})
		// Each vertex is drawn to from the one before, and the first from the last
		const vertices = sides.map((side, k): Vertex => {
			const prev = sides[(k - 1 + sides.length) % sides.length]
			return swell(
				[
					[prev, prev.length / 2, prev.length],
					[side, 0, side.length / 2],
				],
				tension
			)
		})
		return {vertices, closed: true}
	}

	const sides = [...corners, n - 1].map((corner, k) =>
		sideOf(segs.slice(k === 0 ? 0 : corners[k - 1] + 1, corner + 1))
	)
	const [first, last] = [sides[0], sides[sides.length - 1]]
	const vertices: Vertex[] = [
		{command: 'L', point: segs[0].start},
		// The ends stay where they are, each joined to the middle of the side it is on
		swell([[first, 0, first.length / 2]], tension),
		...sides.slice(1).map((side, k) =>
			swell(
				[
					[sides[k], sides[k].length / 2, sides[k].length],
					[side, 0, side.length / 2],
				],
				tension
			)
		),
		swell([[last, last.length / 2, last.length]], tension),
	]
	return {vertices, closed: false}
}

/**
 * Swells a path between its corners, like a bun or a balloon: each side, which is what goes on smoothly from one corner to the next, has a single vertex in its middle, and the handles there reach out both ways as far as stays nearest to the original. The corners themselves are gone. The ends of an open curve stay where they are, and a closed curve with no corner is left as it is.
 * @param pathLike The base path
 * @param options The options
 * @returns The newly created path
 * @category Modifiers
 * @example
 * ```js:pave
 * const p = Path.rect([15, 25], [85, 75])
 * stroke(p, 'skyblue')
 * stroke(Path.balloon(p), 'tomato')
 * ```
 */
export function balloon(
	pathLike: PathLike,
	{angle = 1, tension = 1}: BalloonOptions = {}
): Path {
	const path = of(pathLike)
	return {curves: path.curves.map(curve => balloonCurve(curve, angle, tension))}
}
