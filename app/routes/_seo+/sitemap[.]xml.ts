import { type ServerBuild, type LoaderFunctionArgs } from 'react-router'
import { getDomainUrl } from '#app/utils/misc.tsx'
import { generateSitemap } from '#app/utils/seo.server.ts'

export async function loader({ request, context }: LoaderFunctionArgs) {
	const serverBuild = (await context.serverBuild) as { build: ServerBuild }
	return generateSitemap(request, serverBuild.build.routes, {
		siteUrl: getDomainUrl(request),
		headers: {
			'Cache-Control':
				process.env.FRAGMENTS_PUBLICATION_V2 === 'true'
					? 'no-store'
					: `public, max-age=${60 * 5}`,
		},
	})
}
