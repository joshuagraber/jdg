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
