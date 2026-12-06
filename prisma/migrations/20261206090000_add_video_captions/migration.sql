CREATE TABLE "PostVideoCaption" (
    "videoId" TEXT NOT NULL PRIMARY KEY,
    "language" TEXT NOT NULL,
    "vtt" TEXT NOT NULL,
    CONSTRAINT "PostVideoCaption_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "PostVideo" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
