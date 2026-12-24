# Lead Desk 1.4.0 • Incident report

Atharva Kamble · 24 December 2026 · Termux · Node.js v24.17.0

**All 25 regression tests passed after the fixes.** Before each fix, the corresponding test file ran separately. Together those runs recorded 9 passes and 16 failures. The final `npm test` run at `60f9c7d` reported 30 passes, including four original tests and `test/helpers.js`.

## Results by change

| Change | Before (pass / fail) | After (pass / fail) | Commit |
|---|---:|---:|---|
| Test discovery | 0 / 1 | 5 / 0 | `4fdee9e` |
| 1. Morning digest | 0 / 2 | 2 / 0 | `7588c1e` |
| 2. Daily counter | 0 / 3 | 3 / 0 | `80baa33` |
| 3. Lead list performance | 1 / 1 | 2 / 0 | `743dce2` |
| 4. Team permissions | 4 / 5 | 9 / 0 | `e19fbb7` |
| 5. Missing notes | 1 / 3 | 4 / 0 | `60f9c7d` |
| 6. Duplicate enquiries | 3 / 2 | 5 / 0 | `0a4de54` |

The discovery failure occurred before the application tests ran. The six incident totals exclude that failure. Each comparison uses the focused Termux runs. The final suite ran separately, so its timings differ. Code excerpts show the affected lines, with terminal wrapping removed.

## Test discovery in `package.json`

**Before.** Node treated the directory argument as a module path. The earlier troubleshooting record gives this failure summary for `npm test`.

```text
> node --test test/
MODULE_NOT_FOUND: Cannot find module '/data/data/com.termux/files/home/lead-desk/test'
ℹ tests 1
ℹ pass 0
ℹ fail 1
```

**Fix.** Removing the directory argument enabled automatic discovery.

```diff
-    "test": "node --test test/"
+    "test": "node --test"
```

**After.** The first successful run exercised the health check, enquiry creation, missing-email validation and admin listing. Node also counted the helper file.

```text
> lead-desk@1.4.0 test
> node --test

✔ test/helpers.js (351.729981ms)
✔ health check responds (141.213704ms)
✔ enquiry form creates a lead and sends a thank-you email (49.645671ms)
✔ enquiry form rejects a missing email (11.037964ms)
✔ admin can list leads (20.784546ms)
ℹ tests 5
ℹ pass 5
ℹ fail 0
ℹ duration_ms 724.085856
```

## 1. Leads missing from the morning digest

### Before • `server/lib/digest.js`

The 9 AM summary should cover the previous calendar day in India. `digestWindow` gave only one boundary an explicit timezone.

```js
const ymd = new Date(now.getTime() - 24 * 60 * 60 * 1000 + IST_OFFSET_MS).toISOString().slice(0, 10);
const start = new Date(`${ymd}T00:00:00`);
const end = new Date(`${ymd}T23:59:59.999+05:30`);
```

The original query included the last millisecond of the day.

```sql
WHERE created_at >= ? AND created_at <= ?
```

On a UTC server, the window opened at 05:30 IST. That explains missing early-morning enquiries. The reported late-night omission remains unconfirmed. The test includes a lead at 23:59:59.999 IST to check that boundary too.

### Test • `test/digest.test.js`

The test sets the clock to 9 AM IST on 24 December 2026. It checks the UTC boundaries for 23 December, then submits a digest request against six timestamped records.

| Check | Before | After |
|---|---|---|
| Start and exclusive end | Fail. Start is 00:00 UTC on 23 Dec, 5½ hours late. End is inclusive. | Pass. Both boundaries are 18:30 UTC on consecutive dates, 22 and 23 Dec. |
| Records in the summary | Fail. The UTC start excludes midnight and early morning. | Pass. Midnight, early morning, afternoon and late night qualify. Both adjacent days are excluded. |

### Recorded test logs

```bash
TZ=UTC node --test test/digest.test.js
```

**Before**

```text
✖ digest calculates correct IST day boundaries (11.112956ms)
✖ digest includes only yesterday leads in IST (147.336752ms)
ℹ tests 2
ℹ pass 0
ℹ fail 2
ℹ duration_ms 566.901367
```

**After**

```text
✔ digest calculates correct IST day boundaries (2.670125ms)
✔ digest includes only yesterday leads in IST (139.609986ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
ℹ duration_ms 471.114624
```

Both tests also passed with `TZ=Asia/Kolkata` (524.891928 ms) and `TZ=America/New_York` (477.428834 ms). Only UTC has a recorded pre-fix run.

### After • Use two explicit IST midnights

```js
const DAY_MS = 24 * 60 * 60 * 1000;
const istNow = now.getTime() + IST_OFFSET_MS;

const ymd = new Date(istNow - DAY_MS)
  .toISOString()
  .slice(0, 10);

const today = new Date(istNow)
  .toISOString()
  .slice(0, 10);

const start = new Date(`${ymd}T00:00:00+05:30`);
const end = new Date(`${today}T00:00:00+05:30`);
```

```js
const leads = db.prepare(`
  SELECT id, name, email, team, created_at
  FROM leads
  WHERE created_at >= ? AND created_at < ?
  ORDER BY created_at
`).all(start.toISOString(), end.toISOString());
```

The next midnight belongs to the next digest. This avoids double counting at the boundary.

## 2. The dashboard sometimes showed zero leads

### Before • `server/app.js`, `GET /api/stats`

```js
let leadsToday = 0;
let counterDay = clock().toDateString();
```

The submission handler updated the counter only when processing a new lead.

```js
if (clock().toDateString() !== counterDay) {
  counterDay = clock().toDateString();
  leadsToday = 0;
}
leadsToday += 1;
```

```js
app.get('/api/stats', (req, res) => {
  res.json({ leadsToday });
});
```

Every application instance started at zero and counted only its own submissions. Restarting an instance lost its count. The counter checked for a new day only when a lead arrived.

### Test • `test/stats.test.js`

The tests insert leads directly into SQLite to simulate records the current process did not create. A controllable clock moves across midnight without another submission.

| Check | Before | After |
|---|---|---|
| Two existing leads | Fail. Returns 0. | Pass. Returns 2. |
| One lead before midnight, none the next day | Fail. The first assertion gets 0 instead of 1, so the second never runs. | Pass. The count changes from 1 to 0 at 18:30 UTC. |
| Three rows around the start of today | Fail. The IST filter check failed. | Pass. Counts 2 and excludes the row just before midnight. |

### Recorded test logs

```bash
TZ=UTC node --test test/stats.test.js
```

**Before**

```text
✖ dashboard counts existing database leads (137.062297ms)
✖ dashboard resets automatically at IST midnight (28.014526ms)
✖ dashboard counts only leads created today in IST (10.881307ms)
ℹ tests 3
ℹ pass 0
ℹ fail 3
ℹ duration_ms 716.288005
```

**After**

```text
✔ dashboard counts existing database leads (120.498495ms)
✔ dashboard resets automatically at IST midnight (27.402222ms)
✔ dashboard counts only leads created today in IST (10.40096ms)
ℹ tests 3
ℹ pass 3
ℹ fail 0
ℹ duration_ms 614.801554
```

### After • Count stored leads on each request

I removed the process counter and the increment from the submission handler. Each instance now reads the same database for the current IST day.

```js
app.get('/api/stats', (req, res) => {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

  const today = new Date(clock().getTime() + IST_OFFSET_MS)
    .toISOString()
    .slice(0, 10);

  const start = new Date(`${today}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 86400000);

  const { leadsToday } = db.prepare(`
    SELECT COUNT(*) AS leadsToday
    FROM leads
    WHERE created_at >= ? AND created_at < ?
  `).get(start.toISOString(), end.toISOString());

  res.json({ leadsToday });
});
```

## 3. The lead list took several seconds to load

### Before • `server/app.js`, `GET /api/leads`

After fetching the list, the route looked up each assigned owner and counted notes separately for every lead.

```js
const leads = db
  .prepare(`SELECT * FROM leads WHERE ${scope.where} ORDER BY created_at DESC`)
  .all(...scope.params);

const rows = leads.map((lead) => {
  const owner = lead.owner_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(lead.owner_id) : null;
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM notes WHERE lead_id = ?').get(lead.id);
  return { ...lead, owner_name: owner?.name ?? null, notes_count: count };
});
```

### Test • `test/performance.test.js`

| Check | Before | After |
|---|---|---|
| Count `db.prepare` calls for 400 assigned leads | Fail. Exceeded the two-call limit. | Pass. At most 2 calls. |
| Check one assigned lead with two notes and one unassigned lead without notes | Pass. Owner and counts are correct. | Pass. The first returns `User 1` and 2. The second returns `null` and 0. |

The test counts statement preparations. It does not measure network latency. The original loop prepared 400 owner lookups and 400 note counts in addition to the list query. The failure excerpt omits the exact total.

### Recorded test logs

```bash
node --test test/performance.test.js
```

**Before**

```text
✖ lead listing uses a bounded number of database queries (169.204142ms)
✔ lead listing returns correct owner names and note counts (21.11438ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1
ℹ duration_ms 743.83431
```

**After**

```text
✔ lead listing uses a bounded number of database queries (125.756713ms)
✔ lead listing returns correct owner names and note counts (25.642375ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
ℹ duration_ms 676.132609
```

### After • Fetch owners and note counts together

```js
const rows = db.prepare(`
  SELECT leads.*,
         users.name AS owner_name,
         COUNT(notes.id) AS notes_count
  FROM leads
  LEFT JOIN users ON users.id = leads.owner_id
  LEFT JOIN notes ON notes.lead_id = leads.id
  WHERE ${scope.where}
  GROUP BY leads.id
  ORDER BY leads.created_at DESC
`).all(...scope.params);
```

`LEFT JOIN` retains leads with no owner or notes. Counting `notes.id` gives zero when no note matches. Migration `004_add_indexes.sql` also indexes `notes(lead_id)`, `leads(created_at DESC)` and `leads(team, created_at DESC)`.

## 4. Managers could see another team’s leads

### Before • `server/lib/access.js` and `server/app.js`

```js
if (user.role === 'admin' || user.role === 'manager') return { where: '1 = 1', params: [] };
```

The list gave managers the same unrestricted access as administrators. The detail and note routes checked only the lead ID, so they also missed the team and ownership checks.

The detail and note handlers used these lookups, respectively.

```js
const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(req.params.id));
```

```js
const lead = db.prepare('SELECT id FROM leads WHERE id = ?').get(Number(req.params.id));
```

### Test • `test/access.test.js`

The fixture contains six users and five leads across Sales and Accounts. Each request uses the appropriate test user.

| Check | Before | After |
|---|---|---|
| Admin list | Pass. All 5 leads. | Pass. All 5 leads. |
| Sales manager list | Fail. All 5. | Pass. Only 3 Sales leads. |
| Accounts manager list | Fail. All 5. | Pass. Only 2 Accounts leads. |
| Sales member list | Pass. IDs 1 and 3. | Pass. Own and unassigned team leads only. |
| Manager reads another team’s lead | Fail. HTTP 200. | Pass. HTTP 404. |
| Manager adds a note outside their team | Fail. HTTP 201. | Pass. HTTP 404 and zero notes saved. |
| Member reads a colleague’s assigned lead | Fail. The 404 check failed. | Pass. HTTP 404. |
| Manager adds a note within their team | Pass. HTTP 201. | Pass. HTTP 201. |
| Signed-out user requests the list | Pass. HTTP 401. | Pass. HTTP 401. |

### Recorded test logs

```bash
node --test test/access.test.js
```

**Before**

```text
✔ admin can view all leads (133.918539ms)
✖ sales manager sees only sales leads (25.203451ms)
✖ accounts manager sees only accounts leads (15.440389ms)
✔ member sees only assigned and unassigned team leads (15.34371ms)
✖ manager cannot read another teams lead (11.59375ms)
✖ manager cannot add notes to another teams lead (28.086385ms)
✖ member cannot read a lead assigned to another member (10.165853ms)
✔ manager can add notes to own team leads (11.201538ms)
✔ unauthenticated requests are rejected (9.143433ms)
ℹ tests 9
ℹ pass 4
ℹ fail 5
ℹ duration_ms 784.196248
```

**After**

```text
✔ admin can view all leads (118.661865ms)
✔ sales manager sees only sales leads (23.114339ms)
✔ accounts manager sees only accounts leads (10.598185ms)
✔ member sees only assigned and unassigned team leads (12.427246ms)
✔ manager cannot read another teams lead (11.163859ms)
✔ manager cannot add notes to another teams lead (30.37264ms)
✔ member cannot read a lead assigned to another member (9.038737ms)
✔ manager can add notes to own team leads (10.134155ms)
✔ unauthenticated requests are rejected (9.664835ms)
ℹ tests 9
ℹ pass 9
ℹ fail 0
ℹ duration_ms 593.305054
```

### After • Apply the same rule to lists, details and notes

```js
if (user.role === 'manager') {
  return {
    where: 'leads.team = ?',
    params: [user.team]
  };
}
```

Admins retain full access. Members can see their assigned leads and unassigned leads in their team. Unknown roles receive no access. The detail handler now includes the scope in its lookup.

```js
const scope = leadScope(req.user);

const lead = db.prepare(`
  SELECT * FROM leads
  WHERE leads.id = ? AND (${scope.where})
`).get(Number(req.params.id), ...scope.params);
```

The note handler uses the same condition with `SELECT leads.id` before inserting a note. Both return HTTP 404 for an inaccessible lead.

```js
const scope = leadScope(req.user);

const lead = db.prepare(`
  SELECT leads.id FROM leads
  WHERE leads.id = ? AND (${scope.where})
`).get(Number(req.params.id), ...scope.params);
```

## 5. Existing notes appeared empty after migration

### Before • `server/migrations/003_notes_content.sql` and `server/seed.js`

```sql
ALTER TABLE notes ADD COLUMN content TEXT;
UPDATE notes SET content = body WHERE content IS NOT NULL;
```

The API displayed `notes.content`. Every existing row started with a null value in that column, so the update skipped precisely the rows that needed copying. The old text remained in `body`. The seed script also populated only `body`.

```js
const insertNote = db.prepare('INSERT INTO notes (lead_id, author_id, body, created_at) VALUES (?, ?, ?, ?)');
```

### Test • `test/migration.test.js`

The tests apply migrations 001 and 002, insert a legacy note, then apply 003 before running pending migrations. A separate test seeds a fresh temporary database.

| Check | Before | After |
|---|---|---|
| Restore the legacy note | Fail. `content` remains null. | Pass. Both columns contain “Original customer note”. |
| Preserve a newer edit | Pass. The edit survives. | Pass. “Updated formatted note” survives. |
| Run migrations twice | Fail. No pending migration restores the missing text. | Pass. The second run applies nothing and the text remains intact. |
| Seed a fresh database | Fail. 0 of 399 notes have content. | Pass. All 399 notes have content. |

### Recorded test logs

```bash
node --test test/migration.test.js
```

**Before**

```text
✖ migration restores missing note content (12.145874ms)
✔ migration preserves existing updated content (2.202026ms)
✖ migration can run repeatedly without data loss (4.287719ms)
✖ freshly seeded notes contain populated content (300.697347ms)
ℹ tests 4
ℹ pass 1
ℹ fail 3
ℹ duration_ms 541.822022
```

**After**

```text
✔ migration restores missing note content (7.306559ms)
✔ migration preserves existing updated content (2.586751ms)
✔ migration can run repeatedly without data loss (4.335693ms)
✔ freshly seeded notes contain populated content (284.701945ms)
ℹ tests 4
ℹ pass 4
ℹ fail 0
ℹ duration_ms 525.440267
```

The SQLite check on `data/lead-desk.db` confirmed 399 total notes, 399 populated values and 0 missing values.

### After • Restore only missing values and correct new seed data

I left migrations 001–003 unchanged. The runner records applied filenames, so an edit to 003 would never run on existing installations. I added `server/migrations/005_restore_notes_content.sql`.

```sql
UPDATE notes
SET content = body
WHERE content IS NULL;
```

In `server/seed.js` the insert now writes the same text to both columns.

```js
const insertNote = db.prepare('INSERT INTO notes (lead_id, author_id, body, content, created_at) VALUES (?, ?, ?, ?, ?)');
```

```js
const text = `Follow-up ${n + 1}: called, waiting on a reply.`;
insertNote.run(
  lastInsertRowid,
  team === 'sales' ? 2 : 3,
  text,
  text,
  created
);
```

## 6. Retried enquiries created duplicate leads and emails

### Before • `server/app.js`, `POST /api/leads`

The React form already reused its submission ID until success. The API recorded the email first and then inserted the lead without checking whether that ID had already succeeded.

```js
await mailer.send({
  to: email,
  subject: 'Thanks for your enquiry',
  body: `Hi ${name.trim()}, thanks for getting in touch. Our ${leadTeam} team will reply shortly.`,
});

const result = db
  .prepare('INSERT INTO leads (name, email, phone, message, team, submission_id) VALUES (?, ?, ?, ?, ?, ?)')
  .run(name.trim(), email.trim(), phone ?? null, message.trim(), leadTeam, submission_id ?? null);
```

### Test • `test/idempotency.test.js`

| Check | Before | After |
|---|---|---|
| Same ID submitted twice | Fail. The retry returned HTTP 201 instead of 200. | Pass. HTTP 201 then 200, same lead ID, one outbox row. |
| Ten concurrent requests with one ID | Fail. All ten requests returned HTTP 201. | Pass. One HTTP 201, nine HTTP 200 responses, one lead and one outbox row. |
| Different IDs | Pass. Two separate enquiries. | Pass. Two leads and two outbox rows. |
| No IDs | Pass. Both enquiries accepted. | Pass. Both enquiries accepted. |
| Force an outbox failure, then retry | Pass. The forced failure returned HTTP 500 and the retry succeeded. The old handler had not inserted the lead yet. | Pass. HTTP 500 leaves both tables empty. Retrying creates one lead and one outbox row. |

### Recorded test logs

```bash
node --test test/idempotency.test.js
```

**Before**

```text
✖ repeated submissions create only one lead and email (176.128785ms)
✖ concurrent submissions create one lead and email (53.894572ms)
✔ different submission IDs allow separate enquiries (31.451172ms)
✔ submissions without IDs remain supported (23.728272ms)
✔ failed email recording rolls back lead creation (31.116414ms)
ℹ tests 5
ℹ pass 3
ℹ fail 2
ℹ duration_ms 712.004883
```

**After**

```text
✔ repeated submissions create only one lead and email (170.902547ms)
✔ concurrent submissions create one lead and email (51.735636ms)
✔ different submission IDs allow separate enquiries (20.762004ms)
✔ submissions without IDs remain supported (12.746663ms)
✔ failed email recording rolls back lead creation (14.716268ms)
ℹ tests 5
ℹ pass 5
ℹ fail 0
ℹ duration_ms 688.151978
```

The pre-fix log printed `Error: Email recording failed` because the test deliberately rejected an outbox insert. That test passed both times. The duplicate tests failed at the status assertions before reaching the database counts.

### After • Store the submission key, lead and email together

Migration `006_submission_idempotency.sql` gives each submission ID one mapping. The primary key prevents two mappings for the same submission ID.

```sql
CREATE TABLE submission_keys (
  submission_id TEXT PRIMARY KEY NOT NULL,
  lead_id INTEGER NOT NULL REFERENCES leads(id)
);
```

The route starts a SQLite write transaction before looking up the key. A retry returns the original ID immediately.

```js
db.exec('BEGIN IMMEDIATE');
transactionStarted = true;

if (submissionId !== null) {
  const existing = db.prepare(`
    SELECT lead_id
    FROM submission_keys
    WHERE submission_id = ?
  `).get(submissionId);

  if (existing) {
    db.exec('COMMIT');
    transactionStarted = false;

    return res.status(200).json({
      id: existing.lead_id
    });
  }
}
```

For a new lead, the route records the key and calls the synchronous `enqueue` method in `server/lib/mailer.js` before committing.

```js
const result = db.prepare(`
  INSERT INTO leads
  (name, email, phone, message, team, submission_id)
  VALUES (?, ?, ?, ?, ?, ?)
`).run(
  name.trim(),
  email.trim(),
  phone ?? null,
  message.trim(),
  leadTeam,
  submissionId
);

const leadId = Number(result.lastInsertRowid);

if (submissionId !== null) {
  db.prepare(`
    INSERT INTO submission_keys (submission_id, lead_id)
    VALUES (?, ?)
  `).run(submissionId, leadId);
}

mailer.enqueue({
  to: email.trim(),
  subject: 'Thanks for your enquiry',
  body: `Hi ${name.trim()}, thanks for getting in touch. Our ${leadTeam} team will reply shortly.`
});

db.exec('COMMIT');
transactionStarted = false;
```

The handler returns HTTP 201 after committing. On error it rolls back any open transaction.

```js
} catch (error) {
  if (transactionStarted) {
    db.exec('ROLLBACK');
  }

  return res.status(500).json({
    error: 'Unable to process enquiry'
  });
}
```

The tests cover the simulated SQLite outbox on one test server. They do not establish exactly-once delivery by an external email provider or test separate Lambda instances.

## Final verification at `60f9c7d`

```text
$ npm test

> lead-desk@1.4.0 test
> node --test

✔ admin can view all leads (222.94572ms)
✔ sales manager sees only sales leads (29.130981ms)
✔ accounts manager sees only accounts leads (10.716928ms)
✔ member sees only assigned and unassigned team leads (24.450806ms)
✔ manager cannot read another teams lead (19.003296ms)
✔ manager cannot add notes to another teams lead (34.932536ms)
✔ member cannot read a lead assigned to another member (12.479493ms)
✔ manager can add notes to own team leads (12.145874ms)
✔ unauthenticated requests are rejected (9.664835ms)
✔ digest calculates correct IST day boundaries (6.647786ms)
✔ digest includes only yesterday leads in IST (317.914144ms)
✔ test/helpers.js (666.120117ms)
✔ repeated submissions create only one lead and email (403.363689ms)
✔ concurrent submissions create one lead and email (115.508342ms)
✔ different submission IDs allow separate enquiries (28.927937ms)
✔ submissions without IDs remain supported (20.836263ms)
✔ failed email recording rolls back lead creation (23.934977ms)
✔ health check responds (253.183187ms)
✔ enquiry form creates a lead and sends a thank-you email (78.318726ms)
✔ enquiry form rejects a missing email (45.917155ms)
✔ admin can list leads (38.435385ms)
✔ migration restores missing note content (26.7382ms)
✔ migration preserves existing updated content (4.530315ms)
✔ migration can run repeatedly without data loss (7.835978ms)
✔ freshly seeded notes contain populated content (852.121501ms)
✔ lead listing uses a bounded number of database queries (301.346151ms)
✔ lead listing returns correct owner names and note counts (33.503784ms)
✔ dashboard counts existing database leads (152.561157ms)
✔ dashboard resets automatically at IST midnight (30.528523ms)
✔ dashboard counts only leads created today in IST (12.308675ms)
ℹ tests 30
ℹ suites 0
ℹ pass 30
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1700.725424
```

## Optional check against the original release

This separate check compares two revisions. The logged runs above were taken during development. Run this block from the local clone. It uses the installed dependencies and copies the same 25 regression tests into two temporary snapshots. It prints each result and keeps both logs in a new temporary folder. The working tree, current branch and application database stay untouched.

```bash
(
  set -eu
  cd ~/lead-desk
  root=$(git rev-parse --show-toplevel)
  test -d "$root/node_modules/express"
  work=$(mktemp -d)
  echo "Comparison folder: $work"
  for rev in 5f0bd3d 60f9c7d; do
    dir="$work/$rev"
    mkdir "$dir"
    git archive "$rev" server test package.json | tar -x -C "$dir"
    ln -s "$root/node_modules" "$dir/node_modules"
    for suite in digest stats performance access migration idempotency; do
      git show "60f9c7d:test/$suite.test.js" > "$dir/test/$suite.test.js"
    done
    echo "Testing $rev"
    status=0
    (cd "$dir" && TZ=UTC node --test --test-reporter=tap \
      test/{digest,stats,performance,access,migration,idempotency}.test.js) \
      > "$work/$rev.tap" 2>&1 || status=$?
    cat "$work/$rev.tap"
    echo "Exit code for $rev: $status"
  done
)
```

Use Bash for the command above. The explicit filenames exclude the original tests and helper file. Compare the `ok` and `not ok` lines by test name. A setup error, such as a missing dependency, is not evidence of an incident.
