import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { QUEUE_NAMES, redisOptionsFromUrl } from './connection.js';

/*
 * Producer side of the email queue. The API only enqueues jobs, the separate
 * worker process (src/worker.js) sends them. So a slow or failing email provider
 * never slows down or breaks checkout.
 */

let queue = null;

export function getEmailQueue() {
  if (!env.redis.url) return null;
  queue ??= new Queue(QUEUE_NAMES.emails, {
    // fail fast instead of buffering commands while Redis is down
    connection: { ...redisOptionsFromUrl(), enableOfflineQueue: false, maxRetriesPerRequest: 1 },
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 2000 }, // 2s, 4s, 8s, 16s
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  });
  return queue;
}

const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms)),
  ]);

/**
 * Enqueues an email job. Never throws: an order must succeed even if the queue is down.
 * jobId makes it idempotent, so a retried request can't send the same email twice.
 */
export async function enqueueEmail(name, data, jobId) {
  const q = getEmailQueue();
  if (!q) return null;
  try {
    return await withTimeout(q.add(name, data, { jobId }), 2000);
  } catch (err) {
    console.warn(`Could not enqueue "${name}" email (${jobId}):`, err.message);
    return null;
  }
}

export async function closeEmailQueue() {
  if (queue) await queue.close().catch(() => {});
}
