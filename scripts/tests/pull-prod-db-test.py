#!/usr/bin/env python3
"""Exercise the shared sync SQL against migrated SQLite databases."""
import glob
import os
import sqlite3
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
os.chdir(ROOT)


def make_db(path, user):
    db = sqlite3.connect(path)
    for migration in sorted(glob.glob('prisma/migrations/*/migration.sql')):
        db.executescript(Path(migration).read_text())
    db.execute('INSERT INTO User (id,email,username,updatedAt) VALUES (?,?,?,?)', (user, user, user, '2026'))
    db.commit()
    return db


with tempfile.TemporaryDirectory() as directory:
    source_path = Path(directory) / 'source.sqlite'
    target_path = Path(directory) / 'target.sqlite'
    source = make_db(source_path, 'source-user')
    target = make_db(target_path, 'target-user')
    source.executescript('''
        INSERT INTO Post (id,title,slug,content,updatedAt,authorId,archivedAt) VALUES ('p','title','slug','body','2026','source-user','2026');
        INSERT INTO Language (locale,label,updatedAt) VALUES ('fr','French','2026');
        INSERT INTO PostImage (id,contentType,s3Key,updatedAt,deletedAt) VALUES ('i','image/png','key','2026','2026');
        INSERT INTO PostVideo (id,contentType,s3Key,updatedAt,deletedAt) VALUES ('v','video/mp4','key','2026','2026');
        INSERT INTO PostVideoCaption VALUES ('v','fr','WEBVTT');
        INSERT INTO PostLocale (postId,locale) VALUES ('p','fr');
        INSERT INTO PostTranslation (id,postId,locale,title,slug,content,updatedAt) VALUES ('t','p','fr','bonjour','bonjour','texte','2026');
        INSERT INTO PostRevision (id,postId,locale,sourceVersion,title,slug,content,createdById) VALUES ('r','p','fr',1,'bonjour','bonjour','texte','source-user');
        INSERT INTO PostRelease (id,postId,createdById) VALUES ('release','p','source-user');
        INSERT INTO PostReleaseEntry VALUES ('release','fr','r',1,'2026');
        INSERT INTO PostPublicationEvent (id,postId,releaseId,effectiveAt,createdById,updatedAt) VALUES ('event','p','release','2026','source-user','2026');
        INSERT INTO PostRevisionImage VALUES ('r','i','content');
        INSERT INTO PostRevisionVideo VALUES ('r','v');
        UPDATE PublicationCutover SET isReconciled=1;
    ''')
    target.execute("INSERT INTO Post (id,title,slug,content,updatedAt,authorId) VALUES ('old','old','old','old','2026','target-user')")
    target.commit()
    library = Path(directory) / 'sync-functions.sh'
    library.write_text(Path('scripts/pull-prod-db.sh').read_text().rsplit('main "$@"', 1)[0])
    command = 'source "$1"; write_content_sync_sql "$2" "$2" "$3"'
    sql = subprocess.check_output(['bash', '-c', command, '_', str(library), str(source_path), 'target-user'], text=True)
    subprocess.run(['sqlite3', str(target_path)], input=sql, text=True, check=True)
    for table in ('Language', 'PostImage', 'PostVideo', 'PostVideoCaption', 'PostLocale', 'PostTranslation', 'PostReleaseEntry', 'PostRevisionImage', 'PostRevisionVideo', 'PublicationCutover'):
        assert source.execute(f'SELECT * FROM "{table}"').fetchall() == target.execute(f'SELECT * FROM "{table}"').fetchall(), table
    for table, field in (('Post', 'authorId'), ('PostRevision', 'createdById'), ('PostRelease', 'createdById'), ('PostPublicationEvent', 'createdById')):
        assert target.execute(f'SELECT "{field}" FROM "{table}"').fetchone() == ('target-user',), table
    assert target.execute('SELECT id FROM User').fetchall() == [('target-user',)]
    assert target.execute('PRAGMA foreign_key_check').fetchall() == []
    source.execute("PRAGMA foreign_keys=OFF")
    source.execute("UPDATE PostRevision SET previewImageId='missing'")
    source.commit()
    invalid = subprocess.run(['sqlite3', str(target_path)], input=sql, text=True, capture_output=True)
    assert invalid.returncode != 0
    assert target.execute('SELECT previewImageId FROM PostRevision').fetchone() == (None,)
    target.execute('ALTER TABLE PostTranslation ADD COLUMN future TEXT')
    target.commit()
    failed = subprocess.run(['sqlite3', str(target_path)], input=sql, text=True, capture_output=True)
    assert failed.returncode != 0
    assert target.execute('SELECT id FROM PostTranslation').fetchall() == [('t',)]
    print('Content sync and schema mismatch rollback passed')
