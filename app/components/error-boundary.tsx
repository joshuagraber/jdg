import { captureRemixErrorBoundaryError } from '@sentry/remix'
import {
	type ErrorResponse,
	isRouteErrorResponse,
	useParams,
	useRouteError,
} from 'react-router'
import { i18n } from '#app/i18n/index.ts'

type StatusHandler = (info: {
	error: ErrorResponse
	params: Record<string, string | undefined>
}) => JSX.Element | null

export function GeneralErrorBoundary({
	defaultStatusHandler = ({ error }) => (
		<p>
			{i18n._('{status} {details}', {
				status: error.status,
				details:
					error.status === 404 && error.data === 'Not found'
						? i18n._('Not found')
						: typeof error.data === 'string'
							? error.data
							: i18n._('Unknown Error'),
			})}
		</p>
	),
	statusHandlers,
	unexpectedErrorHandler = () => <p>{i18n._('Unknown Error')}</p>,
}: {
	defaultStatusHandler?: StatusHandler
	statusHandlers?: Record<number, StatusHandler>
	unexpectedErrorHandler?: (error: unknown) => JSX.Element | null
}) {
	const error = useRouteError()
	captureRemixErrorBoundaryError(error)
	const params = useParams()

	if (typeof document !== 'undefined') {
		console.error(error)
	}

	return (
		<div className="container flex items-center justify-center p-20 text-h2">
			{isRouteErrorResponse(error)
				? (statusHandlers?.[error.status] ?? defaultStatusHandler)({
						error,
						params,
					})
				: unexpectedErrorHandler(error)}
		</div>
	)
}
