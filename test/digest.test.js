import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { digestWindow } from '../server/lib/digest.js';

test('digest calculates correct IST day boundaries', () => {
  const now = new Date('2026-12-24T03:30:00.000Z');

  const { ymd, start, end } = digestWindow(now);

  assert.equal(ymd, '2026-12-23');

  assert.equal(
    start.toISOString(),
    '2026-12-22T18:30:00.000Z'
  );

  assert.equal(
    end.toISOString(),
    '2026-12-23T18:30:00.000Z'
  );
});

test('digest includes only yesterday leads in IST', async (t) => {
  const clock = () => new Date('2026-12-24T03:30:00.000Z');

  const server = await startTestServer({ clock });

  t.after(() => server.close());

  const insert = server.db.prepare(`
    INSERT INTO leads
    (name, email, message, team, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const records = [
    ['Previous day', '2026-12-22T18:29:59.999Z'],
    ['Midnight', '2026-12-22T18:30:00.000Z'],
    ['Early morning', '2026-12-22T20:00:00.000Z'],
    ['Afternoon', '2026-12-23T08:00:00.000Z'],
    ['Late night', '2026-12-23T18:29:59.999Z'],
    ['Next day', '2026-12-23T18:30:00.000Z']
  ];

  for (const [name, created] of records) {
    insert.run(
      name,
      'test@example.com',
      'Test enquiry',
      'sales',
      created
    );
  }

  const res = await server.request('/api/internal/digest', {
    method: 'POST'
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.date, '2026-12-23');
  assert.equal(res.body.count, 4);

  assert.deepEqual(
    res.body.leads.map(lead => lead.name),
    ['Midnight', 'Early morning', 'Afternoon', 'Late night']
  );
});
