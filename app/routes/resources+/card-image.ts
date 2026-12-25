import { type LoaderFunctionArgs } from 'react-router'
import { cardImageResponse } from '#app/utils/card-image.server.ts'

export function loader({ request }: LoaderFunctionArgs) {
	return cardImageResponse(request)
}
