import { createStore } from "./db.js";
import { createRecallClient } from "./recallClient.js";
import { createSummarizer } from "./summarize.js";
import { createLiveAnswerer } from "./live.js";
import { createService } from "./service.js";
import { createWorker } from "./worker.js";
import { createHandler } from "./httpHandler.js";

// Composition root shared by Vercel, local runs, smoke mode and tests, so every
// path exercises the same boundaries. Tests only swap `query`, `fetchImpl`, `sleep`.
export function buildApp(config, { query, fetchImpl = globalThis.fetch, sleep, now, waitUntil } = {}) {
  if (!query) throw new Error("buildApp needs a database query function");
  const store = createStore(query);
  const recall = createRecallClient({ baseUrl: config.recallBaseUrl, apiKey: config.recallApiKey, fetchImpl, sleep });
  const summarizer = createSummarizer({ apiKey: config.anthropicApiKey, model: config.summaryModel, fetchImpl });
  const liveAnswerer = createLiveAnswerer({ apiKey: config.anthropicApiKey, model: config.summaryModel, ownerName: config.ownerName, fetchImpl });
  const service = createService({ config, store, recall, summarizer, liveAnswerer, fetchImpl, now });
  const worker = createWorker({ store, service });
  const handle = createHandler({ config, store, service, worker, waitUntil, now });
  return { store, recall, summarizer, service, worker, handle };
}
