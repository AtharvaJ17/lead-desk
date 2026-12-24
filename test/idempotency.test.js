import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

const enquiry = {
  name: 'Test Customer',
  email: 'customer@example.com',
  message: 'Interested in your services',
  submission_id: 'submission-123'
};

function counts(db) {
  return {
    leads: db.prepare(
      'SELECT COUNT(*) AS n FROM leads'
    ).get().n,

    emails: db.prepare(
      'SELECT COUNT(*) AS n FROM outbox'
    ).get().n
  };
}

test('repeated submissions create only one lead and email', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const first = await server.request('/api/leads', {
    method: 'POST',
    body: enquiry
  });

  const second = await server.request('/api/leads', {
    method: 'POST',
    body: enquiry
  });

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(first.body.id, second.body.id);

  assert.deepEqual(counts(server.db), {
    leads: 1,
    emails: 1
  });
});

test('concurrent submissions create one lead and email', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const requests = Array.from({ length: 10 }, () =>
    server.request('/api/leads', {
      method: 'POST',
      body: enquiry
    })
  );

  const responses = await Promise.all(requests);

  assert.equal(
    responses.filter(res => res.status === 201).length,
    1
  );

  assert.equal(
    responses.filter(res => res.status === 200).length,
    9
  );

  assert.equal(
    new Set(responses.map(res => res.body.id)).size,
    1
  );

  assert.deepEqual(counts(server.db), {
    leads: 1,
    emails: 1
  });
});

test('different submission IDs allow separate enquiries', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  for (const id of ['first', 'second']) {
    await server.request('/api/leads', {
      method: 'POST',
      body: {
        ...enquiry,
        submission_id: id
      }
    });
  }

  assert.deepEqual(counts(server.db), {
    leads: 2,
    emails: 2
  });
});

test('submissions without IDs remain supported', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  const { submission_id, ...body } = enquiry;

  for (let i = 0; i < 2; i++) {
    await server.request('/api/leads', {
      method: 'POST',
      body
    });
  }

  assert.deepEqual(counts(server.db), {
    leads: 2,
    emails: 2
  });
});

test('failed email recording rolls back lead creation', async (t) => {
  const server = await startTestServer();
  t.after(() => server.close());

  server.db.exec(`
    CREATE TRIGGER reject_email
    BEFORE INSERT ON outbox
    BEGIN
      SELECT RAISE(ABORT, 'Email recording failed');
    END;
  `);

  const res = await server.request('/api/leads', {
    method: 'POST',
    body: enquiry
  });

  assert.equal(res.status, 500);

  assert.deepEqual(counts(server.db), {
    leads: 0,
    emails: 0
  });

  server.db.exec('DROP TRIGGER reject_email');

  const retry = await server.request('/api/leads', {
    method: 'POST',
    body: enquiry
  });

  assert.equal(retry.status, 201);

  assert.deepEqual(counts(server.db), {
    leads: 1,
    emails: 1
  });
});
