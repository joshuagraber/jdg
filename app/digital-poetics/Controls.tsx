import { type ControlsProps } from '@joshuagraber/digital-poetics'
import { i18n } from '#app/i18n/index.ts'

function WheelPoemControls({
	textDistribution,
	resetRotations,
	randomizeRotations,
	onRequestNewText,
	className,
}: ControlsProps) {
	if (!textDistribution) {
		return null
	}

	return (
		<div className={`dipo-controls ${className || ''}`}>
			<div className="dipo-controls__content">
				<div className="dipo-controls__main">
					<h3 className="dipo-controls__title">{i18n._('Controls')}</h3>

					<div className="dipo-controls__actions flex-wrap">
						<button
							onClick={() => {
								if (onRequestNewText) {
									onRequestNewText()
									return
								}
								resetRotations()
							}}
							className="dipo-btn dipo-btn--ghost dipo-btn--small"
							type="button"
						>
							{i18n._('New Text')}
						</button>
						<button
							onClick={resetRotations}
							className="dipo-btn dipo-btn--secondary dipo-btn--small"
							type="button"
						>
							{i18n._('Reset All')}
						</button>
						<button
							onClick={randomizeRotations}
							className="dipo-btn dipo-btn--primary dipo-btn--small"
							type="button"
						>
							{i18n._('Randomize')}
						</button>
					</div>
				</div>
			</div>
		</div>
	)
}

export default WheelPoemControls
