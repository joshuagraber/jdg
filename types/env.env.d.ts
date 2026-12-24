import 'react-router'

/// <reference types="vite/client" />
/// <reference types="@remix-run/node" />

declare module '*.mdx' {
	let MDXComponent: (props: any) => JSX.Element
	export const frontmatter: any
	export default MDXComponent
}

declare module 'react-router' {
	interface AppLoadContext {
		isDataRequest?: boolean
		cspNonce: string
		serverBuild: ServerBuild
	}
}

export {}
