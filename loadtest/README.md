# Load tests

[k6](https://k6.io) scripts for ShopSwift. Results and analysis: [docs/PERFORMANCE.md](../docs/PERFORMANCE.md).

## Setup

1. Install k6: `winget install k6`, `brew install k6` or see https://grafana.com/docs/k6/latest/set-up/install-k6/
2. Seed a realistic catalog and start the API:
   ```bash
   cd server
   npm run seed -- --fresh --count=50000
   RATE_LIMIT_ENABLED=false npm start
   ```
   All k6 traffic comes from a single IP, so turn the rate limiter off for load tests,
   or every user after the first 300 requests/minute just gets `429`.

## Run

```bash
# realistic shoppers: 100 users with think time, 30s sustained
k6 run loadtest/products.js

# capacity test: no think time, to find max requests/sec
k6 run -e THINK=0 -e VUS=50 loadtest/products.js

# options
k6 run -e BASE_URL=http://localhost:5000 -e VUS=200 -e DURATION=60s loadtest/products.js
```

| Variable | Default | Meaning |
|---|---|---|
| `BASE_URL` | `http://localhost:5000` | API to test |
| `VUS` | `100` | concurrent virtual users |
| `DURATION` | `30s` | sustained load phase (plus 10s ramp-up, 5s ramp-down) |
| `THINK` | `0.5` | max seconds between requests per user (`0` = stress mode) |

## Flash-sale rush test

`flash-sale.js` creates a sale of `UNITS` units and makes `BUYERS` users click "Buy now" at the same moment. It fails unless exactly `UNITS` orders are created, with zero unexpected errors.

```bash
# inside server/: create 500 throwaway buyers (load1..load500@shopswift.dev / loadtest)
npm run seed -- --fresh --load-users=500
RATE_LIMIT_ENABLED=false npm start
npm run worker            # optional: sends the confirmation emails

# from the repo root
k6 run loadtest/flash-sale.js
k6 run -e BUYERS=1000 -e UNITS=100 loadtest/flash-sale.js
```

## Run k6 inside Docker (recommended with docker compose)

Running k6 on the same Docker network avoids measuring the host-to-VM networking layer. Traffic goes through Nginx like a real user's:

```bash
# in .env: RATE_LIMIT_ENABLED=false, then: docker compose up -d
docker compose run --rm migrate node src/seed.js --fresh --count=50000 --load-users=500
docker run --rm --network shopswift_default -v "$PWD/loadtest:/scripts:ro" \
  grafana/k6 run -e BASE_URL=http://web:8080 /scripts/products.js
docker run --rm --network shopswift_default -v "$PWD/loadtest:/scripts:ro" \
  grafana/k6 run -e BASE_URL=http://web:8080 /scripts/flash-sale.js
```

Change the number of API instances with `docker compose up -d --scale api=6`. Nginx picks up the new replicas within 10 seconds.

## Thresholds

`products.js` fails if more than 1% of requests error or if p95 latency is over 200 ms. The custom `cache_hits` metric shows the Redis hit rate, read from the `X-Cache` response header.
