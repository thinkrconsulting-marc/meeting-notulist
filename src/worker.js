// Drains the durable webhook queue (Postgres). Runs right after a webhook is
// acknowledged (Vercel waitUntil), on page loads, and from the cron safety net.
export function createWorker({ store, service }) {
  async function drainOnce(limit = 10) {
    let processed = 0;
    const jobs = await store.claimDueWebhooks(limit);
    if (jobs.length) console.log(JSON.stringify({ msg: "drain_claimed", count: jobs.length }));
    for (const job of jobs) {
      try {
        const body = JSON.parse(job.payload);
        await service.handleWebhookEvent(body.event, body.data || {});
        await store.markWebhookDone(job.msg_id);
        console.log(JSON.stringify({ msg: "webhook_processed", event: job.event, msg_id: job.msg_id }));
      } catch (err) {
        console.log(JSON.stringify({ msg: "webhook_processing_failed", event: job.event, msg_id: job.msg_id, attempt: job.attempts + 1, error: String(err?.message || err).slice(0, 200) }));
        await store.markWebhookRetry(job.msg_id, job.attempts + 1, err.message);
      }
      processed++;
    }
    return processed;
  }
  // Serverless-safe: process jobs inside the current request, within a time budget.
  async function drainFor(budgetMs) {
    const deadline = Date.now() + budgetMs;
    let total = 0;
    while (Date.now() < deadline) {
      const n = await drainOnce(1);
      total += n;
      if (!n) break;
    }
    return total;
  }

  return { drainOnce, drainFor };
}
