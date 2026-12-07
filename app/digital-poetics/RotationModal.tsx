import {
	useFocusTrap,
	type RotationModalProps,
} from '@joshuagraber/digital-poetics'
import { useEffect, useRef } from 'react'
import { i18n } from '#app/i18n/index.ts'

function WheelPoemRotationModal({
	isVisible,
	position,
	wheelColor,
	onRotateLeft,
	onRotateRight,
	onClose,
	className,
}: RotationModalProps) {
	const modalContentRef = useRef<HTMLDivElement>(null)

	// Close modal when clicking outside
	useEffect(() => {
		const handleClickOutside = (e: MouseEvent) => {
			if (isVisible && e.target instanceof Element) {
				if (!e.target.closest('.dipo-rotation-modal__content')) {
					onClose()
				}
			}
		}

		if (isVisible) {
			document.addEventListener('mousedown', handleClickOutside)
			return () => document.removeEventListener('mousedown', handleClickOutside)
		}
	}, [isVisible, onClose])

	useFocusTrap(modalContentRef, isVisible, {
		onEscape: onClose,
		returnFocus: false,
	})

	if (!isVisible || !position) {
		return null
	}

	return (
		<div
			className={`dipo-rotation-modal ${className || ''}`}
			style={{ pointerEvents: 'auto' }}
		>
			<div
				ref={modalContentRef}
				className="dipo-rotation-modal__content"
				role="dialog"
				aria-modal="true"
				aria-labelledby="dipo-rotation-modal-title"
				tabIndex={-1}
				style={{
					position: 'absolute',
					left: Math.min(position.x, window.innerWidth - 200),
					top: Math.min(position.y, window.innerHeight - 100),
					transform: 'translate(-50%, -100%)',
					marginTop: '-10px',
					display: 'flex',
					flexDirection: 'column',
				}}
			>
				<button
					onClick={onClose}
					aria-label={i18n._('Close')}
					className="dipo-rotation-modal__btn dipo-rotation-modal__btn--close"
				>
					✕
				</button>
				<h3 id="dipo-rotation-modal-title" style={{ marginBlockStart: 0 }}>
					{i18n._('Rotate wheel')}
				</h3>
				<button
					onClick={onRotateLeft}
					className="dipo-rotation-modal__btn"
					style={{
						backgroundColor: wheelColor,
						border: `1px solid var(--dipo-text-primary)`,
						opacity: '0.8',
						display: 'flex',
						justifyContent: 'space-between',
					}}
					onMouseEnter={(e) => {
						e.currentTarget.style.backgroundColor = wheelColor
						e.currentTarget.style.opacity = '1'
					}}
					onMouseLeave={(e) => {
						e.currentTarget.style.backgroundColor = wheelColor
						e.currentTarget.style.opacity = '0.8'
					}}
				>
					<svg
						className="dipo-rotation-modal__icon"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
					>
						<path
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeWidth={2}
							d="M15 19l-7-7 7-7"
						/>
					</svg>
					{i18n._('Counter-clockwise')}
				</button>

				<button
					onClick={onRotateRight}
					className="dipo-rotation-modal__btn"
					style={{
						backgroundColor: wheelColor,
						border: `1px solid var(--dipo-text-primary)`,
						opacity: '0.8',
						display: 'flex',
						justifyContent: 'space-between',
					}}
					onMouseEnter={(e) => {
						e.currentTarget.style.backgroundColor = wheelColor
						e.currentTarget.style.opacity = '1'
					}}
					onMouseLeave={(e) => {
						e.currentTarget.style.backgroundColor = wheelColor
						e.currentTarget.style.opacity = '0.8'
					}}
				>
					{i18n._('Clockwise')}
					<svg
						className="dipo-rotation-modal__icon"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
					>
						<path
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeWidth={2}
							d="M9 5l7 7-7 7"
						/>
					</svg>
				</button>
			</div>
		</div>
	)
}

export default WheelPoemRotationModal
