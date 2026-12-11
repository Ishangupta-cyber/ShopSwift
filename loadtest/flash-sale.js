/**
 * Flash-sale rush test (k6): many buyers hit "Buy now" at the same moment.
 *
 * Proves the sale never oversells, that exactly UNITS buyers win, and that the
 * per-customer limit holds under concurrency.
 *
 * Prepare (inside server/):
 *   npm run seed -- --fresh --load-users=500
 *   RATE_LIMIT_ENABLED=false npm start      # all buyers share one IP in a local test
 *
 * Run (from the repo root):
 *   k6 run loadtest/flash-sale.js
 *   k6 run -e BUYERS=1000 -e UNITS=100 loadtest/flash-sale.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000';
const BUYERS = Number(__ENV.BUYERS || 500);
const UNITS = Number(__ENV.UNITS || 50);
const START_IN_SEC = Number(__ENV.START_IN || 20); // time for every buyer to log in first

const won = new Counter('flash_won');
const soldOut = new Counter('flash_sold_out');
const limitBlocked = new Counter('flash_limit_blocked');
const unexpected = new Counter('flash_unexpected');
const claimTime = new Trend('flash_claim_duration', true);

export const options = {
  setupTimeout: '60s',
  scenarios: {
    rush: { executor: 'per-vu-iterations', vus: BUYERS, iterations: 1, maxDuration: '3m' },
  },
  thresholds: {
    flash_won: [`count==${UNITS}`], // exactly the units on sale, never more
    flash_unexpected: ['count==0'], // no 5xx or unknown errors
    flash_claim_duration: ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const json = { headers: { 'Content-Type': 'application/json' } };
const auth = (token) => ({ headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });

const ADDRESS = {
  fullName: 'Load Buyer',
  address: '1 Benchmark Street',
  city: 'Bengaluru',
  postalCode: '560001',
  country: 'India',
  phone: '9876543210',
};

function login(email, password) {
  const res = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({ email, password }), json);
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${res.body}`);
  return res.json('accessToken');
}

/** Admin creates a sale that starts in START_IN_SEC seconds. */
export function setup() {
  const admin = login(__ENV.ADMIN_EMAIL || 'admin@shopswift.dev', __ENV.ADMIN_PASSWORD || 'admin123');

  const list = http.get(`${BASE_URL}/api/products?limit=50&sort=price_desc`, auth(admin)).json('products');
  const product = list.find((p) => p.stock >= UNITS);
  if (!product) throw new Error(`No product with at least ${UNITS} units in stock`);

  const startsAt = Date.now() + START_IN_SEC * 1000;
  const res = http.post(
    `${BASE_URL}/api/flash-sales`,
    JSON.stringify({
      productId: product._id,
      salePrice: Math.round(product.price / 2),
      quantity: UNITS,
      perUserLimit: 1,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(startsAt + 10 * 60 * 1000).toISOString(),
    }),
    auth(admin)
  );
  if (res.status !== 201) throw new Error(`Could not create sale: ${res.status} ${res.body}`);

  console.log(`Sale ${res.json('sale._id')}: ${UNITS} x "${product.name}" for ${BUYERS} buyers`);
  return { saleId: res.json('sale._id'), startsAt };
}

export default function ({ saleId, startsAt }) {
  // shoppers arrive and log in over the seconds before the sale, not all in the same ms
  sleep(Math.random() * Math.max((startsAt - Date.now()) / 1000 - 5, 0));
  const token = login(`load${__VU}@shopswift.dev`, 'loadtest');

  // everyone waits for the sale to open, then clicks within the same ~100ms
  const wait = (startsAt - Date.now()) / 1000;
  if (wait > 0) sleep(wait + Math.random() * 0.1);

  const url = `${BASE_URL}/api/flash-sales/${saleId}/claim`;
  const body = JSON.stringify({ shippingAddress: ADDRESS, quantity: 1 });
  const res = http.post(url, body, auth(token));
  claimTime.add(res.timings.duration);

  if (res.status === 201) {
    won.add(1);
    // a winner trying again must hit the per-customer limit
    const again = http.post(url, body, auth(token));
    if (again.status === 409 && String(again.json('message')).includes('limit')) limitBlocked.add(1);
    else unexpected.add(1);
  } else if (res.status === 409 && String(res.json('message')).includes('Sold out')) {
    soldOut.add(1);
  } else {
    unexpected.add(1);
    console.error(`Unexpected ${res.status}: ${res.body}`);
  }
}

export function teardown({ saleId }) {
  const sale = http.get(`${BASE_URL}/api/flash-sales/${saleId}`).json('sale');
  console.log(`Sale ${saleId} finished with ${sale.remaining} of ${sale.quantity} units left`);
  check(sale, { 'sale sold out exactly (0 left)': (s) => s.remaining === 0 });
}
