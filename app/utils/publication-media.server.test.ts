import { afterEach, expect, test, vi } from 'vitest'
import {
	parseManagedMedia,
	resolveMediaManifest,
} from './publication-media.server.ts'

afterEach(() => vi.unstubAllEnvs())

test('tracks references in parsed Markdown, MDX, and configured media URLs', () => {
	vi.stubEnv('ASSET_BASE_URL', 'https://cdn.example.org/assets/')
	const content = [
		'---\nnote: /resources/post-images/frontmatter\n---',
		'![Image by reference][photo]',
		'[photo]: /resources/post-images/reference?size=large',
		'[unused]: /resources/post-images/unused',
		'![Image](//www.joshuadgraber.com/resources/post-images/absolute)',
		'![External](https://example.org/resources/post-images/external)',
		'![CDN image](https://cdn.example.org/assets/images/a%20b.webp)',
		'![Similar path](https://cdn.example.org/assets-other/images/external.webp)',
		'<video controls poster={"/resources/post-images/poster"}><source src="/resources/post-videos/movie" /></video>',
		'::preview{url="https://example.org" image="/resources/post-images/inline"}',
		'`/resources/post-images/code`',
	].join('\n\n')
	expect(parseManagedMedia(content)).toEqual(
		expect.arrayContaining([
			{ type: 'image', field: 'id', value: 'reference' },
			{ type: 'image', field: 'id', value: 'absolute' },
			{ type: 'image', field: 's3Key', value: 'images/a b.webp' },
			{ type: 'image', field: 'id', value: 'poster' },
			{ type: 'video', field: 'id', value: 'movie' },
			{ type: 'image', field: 'id', value: 'inline' },
		]),
	)
	expect(parseManagedMedia(content)).toHaveLength(6)
})

test('tracks responsive image candidates and static JSX template literals', () => {
	vi.stubEnv('ASSET_BASE_URL', 'https://cdn.example.org/assets/')
	const content = [
		'<img alt="" src={`/resources/post-images/template`} srcSet="/resources/post-images/standard 1x,/resources/post-images/dense 2x" />',
		'<picture><source srcSet={`data:image/png;base64,AA== 1x, https://cdn.example.org/assets/images/a,b.webp 2x`} /><img alt="" /></picture>',
		'<img alt="" srcSet="/resources/post-images/bare, /resources/post-images/fallback" />',
		'<img alt="" src={`/resources/post-images/dynamic-${1}`} />',
	].join('\n\n')

	expect(parseManagedMedia(content)).toEqual([
		{ type: 'image', field: 'id', value: 'template' },
		{ type: 'image', field: 'id', value: 'standard' },
		{ type: 'image', field: 'id', value: 'dense' },
		{ type: 'image', field: 's3Key', value: 'images/a,b.webp' },
		{ type: 'image', field: 'id', value: 'bare' },
		{ type: 'image', field: 'id', value: 'fallback' },
	])
})

test('retains the related video and validates a managed captions reference', () => {
	const source =
		'<video controls src="/resources/post-videos/movie"><track kind="captions" src="/resources/post-video-captions/voice" srcLang="fr" /></video>'
	const references = parseManagedMedia(source)
	const movie = {
		id: 'movie',
		s3Key: 'videos/movie.mp4',
		contentType: 'video/mp4',
		deletedAt: null,
	}
	const voice = { ...movie, id: 'voice' }
	expect(
		resolveMediaManifest(references, null, [], [movie, voice]).issues,
	).toEqual(['The captions for video "voice" were not found.'])
	expect(
		resolveMediaManifest(
			references,
			null,
			[],
			[movie, { ...voice, captions: { language: 'fr' } }],
		),
	).toEqual({
		images: [],
		videos: [{ videoId: 'movie' }, { videoId: 'voice' }],
		issues: [],
	})
})
