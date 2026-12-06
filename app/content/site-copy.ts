/**
 * App-owned copy lives here so the route components stay structural.
 * This is the first seam for the future locale catalog; post and publication
 * content remains data-backed until the fragments i18n spike.
 */
export const siteCopy = {
	site: {
		name: 'Joshua D. Graber',
		shortName: 'JDG',
		description: 'writing | programming | editing',
		footer: '© Joshua D. Graber',
	},
	nav: {
		writing: 'Writing',
		fragments: 'Fragments',
		experiments: 'Experiments',
		software: 'Software',
		editing: 'Editing',
		contact: 'Contact',
		admin: 'Admin',
	},
	theme: {
		change: 'Change theme',
		light: 'Light',
		dark: 'Dark',
		system: 'System',
	},
	pagination: {
		navigation: 'Pagination',
		first: 'First page',
		previous: 'Previous page',
		next: 'Next page',
		last: 'Last page',
		current: 'current page',
	},
	home: {
		greeting: 'Hi, I’m Joshua.',
		intro: 'I create writing, collage art, and software. I have done a lot of jobs.',
		aside:
			'This is a home for sharing creative work I’m playing with and thinking through, and sharing projects I\'m proud of.',
		writingLabel: 'Writing',
		writingHeading: 'Essays, stories, and audio work',
		writingDescription:
			'Fiction, poetry, essays, and genre-bending work, alongside audio documentary and other collaborations.',
		publicationHeading: 'Recent publications',
		exploreWriting: 'Explore the writing →',
		fragmentsLabel: 'Fragments',
		fragmentsHeading: 'Short pieces, notes, and observations',
		allFragments: 'All fragments →',
		experimentsLabel: 'Experiments',
		experimentsHeading: 'Small projects at the edge of language and code',
		experimentsDescription:
			'Experiments in digital poetics, programming, and whatever happens between the two.',
		workLabel: 'Elsewhere',
		workHeading: 'Editing and software',
		workDescription:
			'I work with writers, teams, and organizations on words, interfaces, and systems.',
		otherWork: 'Other work',
		sayHello: 'Say hello',
	},
	writing: {
		title: 'Writing',
		introBeforeUniversity: 'I’m trained as a fiction writer (M.F.A., ',
		introAfterUniversity:
			') and have published fiction, poetry, essays, and genre-bending work in journals and publications including Guernica, diagram, Glimmer Train, The New Guard Review’s BANG!, the Pittsburgh Post-Gazette, Adroit Journal, and Art Review.',
		audioBeforeCoolMolecules:
			'I also write and produce audio documentary, and I’m a founder of the storytelling collective ',
		audioAfterCoolMolecules: '.',
		publications: 'Recent publications',
		fragments: 'Recent fragments',
		viewFragments: 'View all fragments →',
	},
	editing: {
		title: 'Editing',
		intro:
			'For nearly 15 years, I’ve worked as a literary editor of prose and poetry.',
		experienceBeforeHotMetal:
			'As an undergraduate, I became the founding executive editor of The Quaker. In graduate school, I served as fiction editor for ',
		experienceBetweenHotMetalAsterix: ' and managing editor for ',
		experienceBetweenAsterixWordWest:
			'. After earning my degree, I became the founding fiction editor of ',
		experienceAfterWordWest:
			', working on an array of remarkable books across styles and genres.',
		pressBeforeReedsy: 'or check out ',
		reedsyLink: 'my profile on Reedsy',
		availability: 'I’m available for freelance editorial work—',
		sayHello: 'Say hello',
	},
	software: {
		title: 'Software',
		intro:
			'I build software that helps people find, understand, and use information.',
		current:
			'I currently work as a software engineer for Aura, a consumer digital safety company. I also maintain open-source client applications for the Police Data Accessibility Project, dedicated to making police data accessible to researchers, journalists, and communities impacted by policing.',
		projects: 'Selected projects',
		previewLabel: 'Project preview',
		openLabel: 'Open project',
		availability:
			'I’m occasionally available for engineering projects on a freelance basis.',
		sayHello: 'Get in touch',
	},
	contact: {
		title: 'Say hello',
		intro:
			'For editorial, software, or other work, send a note. I’ll get back to you as soon as I can.',
		name: 'What is your name?',
		email: 'What is your email address?',
		message: 'What is your comment or question?',
		submit: 'Send message',
		validation: {
			nameRequired: 'Name is required',
			emailInvalid: 'Invalid email address',
			messageRequired: 'Message is required',
		},
		sentTitle: 'Message sent',
		sentDescription:
			"Thank you for saying hello. I'll get back to you as quickly as possible.",
		sendError: 'Unable to send your message right now. Please try again.',
	},
	fragments: {
		title: 'Fragments',
		intro: "The closest I'll ever come to blogging.",
		readPost: 'Read fragment',
	},
	experiments: {
		title: 'Experiments',
		intro: 'Experiments in digital poetics and programming.',
		category: 'Digital poetics',
		enter: 'Try experiment',
	},
} as const
