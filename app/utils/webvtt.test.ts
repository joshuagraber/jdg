import { expect, test } from 'vitest'
import {
	MAX_CAPTION_UPLOAD_SIZE,
	readWebVtt,
	webVttToTranscript,
} from './webvtt.ts'

test('turns timed, formatted cues into readable text with speaker and sound information', async () => {
	const caption = [
		'\uFEFFWEBVTT My captions',
		'',
		'NOTE An editor-only comment',
		'Ignored line',
		'',
		'STYLE',
		'::cue { color: white; }',
		'',
		'STYLE',
		'00:00.000 --> 00:02.000 line:90%',
		'<v.first Ana><i>Tea</i> &amp; cake &#x1F370;&nbsp;&euro;</v>',
		'[Kettle whistles]',
		'',
		'00:00:01.900 --> 00:00:03.115',
		'<00:00:02.100><ruby>茶<rt>ちゃ</rt></ruby> &lt;3',
	].join('\r\n')
	const source = await readWebVtt(new File([caption], 'French.VTT'))
	expect(source).toContain('WEBVTT My captions\n\nNOTE')
	expect(source).not.toContain('\r')
	expect(webVttToTranscript(source)).toBe(
		'Ana: Tea & cake 🍰 €\n[Kettle whistles]\n\n茶 <3',
	)
})

test('extracts annotations according to their cue tag boundaries', () => {
	const source = [
		'WEBVTT\n\n00:00.000 --> 00:02.000',
		'<v.cast.first   Sam\t<3>Hello</v>',
		'<ruby.first>字<rt.pronunciation><i>じ</i></rt></ruby>',
		'<ruby>茶<rt>ちゃ</ruby> and <rt>ordinary text</rt>.',
	].join('\n')
	expect(webVttToTranscript(source)).toBe(
		'Sam <3: Hello\n字\n茶 and ordinary text.',
	)
})

test('decodes entities as text without combining tokens or interpreting decoded markup', () => {
	const source = [
		'WEBVTT\n\n00:00.000 --> 00:02.000',
		'<v Jo &amp; Lee>&lt;b&gt;literal&#60;/b&#62;</v>',
		'&am<i>p;</i> &lt;3 &amp;amp;',
		'<unknown<rt>visible</rt>',
		'The estimate is < 10 minutes.',
	].join('\n')
	expect(webVttToTranscript(source)).toBe(
		'Jo & Lee: <b>literal</b>\n&amp; <3 &amp;\nvisible\nThe estimate is < 10 minutes.',
	)
})

test.each([
	['<v.', '>Caption text', 'Caption text'],
	['<ruby>Base<rt.', '>unfinished ruby text', 'Base'],
])(
	'extracts text from a maximum-size cue starting with %s',
	async (start, end, expected) => {
		const header = 'WEBVTT\n\n00:00.000 --> 00:02.000\n'
		const classes = '.'.repeat(
			MAX_CAPTION_UPLOAD_SIZE - header.length - start.length - end.length,
		)
		const source = await readWebVtt(
			new File([header, start, classes, end], 'long.vtt'),
		)
		expect(webVttToTranscript(source)).toBe(expected)
	},
)

test.each([
	'1\n00:00:00,000 --> 00:00:02,000\nSRT',
	'WEBVTT\n\nNOTE no timed text',
	'WEBVTT\n\n99:00.000 --> 00:02.000\nInvalid timestamp',
	'WEBVTT\n\n00:02.000 --> 00:01.000\nBackwards timing',
	'WEBVTT\n\n00:00.000 --> 00:01.000\nFirst\n00:01.000 --> 00:02.000\nSecond',
])(
	'rejects an invalid caption file before it can be attached',
	async (source) => {
		await expect(
			readWebVtt(new File([source], 'captions.vtt')),
		).rejects.toMatchObject({ status: 400 })
	},
)

test('rejects unsupported encodings and oversized caption files', async () => {
	await expect(
		readWebVtt(new File([new Uint8Array([0xff])], 'captions.vtt')),
	).rejects.toThrow('UTF-8')
	await expect(
		readWebVtt(
			new File([new Uint8Array(MAX_CAPTION_UPLOAD_SIZE + 1)], 'captions.vtt'),
		),
	).rejects.toMatchObject({ status: 413 })
})
