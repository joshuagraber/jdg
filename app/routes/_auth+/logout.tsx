import { redirect, type ActionFunctionArgs } from 'react-router'
import { logout } from '#app/utils/auth.server.ts'
import { clearFragmentDrafts } from '../admin+/fragments+/__draft-recovery'
import { type Route } from './+types/logout'

export async function loader() {
	return redirect('/')
}

export async function action({ request }: ActionFunctionArgs) {
	return logout({ request })
}

export async function clientAction({ serverAction }: Route.ClientActionArgs) {
	try {
		return await serverAction()
	} catch (error) {
		if (error instanceof Response && error.headers.get('Location') === '/') {
			clearFragmentDrafts()
		}
		throw error
	}
}
