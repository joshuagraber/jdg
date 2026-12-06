type Alternate = { locale: string; slug: string }

export function getPublicFragmentPath(locale: string, slug: string) {
	// React Router reserves the literal .data suffix for loader requests.
	const segment = encodeURIComponent(slug).replace(/\.data$/, '%2Edata')
	return locale === 'en'
		? `/fragments/${segment}`
		: `/fragments/${encodeURIComponent(locale)}/${segment}`
}

export function getPublicFragmentSeoLinks({
	url,
	alternates,
}: {
	url: URL
	alternates: Alternate[]
}) {
	const canonical = new URL(url)
	canonical.search = ''
	canonical.hash = ''

	const seen = new Set<string>()
	const links = alternates.flatMap((alternate) => {
		const normalizedLocale = alternate.locale.trim()
		if (!normalizedLocale || seen.has(normalizedLocale)) return []
		seen.add(normalizedLocale)
		const path = getPublicFragmentPath(normalizedLocale, alternate.slug)
		return [
			{
				tagName: 'link' as const,
				rel: 'alternate',
				hrefLang: normalizedLocale,
				href: new URL(path, canonical).toString(),
			},
		]
	})

	const english = alternates.find((alternate) => alternate.locale === 'en')
	return [
		{
			tagName: 'link' as const,
			rel: 'canonical',
			href: canonical.toString(),
		},
		...links,
		...(english
			? [
					{
						tagName: 'link' as const,
						rel: 'alternate',
						hrefLang: 'x-default',
						href: new URL(
							getPublicFragmentPath('en', english.slug),
							canonical,
						).toString(),
					},
				]
			: []),
	]
}
