# Interface messages

Use `i18n._('Source message')` in render functions, loaders, actions, and
services. Pass dynamic values as named arguments, for example
`i18n._('Uploaded {fileName}', { fileName })`. Translate a complete message
so a catalog can reorder its parts. Use ICU plural cases for counts.

Use `Trans` from `#app/i18n/trans.tsx` for messages with embedded React
elements. Use a self-closing placeholder such as `<0/>` for an element whose
children must stay verbatim, including one-time codes and formatted dates.
Evaluate translations when rendering or handling a request so they use the
active catalog. Use `getUiFormatLocale()` for interface number and date
formatting with each feature's own time zone. Published fragments and their
metadata use their content language.

The site supports English and Spanish. The server uses the saved language
choice or negotiates the browser's `Accept-Language` header, with English as
the fallback. Choose **Use browser language** in the header to clear a saved
choice. The interface and the fragment language picker work independently.

Run `npm run i18n:extract` after changing source messages and include changes
to `locales/en.po` and `locales/es.po`, filling in new Spanish translations.
Run `npm run build:locales` to refresh compiled modules. Restart the
development server afterward so the server reloads them too. The normal
development, build, test, and typecheck commands compile the catalogs.

For pseudo-localization in the development browser console, set the test
cookie and reload the page.

```js
document.cookie = 'jdg-ui-pseudo=1; Path=/; SameSite=Lax'
location.reload()
```

Clear the cookie with `document.cookie = 'jdg-ui-pseudo=; Path=/; Max-Age=0'`
and reload to return to English.

Run `npm run build` and
`npx playwright test --config playwright.i18n.config.ts` for the focused
browser suite. It starts independent development and production servers with
temporary SQLite databases and mocks email delivery.
