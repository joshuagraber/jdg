import { Outlet } from 'react-router'
import { Icon } from '#app/components/ui/icon.tsx'
import { i18n } from '#app/i18n/index.ts'
import { type VerificationTypes } from '#app/routes/_auth+/verify.tsx'
import { type SEOHandle } from '#app/utils/seo.ts'
import { type BreadcrumbHandle } from './profile.tsx'

export const handle: BreadcrumbHandle & SEOHandle = {
	breadcrumb: () => <Icon name="lock-closed">{i18n._('2FA')}</Icon>,
	getSitemapEntries: () => null,
}

export const twoFAVerificationType = '2fa' satisfies VerificationTypes

export default function TwoFactorRoute() {
	return <Outlet />
}
