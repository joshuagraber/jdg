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
page can download React again in the regular bundle. With the original
`WHEEL_ISLAND=1` option, a configured Sentry DSN selects the regular client.

## Error monitoring and navigation

The follow-up is a separate build option. Without either flag the application
behaves as before. Build in this checkout, then use the trip benchmark in
`codex/remix-3-exploration` with `WHEEL_BUILD_DIR` pointing at the resulting
build. The benchmark supplies its own loopback DSN. No Sentry account is needed.

```sh
WHEEL_ISLAND=errors npm run build
WHEEL_ISLAND=errors npx playwright test --config playwright.i18n.config.ts -g 'Wheel Poem'
```

An anonymous direct visit to `/experiments` now uses ordinary links and the same
[theme control](../../app/digital-poetics/wheel-shell.ts) as the editor. The
index has no React client. The editor script can come from the HTTP cache when
returning from the index. The browser still parses a new document and reopens a
saved poem on request. Signed-in sessions, pending notifications,
`?wheel=router` and visits from an already running router keep the regular
client.

With a DSN, a [small listener](../../app/digital-poetics/wheel-monitor.ts) runs
before the editor. The first failure loads the
[Sentry browser client](../../app/digital-poetics/wheel-errors.ts). The listener
accepts at most ten reports per document. The client sends fixed failure labels,
release, distribution, environment and filtered stack locations. Messages,
arbitrary rejection data, form fields, query strings, breadcrumbs, source
snippets and user context are omitted. No session tracking, performance traces,
profiles or Replay run on these two standalone documents. Server monitoring and
the full app are unchanged.

A quick exit, an offline browser or a failed SDK download can lose the first
report. The listener does not retry a failed download. The standalone bundles do
not yet produce source maps, so stack locations refer to the minified files.
Test symbolication and decide what monitoring is needed before considering this
for production.

### Follow-up checks

- **M1.** In a separate errors-only build, a healthy anonymous document should
  download no Sentry SDK. Trigger script errors, unhandled rejections, a
  recoverable hydration failure and a failed save against a loopback collector.
  Verify event source, release, stack and absence of poem text, URL parameters,
  replay and transactions. A failed SDK request must leave the editor usable.
- **M2.** Compare the regular app, a standalone editor followed by the regular
  index, and two lightweight documents. Follow real links from the editor to the
  experiments index and back with caching enabled. Check the previously rotated
  text, language and theme controls, navigation to a regular route, and
  signed-in and flash fallbacks.
- **M3.** Measure cold readiness and actual downloaded JavaScript, including
  later requests and warm navigations. Separate synthetic error delivery from
  successful trips and compare to the same build without a client DSN.
