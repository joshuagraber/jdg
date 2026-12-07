import { Link } from 'react-router'
import { GeneralErrorBoundary } from '#app/components/error-boundary.tsx'
import { i18n } from '#app/i18n/index.ts'
import { requireUserId } from '#app/utils/auth.server.ts'
import { type SEOHandle } from '#app/utils/seo.ts'
import { type Route } from './+types/_index'

export async function loader({ request }: Route.LoaderArgs) {
	await requireUserId(request)
}

export const handle: SEOHandle = {
	getSitemapEntries: () => null,
}

export default function Admin() {
	return (
		<div className="container">
			<h1>{i18n._('Admin')}</h1>
			<p>{i18n._('This is the admin page.')}</p>

			<div className="flex flex-col">
				<Link to="fragments">{i18n._('Add or update fragments')}</Link>
				<Link to="cache">{i18n._('Inspect cache')}</Link>
				<Link to="user-created">{i18n._('User-created records')}</Link>
				<Link to="home-links">{i18n._('Manage home links')}</Link>
			</div>
		</div>
	)
}

export const ErrorBoundary = GeneralErrorBoundary
