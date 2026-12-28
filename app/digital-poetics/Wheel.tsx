import {
	calculateWheelGeometry,
	createSegmentGeometry,
	getWheelColor,
	type WheelProps,
} from '@joshuagraber/digital-poetics'
import { memo, type KeyboardEvent, type MouseEvent } from 'react'
import { i18n } from '#app/i18n/index.ts'
import WheelPoemSegment from './Segment.tsx'

type SegmentActivationEvent =
	| MouseEvent<SVGGElement>
	| KeyboardEvent<SVGGElement>

function Wheel({
	wheelIndex,
	segments,
	rotation,
	centerX,
	centerY,
	maxRadius,
	totalWheels,
	onWheelClick,
	className,
}: WheelProps) {
	const handleSegmentActivate = (event: SegmentActivationEvent) => {
		event.preventDefault()
		event.stopPropagation()

		const targetElement = event.currentTarget as Element
		if (
			targetElement instanceof HTMLElement ||
			targetElement instanceof SVGElement
		) {
			targetElement.focus()
		}

		if ('clientX' in event && typeof event.clientX === 'number') {
			onWheelClick(
				wheelIndex,
				{ x: event.clientX, y: event.clientY },
				targetElement,
			)
			return
		}

		const rect = event.currentTarget.getBoundingClientRect()
		const x = rect.left + rect.width / 2
		const y = rect.top + rect.height / 2

		onWheelClick(wheelIndex, { x, y }, targetElement)
	}

	const geometry = calculateWheelGeometry(
		wheelIndex,
		totalWheels,
		maxRadius,
		centerX,
		centerY,
	)

	const wheelColor = getWheelColor(wheelIndex)

	return (
		<g
			data-wheel-index={wheelIndex}
			transform={`rotate(${rotation}, ${centerX}, ${centerY})`}
			role="list"
			aria-label={i18n._('Wheel {wheel} of {totalWheels}', {
				wheel: wheelIndex + 1,
				totalWheels,
			})}
			aria-roledescription={i18n._('Text wheel')}
			style={{ cursor: 'pointer' }}
		>
			{segments.map((text, segmentIndex) => {
				const segmentGeometry = createSegmentGeometry(geometry, segmentIndex)

				return (
					<WheelPoemSegment
						key={segmentIndex}
						text={text}
						geometry={segmentGeometry}
						color={wheelColor}
						wheelIndex={wheelIndex}
						segmentIndex={segmentIndex}
						totalSegments={segments.length}
						onActivate={handleSegmentActivate}
						className={className}
					/>
				)
			})}
		</g>
	)
}

export default memo(Wheel)
