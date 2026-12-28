import { i18n } from '#app/i18n/index.ts'

/**
 * App-owned copy lives here so the route components stay structural.
 * Post and publication content remains data-backed.
 */
export const siteCopy = {
	site: {
		name: 'Joshua D. Graber',
		shortName: 'JDG',
		get description() {
			return i18n._('writing | programming | editing')
		},
		footer: '© Joshua D. Graber',
	},
	nav: {
		get writing() {
			return i18n._('Writing')
		},
		get fragments() {
			return i18n._('Fragments')
		},
		get experiments() {
			return i18n._('Experiments')
		},
		get software() {
			return i18n._('Software')
		},
		get editing() {
			return i18n._('Editing')
		},
		get contact() {
			return i18n._('Contact')
		},
		get admin() {
			return i18n._('Admin')
		},
	},
	theme: {
		get change() {
			return i18n._('Change theme')
		},
		get light() {
			return i18n._('Light')
		},
		get dark() {
			return i18n._('Dark')
		},
		get system() {
			return i18n._('System')
		},
	},
	pagination: {
		get navigation() {
			return i18n._('Pagination')
		},
		get first() {
			return i18n._('First page')
		},
		get previous() {
			return i18n._('Previous page')
		},
		get next() {
			return i18n._('Next page')
		},
		get last() {
			return i18n._('Last page')
		},
	},
	home: {
		get greeting() {
			return i18n._('Hi, I’m Joshua.')
		},
		get intro() {
			return i18n._(
				'I create writing, collage art, and software. I have done a lot of jobs.',
			)
		},
		get aside() {
			return i18n._(
				"This is a home for creative work I’m playing with, ideas I’m thinking through, and projects I'm proud of.",
			)
		},
		get writingLabel() {
			return i18n._('Writing')
		},
		get writingHeading() {
			return i18n._('Essays, stories, and audio work')
		},
		get writingDescription() {
			return i18n._(
				'Fiction, poetry, essays, and genre-bending work, alongside audio documentary and other collaborations.',
			)
		},
		get publicationHeading() {
			return i18n._('Recent publications')
		},
		get exploreWriting() {
			return i18n._('Explore the writing →')
		},
		get fragmentsLabel() {
			return i18n._('Fragments')
		},
		get fragmentsHeading() {
			return i18n._('Short pieces, notes, and observations')
		},
		get allFragments() {
			return i18n._('All fragments →')
		},
		get experimentsLabel() {
			return i18n._('Experiments')
		},
		get experimentsHeading() {
			return i18n._('Small projects at the edge of language and code')
		},
		get experimentsDescription() {
			return i18n._(
				'Experiments in digital poetics, programming, and whatever happens between the two.',
			)
		},
		get workLabel() {
			return i18n._('Elsewhere')
		},
		get workHeading() {
			return i18n._('Editing and software')
		},
		get workDescription() {
			return i18n._(
				'I work with writers, teams, and organizations on words, interfaces, and systems.',
			)
		},
		get otherWork() {
			return i18n._('Other work')
		},
		get sayHello() {
			return i18n._('Say hello')
		},
	},
	writing: {
		get title() {
			return i18n._('Writing')
		},
		get publications() {
			return i18n._('Recent publications')
		},
		get fragments() {
			return i18n._('Recent fragments')
		},
		get viewFragments() {
			return i18n._('View all fragments →')
		},
	},
	editing: {
		get title() {
			return i18n._('Editing')
		},
		get intro() {
			return i18n._(
				'For nearly 15 years, I’ve worked as a literary editor of prose and poetry.',
			)
		},
	},
	software: {
		get title() {
			return i18n._('Software')
		},
		get intro() {
			return i18n._(
				'I build software that helps people find, understand, and use information.',
			)
		},
		get current() {
			return i18n._(
				'I currently work as a software engineer for Aura, a consumer digital safety company. I also maintain open-source client applications for the Police Data Accessibility Project, dedicated to making police data accessible to researchers, journalists, and communities impacted by policing.',
			)
		},
		get projects() {
			return i18n._('Selected projects')
		},
		get previewLabel() {
			return i18n._('Project preview')
		},
		get openLabel() {
			return i18n._('Open project')
		},
		get availability() {
			return i18n._(
				'I’m occasionally available for freelance engineering projects.',
			)
		},
		get sayHello() {
			return i18n._('Get in touch')
		},
	},
	contact: {
		get title() {
			return i18n._('Say hello')
		},
		get intro() {
			return i18n._(
				'For editorial, software, or other work, send a note. I’ll get back to you as soon as I can.',
			)
		},
		get name() {
			return i18n._('What is your name?')
		},
		get email() {
			return i18n._('What is your email address?')
		},
		get message() {
			return i18n._('What would you like to talk about?')
		},
		get submit() {
			return i18n._('Send message')
		},
		get sending() {
			return i18n._('Sending message…')
		},
		validation: {
			get nameRequired() {
				return i18n._('Enter your name.')
			},
			get emailInvalid() {
				return i18n._('Enter a valid email address.')
			},
			get emailRequired() {
				return i18n._('Enter your email address.')
			},
			get messageRequired() {
				return i18n._('Enter a message.')
			},
		},
		get sentTitle() {
			return i18n._('Message sent')
		},
		get sentDescription() {
			return i18n._(
				"Thank you for saying hello. I'll get back to you as quickly as possible.",
			)
		},
		get sendError() {
			return i18n._('Unable to send your message right now. Please try again.')
		},
	},
	fragments: {
		get title() {
			return i18n._('Fragments')
		},
		get intro() {
			return i18n._("The closest I'll ever come to blogging.")
		},
		get readPost() {
			return i18n._('Read fragment')
		},
	},
	experiments: {
		get title() {
			return i18n._('Experiments')
		},
		get intro() {
			return i18n._('Experiments in digital poetics and programming.')
		},
		get category() {
			return i18n._('Digital poetics')
		},
		get enter() {
			return i18n._('Try experiment')
		},
	},
} as const
