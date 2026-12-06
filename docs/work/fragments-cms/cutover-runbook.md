# Publication V2 cutover runbook

`prisma/migrations/20261201090000_add_publication_translations` is additive. It
creates an initial English working copy and publication history, but the old
application can continue changing legacy `Post` rows while the feature flag is
off. Run the reconciliation immediately before enabling V2.

## Before the freeze

1. Take and verify a SQLite backup. Keep the original file untouched until the
   post-cutover smoke checks pass.
2. Apply any pending Prisma migrations on the LiteFS primary, including
   `20261201090000_add_publication_translations` and
   `20261206090000_add_video_captions`, and confirm the schema has replicated to
   every serving replica. The Fly startup config runs `prisma migrate deploy` on
   a LiteFS candidate; do not run independent migrations against read-only
   replicas.
3. Confirm every serving instance has `FRAGMENTS_PUBLICATION_V2=false` (or is
   stopped). The reconciliation command refuses to run when the flag is true.
4. Stop admin writes, content syncs, and any old-app process that can modify
   `Post`, `PostImage`, or `PostVideo`. This write freeze is an operational
   requirement; the command also checks that its source hash does not change
   while the transaction runs.

## Reconcile and verify

Run from `/myapp` on the verified LiteFS primary, with the deployed
`DATABASE_URL` and media asset environment, and the explicit freeze
acknowledgement. The production image uses Node 24, which runs this erasable
TypeScript directly; it does not need `tsx`:

```sh
node scripts/reconcile-fragments-publication-v2.ts --write-freeze
```

The command refuses to overwrite V2-authored data. It accepts stale
deterministic backfill rows whose content no longer matches `Post`, then
rebuilds all deterministic English translations, revisions, releases, events,
and media manifests in one transaction. It refuses extra languages, non-English
opt-ins, changed translation versions, random V2 IDs, canceled V2 events,
archived posts, or revision media outside the migration shape.

Keep the JSON output containing `sourceHash`, `hash`, and per-table `counts` in
the deployment record. Review `mediaIssues` for missing managed assets or legacy
MDX that could not be scanned. The scan uses literal resource URLs and the
configured asset bases. A failure rolls back the transaction. Investigate the
reported table/data rather than adding a force option; preserving unreviewed V2
history is safer than dropping it.

If the database was reconciled with an earlier version of the script, take a
backup and run the media-only backfill during a write freeze.

```sh
node scripts/reconcile-fragments-publication-v2.ts --write-freeze --backfill-media
```

The media-only command scans retained revisions and adds missing manifest
entries. It can be rerun safely and leaves the publication timeline intact.

## Enable V2

1. Confirm every serving instance runs the V2-capable code and old writers are
   drained.
2. Set `FRAGMENTS_PUBLICATION_V2=true` on all instances while the write freeze
   remains in place.
3. Run controlled smoke checks for a draft, immediate publish, future schedule,
   unpublish, and English URL preservation, using isolated disposable content.
4. Re-enable writes only after those checks pass.

Do not switch an old writer back on after V2 publication data exists. Before
reconciliation, the updated legacy delete path removes its backfilled rows;
after reconciliation, legacy writes are blocked. V2 deletion archives the post
and cancels future events instead.

Rollback is a database restore plus a coordinated code/flag rollback, not a flag
flip. Once V2 has authored translations, revisions, releases, or events, the old
application cannot represent that history safely.
