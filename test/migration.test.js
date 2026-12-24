import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import {
  mkdtempSync,
  copyFileSync,
  rmSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

function setup(t) {
  const db = openDb(':memory:');
  const dir = mkdtempSync(join(tmpdir(), 'lead-migrations-'));

  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const files = [
    '001_init.sql',
    '002_notes.sql'
  ];

  for (const file of files) {
    copyFileSync(
      join('server', 'migrations', file),
      join(dir, file)
    );
  }

  migrate(db, dir);

  db.exec(`
    INSERT INTO users (id, name, email, role, team)
    VALUES (1, 'Admin', 'admin@example.com', 'admin', 'sales');

    INSERT INTO leads (id, name, email, message)
    VALUES (1, 'Customer', 'customer@example.com', 'Hello');

    INSERT INTO notes (lead_id, author_id, body)
    VALUES (1, 1, 'Original customer note');
  `);

  copyFileSync(
    join('server', 'migrations', '003_notes_content.sql'),
    join(dir, '003_notes_content.sql')
  );

  migrate(db, dir);

  return db;
}

test('migration restores missing note content', (t) => {
  const db = setup(t);

  migrate(db);

  const note = db.prepare(
    'SELECT body, content FROM notes WHERE id = 1'
  ).get();

  assert.equal(note.body, 'Original customer note');
  assert.equal(note.content, 'Original customer note');
});

test('migration preserves existing updated content', (t) => {
  const db = setup(t);

  db.exec(`
    UPDATE notes
    SET content = 'Updated formatted note'
    WHERE id = 1
  `);

  migrate(db);

  const note = db.prepare(
    'SELECT content FROM notes WHERE id = 1'
  ).get();

  assert.equal(note.content, 'Updated formatted note');
});

test('migration can run repeatedly without data loss', (t) => {
  const db = setup(t);

  migrate(db);
  const repeated = migrate(db);

  const note = db.prepare(
    'SELECT content FROM notes WHERE id = 1'
  ).get();

  assert.deepEqual(repeated, []);
  assert.equal(note.content, 'Original customer note');
});

test('freshly seeded notes contain populated content', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-seed-'));
  const path = join(dir, 'test.db');

  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  execFileSync(process.execPath, ['server/seed.js'], {
    env: { ...process.env, DB_PATH: path }
  });

  const db = openDb(path);

  try {
    const result = db.prepare(`
      SELECT COUNT(*) AS total,
             COUNT(content) AS populated
      FROM notes
    `).get();

    assert.equal(result.total, 399);
    assert.equal(result.populated, result.total);
  } finally {
    db.close();
  }
});
