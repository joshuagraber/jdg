-- Additive publication, revision, and locale model. Legacy Post columns remain
-- available while application reads are cut over to translations and releases.

ALTER TABLE "Post" ADD COLUMN "archivedAt" DATETIME;
ALTER TABLE "PostImage" ADD COLUMN "deletedAt" DATETIME;
ALTER TABLE "PostVideo" ADD COLUMN "deletedAt" DATETIME;

CREATE TABLE "Language" (
    "locale" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'ltr',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "requiredByDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE TABLE "PublicationCutover" (
    "id" INTEGER NOT NULL PRIMARY KEY DEFAULT 1,
    "isReconciled" BOOLEAN NOT NULL DEFAULT false,
    "reconciledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

INSERT INTO "PublicationCutover" ("id", "isReconciled", "createdAt", "updatedAt")
VALUES (1, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

CREATE TABLE "PostLocale" (
    "postId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "requiredOverride" BOOLEAN,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PostLocale_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PostLocale_locale_fkey" FOREIGN KEY ("locale") REFERENCES "Language" ("locale") ON DELETE RESTRICT ON UPDATE CASCADE,
    PRIMARY KEY ("postId", "locale")
);

CREATE TABLE "PostTranslation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "postId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "content" TEXT NOT NULL,
    "description" TEXT,
    "previewTitle" TEXT,
    "previewDescription" TEXT,
    "previewImageId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PostTranslation_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PostTranslation_locale_fkey" FOREIGN KEY ("locale") REFERENCES "Language" ("locale") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostTranslation_previewImageId_fkey" FOREIGN KEY ("previewImageId") REFERENCES "PostImage" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PostRevision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "postId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "sourceVersion" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "description" TEXT,
    "previewTitle" TEXT,
    "previewDescription" TEXT,
    "previewImageId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PostRevision_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostRevision_locale_fkey" FOREIGN KEY ("locale") REFERENCES "Language" ("locale") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostRevision_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostRevision_previewImageId_fkey" FOREIGN KEY ("previewImageId") REFERENCES "PostImage" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PostRelease" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "postId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PostRelease_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostRelease_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PostReleaseEntry" (
    "releaseId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL,
    "publishedAt" DATETIME NOT NULL,
    CONSTRAINT "PostReleaseEntry_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "PostRelease" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PostReleaseEntry_locale_fkey" FOREIGN KEY ("locale") REFERENCES "Language" ("locale") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostReleaseEntry_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "PostRevision" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    PRIMARY KEY ("releaseId", "locale")
);

CREATE TABLE "PostPublicationEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "postId" TEXT NOT NULL,
    "releaseId" TEXT,
    "effectiveAt" DATETIME NOT NULL,
    "canceledAt" DATETIME,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PostPublicationEvent_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostPublicationEvent_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "PostRelease" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostPublicationEvent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PostRevisionImage" (
    "revisionId" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    CONSTRAINT "PostRevisionImage_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "PostRevision" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PostRevisionImage_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "PostImage" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    PRIMARY KEY ("revisionId", "imageId", "kind")
);

CREATE TABLE "PostRevisionVideo" (
    "revisionId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    CONSTRAINT "PostRevisionVideo_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "PostRevision" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PostRevisionVideo_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "PostVideo" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    PRIMARY KEY ("revisionId", "videoId")
);

CREATE UNIQUE INDEX "PostTranslation_postId_locale_key" ON "PostTranslation"("postId", "locale");
CREATE UNIQUE INDEX "PostTranslation_locale_slug_key" ON "PostTranslation"("locale", "slug");
CREATE INDEX "PostLocale_locale_idx" ON "PostLocale"("locale");
CREATE INDEX "PostTranslation_postId_updatedAt_idx" ON "PostTranslation"("postId", "updatedAt");
CREATE UNIQUE INDEX "PostRevision_postId_locale_sourceVersion_key" ON "PostRevision"("postId", "locale", "sourceVersion");
CREATE INDEX "PostRevision_postId_locale_createdAt_idx" ON "PostRevision"("postId", "locale", "createdAt");
CREATE INDEX "PostRevision_locale_slug_idx" ON "PostRevision"("locale", "slug");
CREATE INDEX "PostRelease_postId_createdAt_idx" ON "PostRelease"("postId", "createdAt");
CREATE INDEX "PostReleaseEntry_revisionId_idx" ON "PostReleaseEntry"("revisionId");
CREATE INDEX "PostPublicationEvent_postId_effectiveAt_idx" ON "PostPublicationEvent"("postId", "effectiveAt");
CREATE INDEX "PostPublicationEvent_effectiveAt_canceledAt_idx" ON "PostPublicationEvent"("effectiveAt", "canceledAt");
CREATE INDEX "PostRevisionImage_imageId_idx" ON "PostRevisionImage"("imageId");
CREATE INDEX "PostRevisionVideo_videoId_idx" ON "PostRevisionVideo"("videoId");

-- English is enabled and required by default. Existing rows get an explicit
-- locale opt-in and a working translation while legacy columns remain intact.
INSERT INTO "Language" ("locale", "label", "direction", "enabled", "requiredByDefault", "createdAt", "updatedAt")
VALUES ('en', 'English', 'ltr', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "PostLocale" ("postId", "locale", "requiredOverride", "createdAt")
SELECT "id", 'en', NULL, "createdAt" FROM "Post";

INSERT INTO "PostTranslation" (
    "id", "postId", "locale", "title", "slug", "content", "description",
    "previewTitle", "previewDescription", "previewImageId", "version", "createdAt", "updatedAt"
)
SELECT
    'translation-en-' || "id", "id", 'en', "title", "slug", "content", "description",
    "previewTitle", "previewDescription", "previewImageId", 1, "createdAt", "updatedAt"
FROM "Post";

-- Every existing scheduled or already-published post receives an immutable
-- English snapshot, a release containing it, and a publication event at the
-- original publishAt timestamp (including future timestamps).
INSERT INTO "PostRevision" (
    "id", "postId", "locale", "sourceVersion", "title", "slug", "content", "description",
    "previewTitle", "previewDescription", "previewImageId", "createdById", "createdAt"
)
SELECT
    'revision-en-' || "id" || '-1', "id", 'en', 1, "title", "slug", "content", "description",
    "previewTitle", "previewDescription", "previewImageId", "authorId", "updatedAt"
FROM "Post"
WHERE "publishAt" IS NOT NULL;

INSERT INTO "PostRelease" ("id", "postId", "createdById", "createdAt")
SELECT 'release-' || "id" || '-1', "id", "authorId", "updatedAt"
FROM "Post"
WHERE "publishAt" IS NOT NULL;

INSERT INTO "PostReleaseEntry" ("releaseId", "locale", "revisionId", "required", "publishedAt")
SELECT
    'release-' || "id" || '-1', 'en', 'revision-en-' || "id" || '-1', true, "publishAt"
FROM "Post"
WHERE "publishAt" IS NOT NULL;

INSERT INTO "PostPublicationEvent" (
    "id", "postId", "releaseId", "effectiveAt", "canceledAt", "createdById", "createdAt", "updatedAt"
)
SELECT
    'publication-' || "id" || '-1', "id", 'release-' || "id" || '-1', "publishAt", NULL,
    "authorId", "updatedAt", "updatedAt"
FROM "Post"
WHERE "publishAt" IS NOT NULL;

-- The legacy preview image is part of the immutable snapshot. Content-body
-- media is attached by the application when the first new revision is saved.
INSERT INTO "PostRevisionImage" ("revisionId", "imageId", "kind")
SELECT 'revision-en-' || "id" || '-1', "previewImageId", 'preview'
FROM "Post"
WHERE "publishAt" IS NOT NULL AND "previewImageId" IS NOT NULL;
