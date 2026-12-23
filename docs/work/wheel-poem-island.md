# Independent hydration for Wheel Poem

This experiment measures how quickly someone can paste a poem and turn a wheel
when React only hydrates the editor. The default build keeps the full React
Router client.

Run these commands after installing dependencies and generating the Prisma
client.

```sh
WHEEL_ISLAND=1 npm run build
WHEEL_ISLAND=1 npx playwright test --config playwright.i18n.config.ts -g 'Wheel Poem'
```

Use an anonymous production session with an empty Sentry DSN. Compare a direct
visit to `/experiments/wheel-poem` with `/experiments/wheel-poem?wheel=router`
in the same build. The latter forces the regular app. The three-way benchmark
and results are in `experiments/remix3/README.md` on
`codex/remix-3-exploration`.

## What to check

- **A1.** On a direct anonymous visit, the browser should request one
  `wheel-island-*.js` file and no app entry. A signed-in visitor, a pending
  notification, or a configured Sentry DSN needs the regular app. Navigation
  from an already hydrated site stays under React Router.
- **A2.** Text entered while the script downloads must survive hydration.
  Creation, rotation, keyboard focus, touch, local resume, and database saves
  should agree with the normal editor. A failed POST must leave a usable local
  copy. Check language and system theme changes in the header.
- **A3.** Compare fresh visits to the regular app, independent editor and Remix
  3 with the same throttling, poem, browser and save action. Verify the saved
  rotation, all segment labels, statistics and preview text before comparing
  timings.

## Boundaries

The normal server renders the whole page. Both clients render the same
[WheelApp](../../app/digital-poetics/WheelApp.tsx). The
[standalone entry](../../app/digital-poetics/wheel-island.tsx) uses a direct
POST instead of a router fetcher. The
[build plugin](../../other/wheel-island.ts) includes both languages for messages
referenced in the digital poetics directory. If a component moves outside that
directory, expand the catalog selection and check both languages.

On an independent visit the header stays visible, the theme control is a native
select, and links load new documents. This also means a later visit to another
page can download React again in the regular bundle. The regular client still
handles monitoring when configured. Extending this experiment to monitored
production traffic would need a separate decision about browser error reporting,
tracing, and replay.
