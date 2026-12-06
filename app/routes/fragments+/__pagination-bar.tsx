import { Link, useSearchParams } from 'react-router'
import type { ReactNode } from 'react'
import { Icon } from '#app/components/ui/icon.tsx'
import { siteCopy } from '#app/content/site-copy.ts'
import { i18n } from '#app/i18n/index.ts'
import { cn } from '#app/utils/misc.tsx'
import { setSearchParamsString } from './__util'

const paginationLinkClasses =
	'inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-sm text-foreground underline decoration-transparent underline-offset-4 transition hover:decoration-current focus-visible:decoration-current focus-visible:outline-none'
const paginationDisabledClasses = 'pointer-events-none opacity-40'

function BoundaryControl({
	search,
	disabled,
	label,
	children,
}: {
	search: string
	disabled: boolean
	label: string
	children: ReactNode
}) {
	const content = (
		<>
			<span className="sr-only">{label}</span>
			{children}
		</>
	)
	const className = cn(
		paginationLinkClasses,
		disabled && paginationDisabledClasses,
	)

	if (disabled) {
		return (
			<span aria-disabled="true" className={className}>
				{content}
			</span>
		)
	}

	return (
		<Link to={{ search }} prefetch="intent" className={className}>
			{content}
		</Link>
	)
}

export function PaginationBar({
	total,
	top,
	skip,
}: {
	total: number
	top: number
	skip: number
}) {
	const [searchParams] = useSearchParams()

	const totalPages = Math.max(1, Math.ceil(total / top))
	const currentPage = Math.max(
		1,
		Math.min(Math.floor(skip / top) + 1, totalPages),
	)
	const maxPages = 3
	const halfMaxPages = Math.floor(maxPages / 2)
	const isFirstPage = currentPage === 1
	const isLastPage = currentPage === totalPages

	const pages = maxPages < totalPages ? maxPages : totalPages
	const pageNumbers = [] as Array<number>

	if (currentPage <= halfMaxPages) {
		for (let i = 1; i <= pages; i++) {
			pageNumbers.push(i)
		}
	} else if (currentPage >= totalPages - halfMaxPages) {
		for (let i = totalPages - pages + 1; i <= totalPages; i++) {
			pageNumbers.push(i)
		}
	} else {
		for (
			let i = currentPage - halfMaxPages;
			i <= currentPage + halfMaxPages;
			i++
		) {
			pageNumbers.push(i)
		}
	}

	if (total <= top) return null

	return (
		<nav
			aria-label={siteCopy.pagination.navigation}
			className="flex flex-wrap items-center gap-1"
		>
			<BoundaryControl
				search={setSearchParamsString(searchParams, { skip: 0 })}
				disabled={isFirstPage}
				label={siteCopy.pagination.first}
			>
				<Icon name="double-arrow-left" />
			</BoundaryControl>

			<BoundaryControl
				search={setSearchParamsString(searchParams, {
					skip: Math.max(skip - top, 0),
				})}
				disabled={isFirstPage}
				label={siteCopy.pagination.previous}
			>
				<Icon name="arrow-left" />
			</BoundaryControl>

			{pageNumbers.map((pageNumber) => {
				const pageSkip = (pageNumber - 1) * top
				const isCurrentPage = pageNumber === currentPage
				if (isCurrentPage) {
					return (
						<span
							key={`${pageNumber}-active`}
							aria-current="page"
							className="inline-flex min-h-11 min-w-11 items-center justify-center border-b border-foreground px-2 text-sm text-foreground"
						>
							<span className="sr-only">
								{i18n._('Page {pageNumber}, current page', { pageNumber })}
							</span>
							<span aria-hidden="true">{pageNumber}</span>
						</span>
					)
				} else {
					return (
						<Link
							key={pageNumber}
							to={{
								search: setSearchParamsString(searchParams, {
									skip: pageSkip,
								}),
							}}
							prefetch="intent"
							className={paginationLinkClasses}
						>
							{pageNumber}
						</Link>
					)
				}
			})}
			<BoundaryControl
				search={setSearchParamsString(searchParams, { skip: skip + top })}
				disabled={isLastPage}
				label={siteCopy.pagination.next}
			>
				<Icon name="arrow-right" />
			</BoundaryControl>
			<BoundaryControl
				search={setSearchParamsString(searchParams, {
					skip: (totalPages - 1) * top,
				})}
				disabled={isLastPage}
				label={siteCopy.pagination.last}
			>
				<Icon name="double-arrow-right" />
			</BoundaryControl>
		</nav>
	)
}
