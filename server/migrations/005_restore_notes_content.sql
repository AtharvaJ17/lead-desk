-- Restore legacy notes without overwriting existing content.

UPDATE notes
SET content = body
WHERE content IS NULL;
