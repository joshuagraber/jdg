import closeWithGrace from 'close-with-grace'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { handlers as githubHandlers } from './github.ts'
import { handlers as resendHandlers } from './resend.ts'

export const server = setupServer(...resendHandlers, ...githubHandlers)

// Publication previews are fetched by the loaders, before browser routes can intercept them.
if (process.env.I18N_TEST_DIR) {
	server.use(
		http.get(
			/^https:\/\/www\.(post-gazette\.com|theadroitjournal\.org|artreview\.com|mrbullbull\.com)\//,
			() => new HttpResponse('<title>Sample publication</title>'),
		),
	)
}

server.listen({
	onUnhandledRequest(request, print) {
		// Do not print warnings on unhandled requests to https://<:userId>.ingest.us.sentry.io/api/
		// Note: a request handler with passthrough is not suited with this type of url
		//       until there is a more permissible url catching system
		//       like requested at https://github.com/mswjs/msw/issues/1804
		if (request.url.includes('.sentry.io')) {
			return
		}
		// Print the regular MSW unhandled request warning otherwise.
		print.warning()
	},
})

if (process.env.NODE_ENV !== 'test') {
	console.info('🔶 Mock server installed')

	closeWithGrace(() => {
		server.close()
	})
}
