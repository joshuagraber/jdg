import { type StatsProps } from '@joshuagraber/digital-poetics'
import { i18n } from '#app/i18n/index.ts'

type WheelStats = NonNullable<StatsProps['wheelStats']>
function clampPercentage(value: number) {
	if (Number.isNaN(value)) return 0
	return Math.min(1, Math.max(0, value))
}

function formatPercentage(value: number) {
	return `${Math.round(clampPercentage(value) * 100)}%`
}

function formatWheelFill(
	entry: WheelStats['busiestWheel'],
	segmentsPerWheel: number,
) {
	if (!entry) {
		return '—'
	}

	const denominator = segmentsPerWheel > 0 ? segmentsPerWheel : 10
	return i18n._('Wheel {wheel} • {filled}/{total}', {
		wheel: entry.wheelIndex + 1,
		filled: entry.filledSegments,
		total: denominator,
	})
}

function formatSegmentSummary(segment: WheelStats['longestSegment']) {
	if (!segment) {
		return '—'
	}

	const snippet =
		segment.text.length > 48 ? `${segment.text.slice(0, 45)}…` : segment.text

	return i18n._(
		'Wheel {wheel}, Segment {segment} • {snippet} ({length} chars)',
		{
			wheel: segment.wheelIndex + 1,
			segment: segment.segmentIndex + 1,
			snippet,
			length: segment.length,
		},
	)
}

function WheelPoemStats({ wheelStats, className }: StatsProps) {
	if (!wheelStats) {
		return null
	}

	const segmentsPerWheel =
		wheelStats.totalWheels > 0
			? wheelStats.totalSegments / wheelStats.totalWheels
			: 0
	const occupancy =
		wheelStats.totalSegments > 0
			? wheelStats.filledSegments / wheelStats.totalSegments
			: 0

	return (
		<section
			className={`dipo-wheel-stats ${className || ''}`}
			aria-label={i18n._('Wheel poem statistics')}
		>
			<div className="dipo-wheel-stats__grid">
				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">{i18n._('Coverage')}</span>
					<span className="dipo-wheel-stats__value">
						{formatPercentage(wheelStats.coverage)}
					</span>
					<span className="dipo-wheel-stats__hint">
						{i18n._('Original text used')}
					</span>
				</article>

				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">
						{i18n._('Segments Filled')}
					</span>
					<span className="dipo-wheel-stats__value">
						{wheelStats.filledSegments}/{wheelStats.totalSegments}
					</span>
					<span className="dipo-wheel-stats__hint">
						{i18n._('{percentage} occupancy', {
							percentage: formatPercentage(occupancy),
						})}
					</span>
				</article>

				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">
						{i18n._('Avg Words / Segment')}
					</span>
					<span className="dipo-wheel-stats__value">
						{wheelStats.averageWordsPerSegment.toFixed(1)}
					</span>
					<span className="dipo-wheel-stats__hint">
						{i18n._('Across filled segments')}
					</span>
				</article>

				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">
						{i18n._('Avg Rotation')}
					</span>
					<span className="dipo-wheel-stats__value">
						{wheelStats.averageRotation.toFixed(1)}°
					</span>
					<span className="dipo-wheel-stats__hint">
						{i18n._('Across all wheels')}
					</span>
				</article>

				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">
						{i18n._('Longest Segment')}
					</span>
					<span className="dipo-wheel-stats__value">
						{formatSegmentSummary(wheelStats.longestSegment)}
					</span>
				</article>

				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">
						{i18n._('Shortest Segment')}
					</span>
					<span className="dipo-wheel-stats__value">
						{formatSegmentSummary(wheelStats.shortestSegment)}
					</span>
				</article>

				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">
						{i18n._('Busiest Wheel')}
					</span>
					<span className="dipo-wheel-stats__value">
						{formatWheelFill(wheelStats.busiestWheel, segmentsPerWheel)}
					</span>
					<span className="dipo-wheel-stats__hint">
						{i18n._('Average {average} filled', {
							average: wheelStats.averageFilledPerWheel.toFixed(1),
						})}
					</span>
				</article>

				<article className="dipo-wheel-stats__card">
					<span className="dipo-wheel-stats__label">
						{i18n._('Sparsest Wheel')}
					</span>
					<span className="dipo-wheel-stats__value">
						{formatWheelFill(wheelStats.sparsestWheel, segmentsPerWheel)}
					</span>
				</article>
			</div>
		</section>
	)
}

export default WheelPoemStats
