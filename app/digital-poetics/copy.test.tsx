// @vitest-environment jsdom
import { fireEvent, render, screen, cleanup } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import TextInput from './TextInput.tsx'
import TextPreview from './TextPreview.tsx'

afterEach(() => cleanup())

test('uses singular and plural counts for a poem', () => {
	const { rerender } = render(<TextPreview text="a" isVisible />)
	expect(screen.getByText('1 line, 1 character')).toBeTruthy()
	rerender(<TextPreview text={'a\nb'} isVisible />)
	expect(screen.getByText('2 lines, 3 characters')).toBeTruthy()
})

test('the text limit accepts 10,000 characters and explains when it is exceeded', () => {
	const processText = vi.fn()
	render(<TextInput onSubmit={processText} />)
	const input = screen.getByLabelText('Your Text')
	expect(screen.getByText('Enter 100–10,000 characters.')).toBeTruthy()
	fireEvent.change(input, { target: { value: 'a'.repeat(10_001) } })
	fireEvent.click(screen.getByRole('button', { name: 'Create Wheel Poem' }))
	expect(screen.getByText('Enter no more than 10,000 characters.')).toBeTruthy()
	fireEvent.change(input, { target: { value: 'a'.repeat(10_000) } })
	fireEvent.click(screen.getByRole('button', { name: 'Create Wheel Poem' }))
	expect(processText).toHaveBeenCalledExactlyOnceWith('a'.repeat(10_000))
})
