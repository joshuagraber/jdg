# Lightweight public pages

Production builds on this branch default to server-rendered documents for
anonymous visits to Home, Writing, Editing, Software, Contact, the Fragments
feed and posts, Experiments and both editors. Only the two editors load the
shared React script. Other public documents use small inline scripts for
theme, dates, scroll behavior and error handling. Embedded sites on Software
and in posts can still load their own resources.

The [root route](../../app/root.tsx) explicitly selects eligible routes.
New routes, development, auth, admin, settings, signed-in sessions, pending
notifications and visits already running React Router keep the full client.
To compare one fresh visit, add `?wheel=router`. To restore the full client
site-wide, set `LIGHTWEIGHT_PUBLIC_PAGES=0` on the server and restart it.
Remove that setting to re-enable lightweight documents. Neither change needs
a rebuild. Already open tabs retain their current client until a document load.

```sh
npm run build
npx playwright test --config playwright.i18n.config.ts
LIGHTWEIGHT_PUBLIC_PAGES=0 npx playwright test --config playwright.i18n.config.ts -g 'production chooses|Mathews restores|Wheel Poem boots'
```

## Staging and rollback

The [deployment workflow](../../.github/workflows/deploy.yml) validates pushes
to `dev` and deploys them to `jdg-staging`. No schema, secret or flag change is
needed. The staging build receives the commit and beta version. Only the
production job receives Sentry upload credentials. Check symbolication locally
with `node scripts/check-sentry-build.mjs` (Node 24 and `unzip`). The check uses
a loopback receiver and replaces the local build with a test release. Run
`npm run build` again for a staging-style build.

After deployment, use a fresh anonymous session and check the following.

1. Follow Home → Writing → Fragments → a published post. Verify covers, inline
   media, theme, language and back navigation. Check Software embeds under the
   deployed content security policy.
2. Visit both editors. Save disposable text, check the resource POST and reload
   to verify local recovery. Expect a single shared editor script. Request the
   same script URL with `.map` appended and verify that no source map is served.
3. With a test recipient configured, submit Contact on a slow connection. Check
   the announcement, disabled button and single receipt. Refresh to see the
   form. Compare with `/contact?wheel=router` and a signed-in session.
4. For a client regression, set `LIGHTWEIGHT_PUBLIC_PAGES=0` on `jdg-staging`,
   restart and confirm a fresh anonymous visit loads React Router. This switch
   leaves server changes in place. To revert the entire release, redeploy the
   previous known-good image.

## Original Wheel Poem comparison

`WHEEL_ISLAND=1` reproduces the original Wheel-only experiment.
`WHEEL_ISLAND=0` omits the standalone assets at build time.
`WHEEL_ISLAND=errors` is equivalent to the current default.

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
  notification, or a configured Sentry DSN in Wheel-only mode needs the
  regular app. Navigation from an already hydrated site stays under React
  Router.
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
[WheelApp](../../app/digital-poetics/WheelApp.tsx). Each edit updates local
storage and immediately POSTs the session. Both clients use the
[same save helper](../../app/digital-poetics/save-session.ts)
as Mathews. Saves use keepalive so they can finish after navigation. When
in-flight encoded bodies would exceed 64 KiB, the next save uses a regular
POST and can be interrupted by navigation. The
[build plugin](../../other/wheel-island.ts) includes both languages for messages
referenced in the digital poetics directory. If a component moves outside that
directory, expand the catalog selection and check both languages.

On an independent visit the header follows the same scroll behavior as the
full client. The theme menu uses the shared icon and button styles. The
inline header script updates the theme cookie and previews without reloading the document.
Both pickers close on outside interaction or Escape and support arrow keys.
The language form remains available when scripting is disabled.
A later visit to a full-client page can download React again. With the original
`WHEEL_ISLAND=1` option, a configured Sentry DSN selects the regular client.

## Error monitoring and navigation

Build in this checkout, then use the trip benchmark in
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
profiles or Replay run on the standalone documents. Server monitoring and
the full app are unchanged.

A quick exit, an offline browser or a failed SDK download can lose the first
report. The listener does not retry a failed download.

With upload credentials, the [editor build](../../other/wheel-island.ts)
reserves a line for the Sentry debug ID before esbuild computes mappings. The
Vite plugin uploads the script and map together. The error filter keeps only
source-map references matching a retained stack frame. The release check opens
the uploaded archive, matches the served script and debug ID and maps both save
failures to the original TypeScript. Client maps are removed after upload.
Staging skips editor maps and sends minified locations if a DSN is configured.
The inline scripts and lazy error reporter remain unmapped.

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

### Preview and Contact checks

- **P1.** Compare both animated preview assets with the originals for transfer
  size, dimensions, playback duration, looping and frame content. Check the
  theme switch and record when the preview finishes downloading.
- **P2.** In the errors-only build, an anonymous Contact document must have no
  external JavaScript on a healthy visit. Preserve form labels, validation,
  submitted values on errors, spam checks and the success redirect. Exercise
  real document submissions with mocked mail, including a JavaScript-off visit.
  Verify regular client fallbacks and language and theme controls.
- **P3.** Repeat the cached trip with the full app, the lightweight editor and
  index, and all three lightweight pages. Report cumulative body and script
  bytes, form visibility and what happens after submission separately.
- **P4.** The original comparison used an optional native receipt
  at `/contact?receipt=1`. Only a successful POST should produce a signed
  confirmation. Check the localized receipt with scripting disabled and
  verify that refreshing shows the form without sending again.

### What changed

The homepage and Experiments cards select a 480 × 336 animated AVIF. Browsers
that request reduced motion or skip the AVIF source use a still WebP from five
seconds into the same recording. The originals still serve social previews and
the link preview API. The animation is a lossy conversion of the 640 × 449 GIF,
with the same 263 light and 277 dark frames, indefinite looping and less than
one frame of total timing difference. Both themes use the same conversion.

```sh
for theme in light dark; do
  base="public/img/wheel-poem-preview_$theme"
  ffmpeg -i "$base.gif" -vf 'scale=480:-2:flags=lanczos,setsar=1,format=yuv420p' \
    -fps_mode vfr -an -c:v libsvtav1 -svtav1-params 'lp=3' -crf 36 -preset 5 -loop 0 "$base.avif"
  ffmpeg -i "$base.gif" -ss 5 -frames:v 1 -vf 'scale=480:336:flags=lanczos,setsar=1' \
    -f image2pipe -c:v png - | magick png:- -quality 84 "$base.webp"
done
```

The errors-only build adds a native document form at `/contact`. It renders the
same controls and posts to the same action. Required fields and email syntax use
browser validation in the browser's language. Server errors use the site's
language. A nonce-protected script on this form announces the send, disables the
button and blocks repeat submit events during navigation. Returning from the
back-forward cache resets the controls. Browsers with the Navigation API also
reset them if navigation is canceled. A delivery failure returns a new form with
the previous values and a retry. With scripting off the native form and receipt
still work. This guard does not deduplicate separate requests across tabs,
reloads or retries.

A successful send now redirects to `/contact?sent=1` in all builds. The form
doesn't need a special URL. Only a matching signed success notification yields
a receipt. Refreshing returns to the form. Use `/contact?wheel=router` for the
full app control.

```sh
WHEEL_ISLAND=errors npx playwright test --config playwright.i18n.config.ts -g 'Wheel Poem|Contact'
```

### Contact default and homepage checks

- **H1.** Send a valid message from the native form and from a hydrated
  navigation. Both should land on Contact with a signed, localized, single-use
  receipt. No query or hidden input should opt in. Test a direct visit to the
  receipt URL and refresh with and without JavaScript, plus failed submissions.
- **H2.** In the errors-only build, an anonymous homepage should load no
  external scripts on cache hits or misses. Verify dates, locale, theme,
  accessible publication links, stale or unavailable metadata and native
  navigation. Signed-in users, unrelated flash messages, the forced router
  and existing client navigation should keep the regular client.
- **H3.** Compare the full app, lightweight homepage and Remix in the same
  browser and production build. Check matching content before reporting
  medians for first paint, titles and covers on both network profiles.

### Lightweight homepage

Build with `WHEEL_ISLAND=errors` and open `/` in a new anonymous session.
Compare with `/?wheel=router` in the same build. Use the
`LIGHT_HOME=1` mode of the homepage benchmark on
`codex/remix-3-exploration` for a fixture-based comparison against Remix 3.

The same homepage loader and React components render the four publications,
recent fragments and experiment cards. The standalone page skips hydration.
A nonce-protected script updates the theme, selects the matching preview
image and converts fragment dates from the server's UTC fallback to the
reader's time zone. Plain links and the language form still work without it.

A cache hit includes the publication card in the HTML. A miss keeps the
existing per-publisher deadline of 500 ms. The renderer may resolve the card
before its first flush. If a card arrives after the fallback, React's inline
streaming script reveals it. Without scripting, the original link stays
usable. Local fragment cards use the same release-aware lookup as the preview
resource. Other links that require a client lookup show their URL instead of
a permanent loading indicator.

Use `WHEEL_ISLAND=errors npx playwright test --config playwright.i18n.config.ts`
to exercise the production server and its full-client fallbacks with local
mail and publication fixtures.

### Lightweight Writing and public visit

- **W1.** In the monitored production experiment, open `/writing` anonymously.
  Expect the existing publication cards, recent published fragments, local
  dates, theme and language controls without external scripts or browser
  preview requests. Verify in a browser with scripts on and off, including
  a missing preview and a local fragment. An injected error should reach a
  local receiver under Writing without private text.
- **W2.** Verify opted-out builds, signed-in users, pending notifications,
  forced router mode and navigation from the full client retain the existing
  behavior. Check homepage regressions when sharing preview handling.
- **W3.** Compare direct Writing visits with warm and cold publisher metadata
  and a complete linked public visit in the full app, the experiment and
  Remix 3. Use the same production assets and local content, a fresh browser
  per trip and one shared cache within each trip. Check actual destinations
  and rendered content. Report timings, external JS, total response bytes,
  the cost of entering full-client routes and limits of the comparison.

Build with `WHEEL_ISLAND=errors` and open `/writing` in a fresh anonymous
session. Use `/writing?wheel=router` for the full client. Home and Writing
start external previews in parallel and await only local fragment lookups
before rendering. This keeps the published titles available without
JavaScript. A missing or failed preview leaves an ordinary link. The
standalone page uses the shared theme, date and error scripts.

The `codex/remix-3-exploration` branch contains
the full-site comparison. In that checkout, set `PUBLIC_BUILD_DIR` to the
absolute path of this checkout's production build directory and run
`npm --prefix experiments/remix3 run bench:public`. Repeat with `SLOW=1`.
The original run at `396f2dd` loaded the normal client on Fragments. The
current run keeps that section lightweight and finishes by submitting
Contact to a local mail stub.

#### Writing card images

Home and Writing share signed `/resources/card-image` URLs. The browser
chooses a 176 or 352 pixel square for the desktop card. Below 640 CSS pixels
it uses a proportional image up to 672 pixels wide. The original article
images and Open Graph metadata stay unchanged. Publication cards omit
`favicon.ico` artwork, including the broken MrBullBull icon.

The server only signs HTTPS sources on the configured asset origin or
the publisher list in `app/utils/card-image.server.ts`. Other sources use
their original URLs. After readiness, the background warmup prepares the
four most recent English fragment cards alongside MDX compilation and then
warms publication previews. Home and Writing use the same published posts and cache keys.
The prewarm log records the number of fragment cards with cached variants
and the wall time for that step. This time overlaps compilation. Other
languages and newly published images are generated on demand. Each process
holds up to 32 sets of variants for a day and processes two sources at a time.
Failed or oversized conversions and excess requests
redirect to the original. A cold cache still costs an upstream download
and server CPU. Check swap usage and first-visit timings on Fly after rollout.

To repeat the comparison, open a fresh Chromium context for each row, visit
`/writing`, scroll through the last fragment, and total the network transfer
for images. Check each card against the publisher or article link and verify
that all ten photos decode with JavaScript off. These samples compare staging
at `2e0fe70` with a local production build using the same public image URLs.
They measure browser transfer including headers, excluding server downloads.

| Viewport and pixel density | Staging | With thumbnails |
| --- | ---: | ---: |
| 1440 × 900, 1× | 2,261,355 B | 71,407 B |
| 1440 × 900, 2× | 2,261,353 B | 200,790 B |
| 390 × 844, 2× | 2,261,355 B | 337,747 B |

### Lightweight Fragments and the linked visit

- **F1.** Anonymous production documents for the feed, English posts and
  translated posts in `WHEEL_ISLAND=errors` should render readable MDX,
  media, dates, language links and pagination without the router bundle.
  Check browser navigation, scripts disabled, theme, localization, and
  sanitized error reporting. Keep the full client for opted-out builds,
  forced router mode, existing client transitions, users and toasts.
- **F2.** Keep publication checks, redirects, metadata and author overrides.
  Resolve local preview cards against current releases, even with warm MDX.
  Missing previews should leave usable links. Check drafts, withdrawals,
  cached external cards and a localized article with isolated fixtures.
- **F3.** Repeat the eight-step public visit on both network profiles.
  Compare five-run medians, external JavaScript and total response bodies
  against the same-build full client and Remix 3. Verify matching content,
  no preview fetches or external JS through Fragments in the lightweight
  visit, a working editor and a successful mock Contact confirmation.

Build with `WHEEL_ISLAND=errors` and start from `/fragments` or a post URL.
The server uses the same loaders and MDX components for the feed, English
posts and translations. The standalone shell supplies the theme switch,
local dates and error reporting. The browser follows ordinary links between
documents. Add `?wheel=router` to start a full-client visit.

The MDX compiler records URLs from dynamic preview directives and literal
`<LinkPreview url="…"/>` attributes. The fragment caches hold these URLs
alongside the compiled code. On a document request, the loader resolves
each distinct local target against the current publication. Existing
static cards and author overrides still render. External dynamic cards use
metadata already in the preview cache. A miss shows the URL, and the page
doesn't update in place when a background fetch finishes. A computed JSX
URL that the compiler can't identify also falls back to its authored
fields or destination.

The comparison on `codex/remix-3-exploration` accepts `SKIP_WRITING=1`
to skip the separate Writing benchmarks. It still visits Writing on the
way to Fragments. After timing, the harness withdraws a linked post in
its disposable database and checks the card on the feed and on the
unchanged article. It also sends simulated errors to a local collector.

## Remaining pages and default rollout

- **D1.** In an ordinary production build, anonymous Editing and Software
  documents must have localized text, project links and lazy embeds, Contact
  navigation, and working language and theme controls without the router or
  any external first-party script. Check both languages and no-script HTML.
- **D2.** Mathews' Algorithm must show its instructions and essay link with
  scripting disabled. With scripting enabled only the workbench needs React.
  Verify localized controls, derived output, local restore, real persistence
  after edits, no initial save, and recovery after a failed save. Check edits
  during a stalled request, out-of-order saves and navigation. Visit both
  editors in one tab to check reuse of the editor bundle.
- **D3.** Check the production default, a server rollback without rebuilding,
  forced router visits, authenticated sessions, pending notifications, existing
  SPA navigation and development. Keep private, auth and unlisted routes on
  the full client. Check error reporting with a loopback DSN and no user text.
- **D4.** Compare the same anonymous visit in both modes, including the three
  additional routes. Record first-party script traffic and time to usable
  content, and separate third-party embed traffic from the measurement.

Editing and Software keep their original React markup and CSS on the server.
The browser handles links, lazy project frames and the language form. Mathews'
Algorithm renders the essay link and instructions before the workbench boots.
The [shared entry](../../app/digital-poetics/wheel-island.tsx) starts the
editor selected by the page's root element. Both editors use one cached copy
of React and the English and Spanish editor messages.

[MathewsApp](../../app/digital-poetics/MathewsApp.tsx) writes edits to local
storage immediately and sends the latest table after 700 ms of inactivity.
Leaving the page or unmounting the editor flushes a pending save. These
requests use fetch keepalive when the body fits the browser budget. An offline
visit, a large edit followed by immediate navigation, or a closed browser can
still leave the server behind the local copy. A new edit sends the whole table.
The [resource action](../../app/routes/resources+/experiments.mathews-algorithm.tsx)
compares edit timestamps in the database so a delayed request cannot replace
a more recent edit. No schema migration is required.

On `codex/remix-3-exploration`, use `ALL_PUBLIC=1` with `bench:public` and
`PUBLIC_BUILD_DIR` pointing to this build for the expanded comparison. Omit
`ALL_PUBLIC` for the routes shared with the Remix prototype.

## Staging acceptance checks

- **S1.** Hold a valid lightweight Contact POST open in the browser. Show
  localized, accessible pending feedback and prevent a second submission. Verify
  invalid fields, failure and retry, history restoration, the signed receipt,
  JavaScript-disabled forms and the hydrated fallback.
- **S2.** For a release build, verify that the local Sentry receiver sees the
  standalone editor JavaScript and its matching source map, with mappings to
  both editors. Check that the sanitized error event retains the matching debug
  ID and excludes user input. Keep source maps out of public assets with and
  without upload credentials.
- **S3.** Integrate the current dev base locally. Run the repository checks,
  production browser suite, rollback smoke tests and mock release build. Record
  staging smoke checks and rollback instructions. Pushing to dev triggers a
  deployment and is a separate operation.
