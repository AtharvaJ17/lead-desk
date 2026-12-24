CREATE TABLE submission_keys (
  submission_id TEXT PRIMARY KEY NOT NULL,
  lead_id INTEGER NOT NULL REFERENCES leads(id)
);

-- Preserve the earliest lead for previously received submission IDs.

INSERT INTO submission_keys (submission_id, lead_id)
SELECT submission_id, MIN(id)
FROM leads
WHERE submission_id IS NOT NULL
AND submission_id <> ''
GROUP BY submission_id;
