import {
	distributeText,
	getCurrentPoemText,
} from '@joshuagraber/digital-poetics'
import { useMemo } from 'react'
import { i18n } from '#app/i18n/index.ts'
import WheelPoemControls from './Controls.tsx'
import WheelPoemStats from './Stats.tsx'
import WheelPoemTextPreview from './TextPreview.tsx'
import WheelPoem from './WheelPoem.tsx'

type Props = {
	text: string
	wheelSize: number
	rotations: number[]
	onRotate: (rotations: number[]) => void
	onNewText: () => void
}

export default function WheelEditor({
	text,
	wheelSize,
	rotations,
	onRotate,
	onNewText,
}: Props) {
	// The package's useWheelState adds a 500 ms timeout, even on resume.
	const textDistribution = useMemo(
		() => distributeText(text, 10, 10, wheelSize),
		[text, wheelSize],
	)
	const { wheels, metadata } = textDistribution
	const { segmentStats, wheelStats } = metadata
	const currentPoemText = useMemo(
		() => getCurrentPoemText(wheels, rotations),
		[wheels, rotations],
	)

	return (
		<div className="mx-auto flex w-full flex-col gap-8">
			<div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
				<h1 className="self-start text-2xl font-semibold tracking-tight text-foreground">
					{i18n._('Wheel Poem')}
				</h1>
				<WheelPoemControls
					textDistribution={textDistribution}
					onRequestNewText={onNewText}
					resetRotations={() => onRotate(rotations.map(() => 0))}
					randomizeRotations={() =>
						onRotate(rotations.map(() => Math.floor(Math.random() * 10) * 36))
					}
					className="w-full lg:max-w-[26rem]"
				/>
			</div>
			<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]">
				<div className="mx-auto w-full">
					<WheelPoem
						textDistribution={textDistribution}
						rotations={rotations}
						currentPoemText={currentPoemText}
						updateRotation={(index, angle) =>
							onRotate(
								rotations.map((value, i) => (i === index ? angle : value)),
							)
						}
						className="mx-auto w-full"
					/>
				</div>
				<WheelPoemTextPreview
					className="w-full"
					text={currentPoemText}
					isVisible
				/>
			</div>
			<WheelPoemStats
				wheelStats={{
					...segmentStats,
					...wheelStats,
					totalWheels: wheels.length,
					coverage: metadata.coverage,
					averageRotation:
						rotations.reduce((sum, value) => sum + value, 0) / rotations.length,
					averageCharsPerSegment: segmentStats.averageCharsPerFilledSegment,
					averageWordsPerSegment: segmentStats.averageWordsPerFilledSegment,
				}}
				className="w-full"
			/>
		</div>
	)
}
