import { prisma } from '#app/utils/db.server.ts'
import { IMMUTABLE_CACHE_CONTROL } from '#app/utils/s3.server.ts'
import { type Route } from './+types/post-video-captions.$videoId'

export async function loader({ params }: Route.LoaderArgs) {
	// Hiding media in the library leaves published videos and captions available.
	const captions = await prisma.postVideoCaption.findUnique({
		where: { videoId: params.videoId },
		select: { vtt: true, language: true },
	})
	if (!captions) throw new Response('Not found', { status: 404 })
	return new Response(captions.vtt, {
		headers: {
			'Cache-Control': IMMUTABLE_CACHE_CONTROL,
			'Content-Language': captions.language,
			'Content-Type': 'text/vtt; charset=utf-8',
			'X-Content-Type-Options': 'nosniff',
		},
	})
}
