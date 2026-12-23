import { validateText } from '@joshuagraber/digital-poetics'
import { useEffect, useRef, useState } from 'react'
import { i18n } from '#app/i18n/index.ts'

function WheelPoemTextInput({
	onSubmit,
	className,
}: {
	onSubmit: (text: string) => void
	className?: string
}) {
	const input = useRef<HTMLTextAreaElement>(null)
	const [hasText, setHasText] = useState<boolean | null>(null)
	const [error, setError] = useState('')

	// Keep edits made in the server-rendered textarea while JS was downloading.
	useEffect(() => {
		setHasText(Boolean(input.current?.value.trim()))
	}, [])

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		const text = input.current?.value ?? ''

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
		onSubmit(text)
	}

	const handleClear = () => {
		if (input.current) input.current.value = ''
		setHasText(false)
		setError('')
	}

	return (
		<div className={`dipo-text-input ${className || ''}`}>
			<noscript>{i18n._('Enable JavaScript to create a wheel poem.')}</noscript>
			<form onSubmit={handleSubmit} className="dipo-text-input__form">
				<div className="dipo-text-input__field-group">
					<label htmlFor="text-input" className="dipo-text-input__label">
						{i18n._('Your Text')}
					</label>
					<textarea
						id="text-input"
						ref={input}
						onChange={(e) => setHasText(Boolean(e.target.value.trim()))}
						placeholder={i18n._(
							"Enter your poem, story, or any text you'd like to transform...",
						)}
						className="dipo-text-input__textarea"
						aria-describedby={
							error ? 'text-input-help text-input-error' : 'text-input-help'
						}
						aria-invalid={Boolean(error)}
					/>
					<p id="text-input-help">{i18n._('Enter 100–10,000 characters.')}</p>
					{error && (
						<p
							role="alert"
							id="text-input-error"
							className="dipo-text-input__error"
						>
							{error}
						</p>
					)}
				</div>

				<div className="dipo-text-input__actions flex-wrap">
					<button
						type="submit"
						disabled={!hasText}
						className="dipo-btn dipo-btn--primary dipo-w-full"
					>
						{i18n._('Create Wheel Poem')}
					</button>
					<button
						type="button"
						onClick={handleClear}
						disabled={hasText === null}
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
