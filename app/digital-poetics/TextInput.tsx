import {
	validateText,
	type TextInputProps,
} from '@joshuagraber/digital-poetics'
import { useState } from 'react'
import { i18n } from '#app/i18n/index.ts'

function WheelPoemTextInput({
	processText,
	isProcessing,
	onTextProcessed,
	className,
}: TextInputProps) {
	const [text, setText] = useState('')
	const [error, setError] = useState('')

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()

		const validation = validateText(text)
		if (!validation.isValid) {
			switch (validation.error) {
				case 'Please enter some text':
					setError(i18n._('Please enter some text'))
					break
				case 'Text is too short. Please enter at least 100 characters.':
					setError(
						i18n._('Text is too short. Please enter at least 100 characters.'),
					)
					break
				case 'Text is too long. Please enter less than 10,000 characters.':
					setError(i18n._('Enter no more than 10,000 characters.'))
					break
				default:
					setError(i18n._('Invalid text'))
			}
			return
		}

		setError('')
		await processText(text)
		onTextProcessed()
	}

	const handleClear = () => {
		setText('')
		setError('')
	}

	return (
		<div className={`dipo-text-input ${className || ''}`}>
			<form onSubmit={handleSubmit} className="dipo-text-input__form">
				<div className="dipo-text-input__field-group">
					<label htmlFor="text-input" className="dipo-text-input__label">
						{i18n._('Your Text')}
					</label>
					<textarea
						id="text-input"
						value={text}
						onChange={(e) => setText(e.target.value)}
						placeholder={i18n._(
							"Enter your poem, story, or any text you'd like to transform...",
						)}
						className="dipo-text-input__textarea"
						disabled={isProcessing}
						aria-describedby={
							error ? 'text-input-help text-input-error' : 'text-input-help'
						}
						aria-invalid={Boolean(error)}
					/>
					<p id="text-input-help">{i18n._('Enter 100–10,000 characters.')}</p>
					{error && (
						<p id="text-input-error" className="dipo-text-input__error">
							{error}
						</p>
					)}
				</div>

				<div className="dipo-text-input__actions flex-wrap">
					<button
						type="submit"
						disabled={isProcessing || !text.trim()}
						className="dipo-btn dipo-btn--primary dipo-w-full"
					>
						{isProcessing
							? i18n._('Processing...')
							: i18n._('Create Wheel Poem')}
					</button>
					<button
						type="button"
						onClick={handleClear}
						disabled={isProcessing}
						className="dipo-btn dipo-btn--secondary"
					>
						{i18n._('Clear')}
					</button>
				</div>
			</form>
		</div>
	)
}

export default WheelPoemTextInput
