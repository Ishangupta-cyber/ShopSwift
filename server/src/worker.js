/**
 * Background worker: a separate process from the API (npm run worker).
 * Scale it independently: run more workers when the queue backs up.
 */
import { UnrecoverableError, Worker } from 'bullmq';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { env } from './config/env.js';
import { orderConfirmationEmail, orderStatusEmail } from './emails/templates.js';
import { Order } from './models/Order.js';
import './models/User.js'; // registers the model used by populate()
import { QUEUE_NAMES, redisOptionsFromUrl } from './queues/connection.js';
import { sendMail } from './services/mailer.js';

if (!env.redis.url) {
  console.error('REDIS_URL is required to run the worker');
  process.exit(1);
}

const emailHandlers = {
  'order-confirmation': (order) => orderConfirmationEmail(order, order.user),
  'order-status': (order, data) => orderStatusEmail(order, order.user, data.status),
};

async function processEmail(job) {
  const build = emailHandlers[job.name];
  if (!build) throw new UnrecoverableError(`Unknown email job: ${job.name}`);

  const order = await Order.findById(job.data.orderId).populate('user', 'name email').lean();
  // nothing to retry if the order or user no longer exists
  if (!order?.user) throw new UnrecoverableError(`Order ${job.data.orderId} not found`);

  const email = build(order, job.data);
  await sendMail({ to: order.user.email, ...email }); // throws -> BullMQ retries with backoff
  return { to: order.user.email, subject: email.subject };
}

async function start() {
  await connectDB();

  const worker = new Worker(QUEUE_NAMES.emails, processEmail, {
    connection: { ...redisOptionsFromUrl(), maxRetriesPerRequest: null }, // required by BullMQ workers
    concurrency: 5,
    limiter: { max: 10, duration: 1000 }, // stay under the email provider's rate limit
  });

  worker.on('ready', () => console.log(`Email worker ready (pid ${process.pid})`));
  worker.on('completed', (job, result) =>
    console.log(`✔ ${job.name} #${job.id} -> ${result.to}`)
  );
  worker.on('failed', (job, err) => {
    const attempts = job ? `${job.attemptsMade}/${job.opts.attempts}` : '';
    console.warn(`✖ ${job?.name} #${job?.id} failed (attempt ${attempts}): ${err.message}`);
  });
  worker.on('error', (err) => console.error('Worker error:', err.message));

  const shutdown = async (signal) => {
    console.log(`${signal} received, finishing active jobs...`);
    await worker.close(); // waits for in-progress jobs
    await mongoose.connection.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Worker failed to start:', err);
  process.exit(1);
});
