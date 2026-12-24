import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

async function setup(t) {
  const server = await startTestServer();
  t.after(() => server.close());

  const users = [
    { id: 1, role: 'admin', team: 'sales' },
    { id: 2, role: 'manager', team: 'sales' },
    { id: 3, role: 'manager', team: 'accounts' },
    { id: 4, role: 'member', team: 'sales' },
    { id: 5, role: 'member', team: 'accounts' },
    { id: 6, role: 'member', team: 'sales' }
  ];

  for (const user of users) {
    addUser(server.db, user);
  }

  server.db.exec(`
    INSERT INTO leads
    (id, name, email, message, team, owner_id)
    VALUES
    (1, 'A', 'a@example.com', 'Hello', 'sales', 4),
    (2, 'B', 'b@example.com', 'Hello', 'accounts', 5),
    (3, 'C', 'c@example.com', 'Hello', 'sales', NULL),
    (4, 'D', 'd@example.com', 'Hello', 'sales', 6),
    (5, 'E', 'e@example.com', 'Hello', 'accounts', NULL);
  `);

  return server;
}

test('admin can view all leads', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads', {
    userId: 1
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 5);
});

test('sales manager sees only sales leads', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads', {
    userId: 2
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 3);
  assert.ok(res.body.every(lead => lead.team === 'sales'));
});

test('accounts manager sees only accounts leads', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads', {
    userId: 3
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);
  assert.ok(res.body.every(lead => lead.team === 'accounts'));
});

test('member sees only assigned and unassigned team leads', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads', {
    userId: 4
  });

  assert.equal(res.status, 200);

  const ids = res.body.map(lead => lead.id).sort();

  assert.deepEqual(ids, [1, 3]);
});

test('manager cannot read another teams lead', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads/2', {
    userId: 2
  });

  assert.equal(res.status, 404);
});

test('manager cannot add notes to another teams lead', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads/2/notes', {
    method: 'POST',
    userId: 2,
    body: { text: 'Test note' }
  });

  assert.equal(res.status, 404);

  const result = server.db.prepare(
    'SELECT COUNT(*) AS count FROM notes'
  ).get();

  assert.equal(result.count, 0);
});

test('member cannot read a lead assigned to another member', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads/4', {
    userId: 4
  });

  assert.equal(res.status, 404);
});

test('manager can add notes to own team leads', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads/1/notes', {
    method: 'POST',
    userId: 2,
    body: { text: 'Follow-up required' }
  });

  assert.equal(res.status, 201);
});

test('unauthenticated requests are rejected', async (t) => {
  const server = await setup(t);

  const res = await server.request('/api/leads');

  assert.equal(res.status, 401);
});
