import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { QUEUE_NAMES, redisOptionsFromUrl } from './connection.js';

/*
 * Producer side of the job queues. The API only enqueues jobs; the separate worker
 * process (src/worker.js) runs them. So a slow or failing email provider never slows
 * down or breaks checkout.
 */

const JOB_DEFAULTS = {
  [QUEUE_NAMES.emails]: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 2000 }, // 2s, 4s, 8s, 16s
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
  [QUEUE_NAMES.flashSales]: {
    attempts: 10,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { age: 7 * 24 * 3600 },
    removeOnFail: false, // keep failed settlements for investigation
  },
};

const queues = new Map();

export function getQueue(name) {
  if (!env.redis.url) return null;
  if (!queues.has(name)) {
    queues.set(
      name,
      new Queue(name, {
        // fail fast instead of buffering commands while Redis is down
        connection: { ...redisOptionsFromUrl(), enableOfflineQueue: false, maxRetriesPerRequest: 1 },
        defaultJobOptions: JOB_DEFAULTS[name],
      })
    );
  }
  return queues.get(name);
}

const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms)),
  ]);

/**
 * Adds a job. Never throws: the request that triggered it must still succeed.
 * A jobId makes it idempotent, so a retried request can't create the same job twice.
 */
export async function enqueue(queueName, jobName, data, opts = {}) {
  const q = getQueue(queueName);
  if (!q) return null;
  try {
    return await withTimeout(q.add(jobName, data, opts), 2000);
  } catch (err) {
    console.warn(`Could not enqueue ${queueName}/${jobName} (${opts.jobId ?? 'no id'}):`, err.message);
    return null;
  }
}

export const enqueueEmail = (name, data, jobId) =>
  enqueue(QUEUE_NAMES.emails, name, data, { jobId });

export const getEmailQueue = () => getQueue(QUEUE_NAMES.emails);

export async function closeQueues() {
  await Promise.allSettled([...queues.values()].map((q) => q.close()));
}
