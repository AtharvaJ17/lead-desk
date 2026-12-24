import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('lead listing uses a bounded number of database queries', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  addUser(server.db, {
    id: 1,
    role: 'admin',
    team: 'sales'
  });

  const insert = server.db.prepare(`
    INSERT INTO leads (name, email, message, team, owner_id)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (let i = 0; i < 400; i++) {
    insert.run(
      'Customer ' + i,
      'customer' + i + '@example.com',
      'Test enquiry',
      'sales',
      1
    );
  }

  const original = server.db.prepare.bind(server.db);
  let queries = 0;

  t.mock.method(server.db, 'prepare', (sql) => {
    queries++;
    return original(sql);
  });

  const res = await server.request('/api/leads', {
    userId: 1
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 400);

  assert.ok(
    queries <= 2,
    `Expected at most 2 prepared statements, received ${queries}`
  );
});

test('lead listing returns correct owner names and note counts', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  addUser(server.db, {
    id: 1,
    role: 'admin',
    team: 'sales'
  });

  server.db.exec(`
    INSERT INTO leads (id, name, email, message, team, owner_id)
    VALUES
    (1, 'Customer A', 'a@example.com', 'Hello', 'sales', 1),
    (2, 'Customer B', 'b@example.com', 'Hello', 'sales', NULL);

    INSERT INTO notes (lead_id, author_id, body, content)
    VALUES
    (1, 1, 'First note', 'First note'),
    (1, 1, 'Second note', 'Second note');
  `);

  const res = await server.request('/api/leads', {
    userId: 1
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);

  const assigned = res.body.find(lead => lead.id === 1);
  const unassigned = res.body.find(lead => lead.id === 2);

  assert.equal(assigned.owner_name, 'User 1');
  assert.equal(assigned.notes_count, 2);

  assert.equal(unassigned.owner_name, null);
  assert.equal(unassigned.notes_count, 0);
});
