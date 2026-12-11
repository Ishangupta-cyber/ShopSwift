/**
 * ShopSwift read-traffic load test (k6).
 *
 * Simulates shoppers browsing during a sale: home page, category pages,
 * filters and sorts, popular product pages and keyword search.
 *
 *   k6 run loadtest/products.js
 *   k6 run -e BASE_URL=http://localhost:5000 -e VUS=100 -e DURATION=30s loadtest/products.js
 *
 * Capacity (stress) mode, with no think time, to find the max requests/sec:
 *   k6 run -e THINK=0 -e VUS=50 loadtest/products.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000';
const VUS = Number(__ENV.VUS || 100);
const DURATION = __ENV.DURATION || '30s';
const THINK = Number(__ENV.THINK ?? 0.5); // max seconds a shopper waits between clicks

const cacheHits = new Rate('cache_hits');

export const options = {
  scenarios: {
    shoppers: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '10s', target: VUS }, // ramp up
        { duration: DURATION, target: VUS }, // sustained load
        { duration: '5s', target: 0 }, // ramp down
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // < 1% errors
    http_req_duration: ['p(95)<200'], // 95% of requests under 200ms
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const CATEGORIES = ['electronics', 'fashion', 'home', 'books', 'sports', 'beauty'];
const SORTS = ['newest', 'price_asc', 'price_desc', 'rating'];
const KEYWORDS = ['speaker', 'watch', 'backpack', 'lamp', 'premium', 'smart', 'eco', 'mug'];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
// skewed choice: low indexes much more likely (popular products / first pages)
const pickHot = (arr) => arr[Math.floor(arr.length * Math.random() ** 3)];

/** Collects real product slugs once before the test starts. */
export function setup() {
  const slugs = [];
  for (let page = 1; page <= 5; page++) {
    const res = http.get(`${BASE_URL}/api/products?sort=rating&limit=40&page=${page}`);
    if (res.status !== 200) throw new Error(`Setup failed: ${res.status} ${res.body}`);
    for (const p of res.json('products')) slugs.push(p.slug);
  }
  return { slugs };
}

function get(path, name) {
  const res = http.get(`${BASE_URL}${path}`, { tags: { name } });
  check(res, { 'status is 200': (r) => r.status === 200 });
  const xc = res.headers['X-Cache'];
  if (xc) cacheHits.add(xc === 'HIT');
  return res;
}

export default function ({ slugs }) {
  const r = Math.random();
  const page = pickHot([1, 1, 1, 2, 2, 3, 4, 5]);

  if (r < 0.25) {
    get(`/api/products?page=${page}`, 'home');
  } else if (r < 0.5) {
    get(`/api/products?category=${pick(CATEGORIES)}&page=${page}`, 'category');
  } else if (r < 0.65) {
    const min = pick([0, 500, 1000, 2000]);
    get(
      `/api/products?category=${pick(CATEGORIES)}&minPrice=${min}&maxPrice=${min + 3000}&sort=${pick(SORTS)}`,
      'filtered'
    );
  } else if (r < 0.9) {
    get(`/api/products/${pickHot(slugs)}`, 'product');
  } else {
    get(`/api/products?keyword=${pick(KEYWORDS)}`, 'search');
  }

  if (THINK > 0) sleep(Math.random() * THINK); // think time between clicks
}
