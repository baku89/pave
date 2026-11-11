import type {vec2} from 'linearly'

import {Arc, type Path} from '../index'
import type {CommandArgsA} from './types'

/**
 * How far the cubics an arc is drawn as can be from it, as a part of its radius.
 */
const ARC_TOLERANCE = 1e-6

/**
 * Draws an arc as cubics, from where the context is to exactly `point`. An ellipse of the context ends where its angles say, which is off from `point` by what the arithmetic leaves, and it goes to its start by a line of that length too: either is a segment too short to have a direction, which breaks the join at the corner there.
 */
function drawArcToRenderingContext(
	context:
		| Path2D
		| CanvasRenderingContext2D
		| OffscreenCanvasRenderingContext2D,
	start: vec2,
	point: vec2,
	args: CommandArgsA
) {
	const radius = Math.max(Math.abs(args[0][0]), Math.abs(args[0][1]))
	const cubics =
		radius > 0
			? Arc.approximateByCubicBeziers(
					{start, point, args},
					radius * ARC_TOLERANCE
				)
			: []

	if (
		cubics.length === 0 ||
		cubics.some(({point, args}) =>
			[point, ...args].some(([x, y]) => !Number.isFinite(x + y))
		)
	) {
		context.lineTo(...point)
		return
	}

	cubics.forEach(({point: to, args: [c1, c2]}, i) => {
		const end = i === cubics.length - 1 ? point : to
		context.bezierCurveTo(...c1, ...c2, ...end)
	})
}

export function drawToRenderingContext(
	path: Path,
	context: Path2D | CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
) {
	for (const {vertices, closed} of path.curves) {
		vertices.forEach(({point, command, args}, i) => {
			if (i === 0) {
				context.moveTo(...point)
				return
			}

			if (command === 'L') {
				context.lineTo(...point)
			} else if (command === 'C') {
				context.bezierCurveTo(...args[0], ...args[1], ...point)
			} else if (command === 'A') {
				const start = vertices.at(i - 1)?.point

				if (!start) throw new Error('The start point is not found')

				drawArcToRenderingContext(context, start, point, args)
			}
		})

		if (closed) {
			const first = vertices.at(0)

			if (first) {
				const {point, command, args} = first
				if (command === 'C') {
					context.bezierCurveTo(...args[0], ...args[1], ...point)
				} else if (command === 'A') {
					const prev = vertices.at(-1)?.point

					if (!prev) throw new Error('The previous point is not found')

					drawArcToRenderingContext(context, prev, point, args)
				}

				if (command === 'L' && vertices.length === 1) {
					// If the path is closed and has only one vertex
					// draws a dot so that it behaves like SVG path.
					// Calling .moveTo followed by .lineTo with the same point does not draw anything,
					// so we used .quadraticCurveTo instead
					context.quadraticCurveTo(...point, ...point)
				}
			}

			context.closePath()
		}
	}
}
