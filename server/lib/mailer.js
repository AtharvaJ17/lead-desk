// Record outgoing mail in the local outbox.
export function createMailer(db, { delayMs = 25 } = {}) {
  function enqueue({ to, subject, body }) {
    db.prepare(`
      INSERT INTO outbox (to_addr, subject, body)
      VALUES (?, ?, ?)
    `).run(to, subject, body);
  }

  return {
    enqueue,

    async send(message) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
      enqueue(message);
    },
  };
}
