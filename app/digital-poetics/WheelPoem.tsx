import {
	type WheelPoemProps,
	calculateOptimalWheelSize,
	getWheelColor,
} from '@joshuagraber/digital-poetics'
import { useRef, useEffect, useState } from 'react'
import { i18n } from '#app/i18n/index.ts'
import WheelPoemRotationModal from './RotationModal.tsx'
import Wheel from './Wheel.tsx'

function WheelPoem({
	textDistribution,
	rotations,
	updateRotation,
	isProcessing,
	currentPoemText,
	className,
}: WheelPoemProps) {
	const containerRef = useRef<HTMLDivElement>(null)
	const [wheelSize, setWheelSize] = useState(300)
	const [modalState, setModalState] = useState<{
		isVisible: boolean
		position: { x: number; y: number } | null
		wheelIndex: number | null
		wheelColor: string
		triggerElement: Element | null
	}>({
		isVisible: false,
		position: null,
		wheelIndex: null,
		wheelColor: '#3b82f6',
		triggerElement: null,
	})

	useEffect(() => {
		const updateSize = () => {
			if (containerRef.current) {
				const { width, height } = containerRef.current.getBoundingClientRect()
				const optimalSize = calculateOptimalWheelSize(width, height)
				setWheelSize(optimalSize)
			}
		}

		updateSize()
		window.addEventListener('resize', updateSize)
		return () => window.removeEventListener('resize', updateSize)
	}, [])

	const handleWheelClick = (
		wheelIndex: number,
		position: { x: number; y: number },
		triggerElement?: Element | null,
	) => {
		const wheelColor = getWheelColor(wheelIndex)
		setModalState({
			isVisible: true,
			position,
			wheelIndex,
			wheelColor,
			triggerElement:
				triggerElement ??
				(document.activeElement instanceof Element
					? document.activeElement
					: null),
		})
	}

	const handleRotateLeft = () => {
		if (modalState.wheelIndex !== null) {
			const currentRotation = rotations[modalState.wheelIndex] || 0
			const newRotation = (currentRotation - 36 + 360) % 360
			updateRotation(modalState.wheelIndex, newRotation)
		}
	}

	const handleRotateRight = () => {
		if (modalState.wheelIndex !== null) {
			const currentRotation = rotations[modalState.wheelIndex] || 0
			const newRotation = (currentRotation + 36) % 360
			updateRotation(modalState.wheelIndex, newRotation)
		}
	}

	const closeModal = () => {
		const target = modalState.triggerElement
		setModalState((prev) => ({
			...prev,
			isVisible: false,
			triggerElement: null,
		}))
		if (target instanceof HTMLElement || target instanceof SVGElement) {
			target.focus()
		}
	}

	if (!textDistribution) {
		return (
			<div className={`dipo-wheel-poem__empty-state ${className || ''}`}>
				<div className="dipo-wheel-poem__empty-content">
					<div className="dipo-wheel-poem__empty-icon">🎡</div>
					<p className="dipo-wheel-poem__empty-title">
						{i18n._('No text loaded yet')}
					</p>
					<p className="dipo-wheel-poem__empty-subtitle">
						{i18n._('Enter some text to create your wheel poem')}
					</p>
				</div>
			</div>
		)
	}

	if (isProcessing) {
		return (
			<div className={`dipo-wheel-poem__loading-state ${className || ''}`}>
				<div className="dipo-wheel-poem__loading-content">
					<div className="dipo-wheel-poem__loading-icon">⚙️</div>
					<p className="dipo-wheel-poem__loading-title">
						{i18n._('Processing your text...')}
					</p>
					<p className="dipo-wheel-poem__loading-subtitle">
						{i18n._('Creating the wheel distribution')}
					</p>
				</div>
			</div>
		)
	}

	const centerX = wheelSize
	const centerY = wheelSize
	const liveRegionMessage = currentPoemText
		? i18n._('Current wheel poem text: {text}', { text: currentPoemText })
		: i18n._('Wheel poem text is empty.')

	return (
		<div
			ref={containerRef}
			className={`dipo-wheel-poem__container ${className || ''}`}
			data-wheel-container
		>
			<svg
				width="100%"
				height="100%"
				className="dipo-wheel-poem__svg"
				viewBox={`0 0 ${wheelSize * 2} ${wheelSize * 2}`}
			>
				{textDistribution.wheels.map((wheelSegments, wheelIndex) => (
					<Wheel
						key={wheelIndex}
						wheelIndex={wheelIndex}
						segments={wheelSegments}
						rotation={rotations[wheelIndex] || 0}
						centerX={centerX}
						centerY={centerY}
						maxRadius={wheelSize}
						totalWheels={textDistribution.wheels.length}
						onWheelClick={handleWheelClick}
					/>
				))}
			</svg>

			<span
				className="dipo-visually-hidden"
				aria-live="polite"
				aria-atomic="true"
				role="status"
			>
				{liveRegionMessage}
			</span>

			<WheelPoemRotationModal
				isVisible={modalState.isVisible}
				position={modalState.position}
				wheelColor={modalState.wheelColor}
				onRotateLeft={handleRotateLeft}
				onRotateRight={handleRotateRight}
				onClose={closeModal}
			/>
		</div>
	)
}

export default WheelPoem
