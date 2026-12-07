import { type TextPreviewProps } from '@joshuagraber/digital-poetics'
import { i18n } from '#app/i18n/index.ts'

function WheelPoemTextPreview({
	text,
	isVisible,
	className,
}: TextPreviewProps) {
	if (!isVisible) {
		return null
	}

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(text)
			// You could add a toast notification here
		} catch (err) {
			console.error('Failed to copy text:', err)
		}
	}

	return (
		<div className={`dipo-text-preview ${className || ''}`}>
			<div className="dipo-text-preview__header">
				<h3 className="dipo-text-preview__title">{i18n._('Current Poem')}</h3>
				<button onClick={handleCopy} className="dipo-text-preview__copy-btn">
					{i18n._('Copy')}
				</button>
			</div>

			<div className="dipo-text-preview__content">
				<pre className="dipo-text-preview__text">
					{text || i18n._('No text to display')}
				</pre>
			</div>

			{text && (
				<div className="dipo-text-preview__stats">
					{i18n._(
						'{lines, plural, one {# line} other {# lines}}, {characters, plural, one {# character} other {# characters}}',
						{
							lines: text.split('\n').filter((line) => line.trim()).length,
							characters: text.length,
						},
					)}
				</div>
			)}
		</div>
	)
}

export default WheelPoemTextPreview
