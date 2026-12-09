import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {rmSync} from 'node:fs';
import {join} from 'node:path';
import {currentSchemaVersion, LATEST_SCHEMA_VERSION} from '../storage/database/migrations/index.mjs';

export function preservePreMigrationDatabase(db, paths) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations' AND type = 'table'").get()) return;
  const version = currentSchemaVersion(db);
  if (version <= 0 || version >= LATEST_SCHEMA_VERSION) return;
  const destination = join(paths.backups, `before-schema-${LATEST_SCHEMA_VERSION}-${randomUUID()}.db`);
  try {
    db.prepare('VACUUM INTO ?').run(destination);
    const snapshot = new DatabaseSync(destination, {readOnly: true});
    try {
      if (snapshot.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
          currentSchemaVersion(snapshot) !== version) {
        throw new Error('Pre-migration backup verification failed');
      }
    } finally {
      snapshot.close();
    }
  } catch (error) {
    try { rmSync(destination, {force: true}); } catch { /* preserve original error */ }
    throw error;
  }
}
