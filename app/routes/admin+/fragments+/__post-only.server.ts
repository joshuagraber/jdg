export function rejectResourceRead() {
	return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
