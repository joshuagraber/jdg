import { decodeHTMLStrict } from 'entities'

export const MAX_CAPTION_UPLOAD_SIZE = 256 * 1024

export class WebVttError extends Error {
	constructor(
		message: string,
		readonly status = 400,
	) {
		super(message)
	}
}

export function getPostVideoCaptionsSource(videoId: string) {
	return `/resources/post-video-captions/${encodeURIComponent(videoId)}`
}

const timestamp = String.raw`(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})`
const cueTiming = new RegExp(
	`^${timestamp}[ \t]+-->[ \t]+${timestamp}(?:[ \t]+[^\n]*)?$`,
)

function milliseconds(parts: string[]) {
	const [hours = '0', minutes, seconds, fraction] = parts
	return (
		((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 +
		Number(fraction)
	)
}

function parseWebVtt(source: string) {
	const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
	if (normalized.includes('\0')) {
		throw new WebVttError('Captions must be a UTF-8 WebVTT file.')
	}
	const [header, ...blocks] = normalized.split(/\n{2,}/)
	if (
		!/^WEBVTT(?:[ \t][^\n]*)?\n?$/.test(header ?? '') ||
		header?.includes('-->')
	) {
		throw new WebVttError('Captions must begin with WEBVTT and a blank line.')
	}

	const cues: string[] = []
	let lastStart = 0
	for (const block of blocks) {
		const [first, second, ...remaining] = block.split('\n')
		if (!block.trim()) continue
		if (/^NOTE(?:[ \t]|$)/.test(first ?? '')) continue
		if (
			cues.length === 0 &&
			!second?.includes('-->') &&
			/^(?:STYLE|REGION)[ \t]*$/.test(first ?? '')
		)
			continue
		const hasIdentifier = !first?.includes('-->')
		const match = cueTiming.exec((hasIdentifier ? second : first) ?? '')
		if (!match) throw new WebVttError('Captions contain invalid cue timing.')
		const start = milliseconds(match.slice(1, 5))
		const end = milliseconds(match.slice(5, 9))
		if (!Number.isSafeInteger(end) || start < lastStart || end <= start) {
			throw new WebVttError(
				'List caption cues in start-time order and end each cue after it starts.',
			)
		}
		const cue = (hasIdentifier ? remaining : [second, ...remaining])
			.join('\n')
			.trim()
		if (cue.includes('-->')) {
			throw new WebVttError('Separate each caption cue with a blank line.')
		}
		lastStart = start
		cues.push(cue)
	}
	if (!cues.some(Boolean)) {
		throw new WebVttError('Captions need at least one cue with text.')
	}
	return { vtt: normalized, cues }
}

export async function readWebVtt(file: Blob) {
	if (file.size > MAX_CAPTION_UPLOAD_SIZE) {
		throw new WebVttError('Captions must be 256 KB or smaller.', 413)
	}
	if (file instanceof File && !/\.vtt$/i.test(file.name)) {
		throw new WebVttError('Choose a WebVTT captions file ending in .vtt.')
	}
	let source: string
	try {
		source = new TextDecoder('utf-8', { fatal: true }).decode(
			await file.arrayBuffer(),
		)
	} catch {
		throw new WebVttError('Captions must be saved as UTF-8 text.')
	}
	return parseWebVtt(source).vtt
}

function cueToText(cue: string) {
	const text: string[] = []
	const openTags: string[] = []
	let rubyTextDepth = 0
	let position = 0
	while (position < cue.length) {
		const start = cue.indexOf('<', position)
		const end = start === -1 ? -1 : cue.indexOf('>', start + 1)
		// Decode each text token separately so tags cannot join fragments of an entity.
		if (rubyTextDepth === 0) {
			text.push(
				decodeHTMLStrict(cue.slice(position, end === -1 ? undefined : start)),
			)
		}
		if (end === -1) break
		const tag = cue.slice(start + 1, end)
		position = end + 1
		const current = openTags.at(-1)
		if (tag.startsWith('/')) {
			if (current && tag === `/${current}`) {
				openTags.pop()
				if (current === 'rt') rubyTextDepth--
			} else if (current === 'rt' && tag === '/ruby') {
				openTags.pop()
				openTags.pop()
				rubyTextDepth--
			}
			continue
		}

		const name = /^(c|i|b|u|ruby|rt|v|lang)(?:[. \t\n\f]|$)/.exec(tag)?.[1]
		if (!name || (name === 'rt' && current !== 'ruby')) continue
		openTags.push(name)
		if (name === 'rt') rubyTextDepth++
		if (name === 'v' && rubyTextDepth === 0) {
			const annotationStart = tag.search(/[ \t\n\f]/)
			if (annotationStart === -1) continue
			const speaker = decodeHTMLStrict(tag.slice(annotationStart))
				.replace(/[ \t\n\f]+/g, ' ')
				.trim()
			if (speaker) text.push(`${speaker}: `)
		}
	}
	return text.join('').replaceAll('\u00a0', ' ').trim()
}

export function webVttToTranscript(source: string) {
	return parseWebVtt(source).cues.map(cueToText).filter(Boolean).join('\n\n')
}
