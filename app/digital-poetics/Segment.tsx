import { type SegmentProps } from '@joshuagraber/digital-poetics'
import { useMemo, type KeyboardEvent } from 'react'
import { i18n } from '#app/i18n/index.ts'

function WheelPoemSegment({
	text,
	geometry,
	color,
	wheelIndex,
	segmentIndex,
	totalSegments,
	onActivate,
	className,
}: SegmentProps) {
	const { path, textPosition, textAngle } = geometry

	// Memoize text processing to avoid recalculating on every render
	const textElement = useMemo(() => {
		if (!text.trim()) return null

		// Calculate font size based on wheel index and text length
		const baseFontSize = Math.max(6, 14 - wheelIndex * 0.5)
		const textLength = text.length
		const fontSize = Math.max(4, baseFontSize - textLength * 0.05) // Reduced impact of text length

		return (
			<text
				x={textPosition.x}
				y={textPosition.y}
				fontSize={fontSize}
				fill="white"
				textAnchor="middle"
				dominantBaseline="middle"
				className="dipo-wheel-text"
			>
				{text}
			</text>
		)
	}, [text, textPosition.x, textPosition.y, wheelIndex])

	const handleKeyDown = (event: KeyboardEvent<SVGGElement>) => {
		if (event.key !== 'Enter' && event.key !== ' ') {
			return
		}

		event.preventDefault()
		onActivate(event)
	}

	const wheel = wheelIndex + 1
	const segment = segmentIndex + 1
	const segmentLabel = text.trim()
		? i18n._('Wheel {wheel}, segment {segment} of {totalSegments}: {text}', {
				wheel,
				segment,
				totalSegments,
				text,
			})
		: i18n._(
				'Wheel {wheel}, segment {segment} of {totalSegments}: Empty segment',
				{ wheel, segment, totalSegments },
			)

	return (
		<g
			className={`dipo-wheel-segment ${className || ''}`}
			tabIndex={0}
			role="button"
			aria-roledescription={i18n._('Wheel segment')}
			aria-label={segmentLabel}
			data-segment-index={segmentIndex}
			onKeyDown={handleKeyDown}
			onMouseDown={(event) => onActivate(event)}
		>
			<path
				d={path}
				fill={color}
				stroke="var(--dipo-border-primary)"
				strokeWidth="1"
				opacity="0.8"
			/>

			{textElement && (
				<g
					transform={`rotate(${textAngle}, ${textPosition.x}, ${textPosition.y})`}
					className="dipo-wheel-text dipo-select-none"
				>
					{textElement}
				</g>
			)}
		</g>
	)
}

export default WheelPoemSegment
