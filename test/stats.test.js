import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

function addLead(db, date) {
  db.prepare(`
    INSERT INTO leads (name, email, message, created_at)
    VALUES (?, ?, ?, ?)
  `).run('Test', 'test@example.com', 'Hello', date);
}

test('dashboard counts existing database leads', async (t) => {
  const clock = () => new Date('2026-12-24T08:00:00Z');

  const server = await startTestServer({ clock });
  t.after(() => server.close());

  addLead(server.db, '2026-12-24T04:00:00.000Z');
  addLead(server.db, '2026-12-24T05:00:00.000Z');

  const res = await server.request('/api/stats');

  assert.equal(res.status, 200);
  assert.equal(res.body.leadsToday, 2);
});

test('dashboard resets automatically at IST midnight', async (t) => {
  let now = new Date('2026-12-24T18:29:59Z');

  const server = await startTestServer({
    clock: () => now
  });

  t.after(() => server.close());

  addLead(server.db, '2026-12-24T10:00:00.000Z');

  const before = await server.request('/api/stats');
  assert.equal(before.body.leadsToday, 1);

  now = new Date('2026-12-24T18:30:00Z');

  const after = await server.request('/api/stats');
  assert.equal(after.body.leadsToday, 0);
});

test('dashboard counts only leads created today in IST', async (t) => {
  const clock = () => new Date('2026-12-24T10:00:00Z');

  const server = await startTestServer({ clock });
  t.after(() => server.close());

  addLead(server.db, '2026-12-23T18:29:59.999Z');
  addLead(server.db, '2026-12-23T18:30:00.000Z');
  addLead(server.db, '2026-12-24T08:00:00.000Z');

  const res = await server.request('/api/stats');

  assert.equal(res.body.leadsToday, 2);
});
