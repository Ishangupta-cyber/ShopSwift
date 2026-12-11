# Performance

Every number here comes from a script in this repo, so it can be reproduced.

**Setup:** 50,016 products (`npm run seed -- --fresh --count=50000`), MongoDB 8 in Docker on a Windows 11 laptop, API and database on the same machine.

## 1. MongoDB indexes

Run with `npm run bench:queries`. The script drops the secondary indexes, measures each real shop query with `explain('executionStats')` plus a median of 30 timed runs, recreates the indexes and measures again.

| Query | Before (no index) | After (indexed) | Median time | Speed-up |
|---|---|---|---|---|
| Home page (newest)<br><sub>`GET /products`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_createdAt_-1)` | 30.70 → 1.95 ms | **15.7×** |
| Category page<br><sub>`?category=electronics`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_category_1_createdAt_-1)` | 27.24 → 2.10 ms | **13.0×** |
| Category + price range, cheapest first<br><sub>`?category=fashion&minPrice=1000&maxPrice=3000&sort=price_asc`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_category_1_price_1)` | 25.65 → 1.99 ms | **12.9×** |
| Most expensive first<br><sub>`?sort=price_desc`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_price_1)` | 30.41 → 1.95 ms | **15.6×** |
| Top rated<br><sub>`?sort=rating`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_rating_-1)` | 30.15 → 1.84 ms | **16.4×** |
| Keyword search<br><sub>`?keyword=speaker`</sub> | 50,016 docs · `$regex` + `COLLSCAN` | 12,500 docs · `TEXT_MATCH(product_text_search)` | 50.14 → 16.83 ms | **3.0×** |
| Admin low-stock alert<br><sub>`GET /admin/stats`</sub> | 50,016 docs · `SORT > COLLSCAN` | 10 docs · `IXSCAN(isActive_1_stock_1)` | 34.31 → 1.83 ms | **18.8×** |

**Documents examined across all 7 queries: 350,112 → 12,570 (96.4% less).**

### Why these indexes

- **ESR rule (Equality → Sort → Range).** `{ isActive, category, price }` serves "category = X, price between A and B, sorted by price" from the index alone. MongoDB reads exactly 12 entries and stops, with no in-memory `SORT` stage.
- `isActive` leads every index because every public query filters on it.
- **Keyword search** moved from an unanchored `$regex` (which can never use an index) to a weighted **text index** (`name: 10, brand: 5, description: 1`).
- **Write cost.** 7 indexes on products is acceptable because the catalog is read far more than it is written. Orders get only the 3 indexes their pages need.
- **Production.** `autoIndex` is disabled in production, because building an index on startup can block a large collection. Indexes are created on purpose with `npm run indexes:sync` during deploy.

### Known limits

- **Keyword search on common words.** "speaker" matches 1 in 8 products, so 12,500 documents are fetched and then sorted by date. Next steps would be Atlas Search, or sorting by relevance score with a cap.
- **Text search matches whole words and their stems**, so "speakers" matches "speaker". It does not match partial words: "spea" will not find "speaker". Autocomplete would need Atlas Search or an n-gram index.
- **Deep pages** (`?page=2000`) still pay for `skip()`. Cursor-based pagination (`?after=<lastId>`) would fix that if it ever matters.

## 2. Redis cache (cache-aside)

Product listings, product pages and categories are cached in Redis (`server/src/utils/cache.js`). Every response carries an `X-Cache: HIT | MISS | BYPASS` header so the cache can be watched live.

| Design choice | Why |
|---|---|
| **Cache-aside** with a 60s TTL (+10% random jitter) | Simple and safe. Jitter stops thousands of keys written at the same moment from all expiring at the same moment. |
| **Versioned keys** (`products:v7:list:...`). Admin writes run `INCR cache:version:products` | Invalidates every cached listing in O(1), without `KEYS`/`SCAN`, and works across many API instances. |
| **Request coalescing** (in-flight promise map) | Stops a cache stampede. Measured: **50 concurrent requests for an uncached page caused ~1 MongoDB query instead of 50.** |
| **Fail-open**: if Redis is down, the API reads from MongoDB (`X-Cache: BYPASS`) and reconnects in the background | The cache is an optimization, never a single point of failure. Tested by stopping Redis mid-traffic: every request still returned 200. |
| **Admins bypass the cache** | The admin panel always sees fresh data, including hidden products. |
| **Orders do not invalidate the cache** | During a flash sale every purchase would wipe the cache exactly when it matters most. Displayed stock can be up to 60s old, but this is safe: cart and checkout always check stock atomically in MongoDB. Live stock is a Phase 3 item. |

## 3. Load tests (k6)

Script: [`loadtest/products.js`](../loadtest/products.js). Traffic mix: 25% home page, 25% category pages, 15% filtered/sorted listings, 25% product pages (skewed towards popular products, as in a real sale) and 10% keyword search. A single Node.js API process; k6, MongoDB and Redis all ran on the same laptop.

Three setups, same data (50,016 products):
- **A**: no compound indexes, no cache (only `_id`, `slug` and the text index, so search still works)
- **B**: compound indexes, no cache
- **C**: compound indexes plus Redis cache

### Realistic traffic: 100 shoppers, 0–0.5s think time, 30s sustained

| Setup | Requests/sec | Median | p95 | p99 | Errors | Cache hit rate |
|---|---|---|---|---|---|---|
| A: no indexes, no cache | 64 | 1,044 ms | 2,399 ms | 2,815 ms | 0% | — |
| B: indexes | 310 | 12.5 ms | 48.9 ms | 78.6 ms | 0% | — |
| C: indexes + Redis | 326 | **3.8 ms** | **6.7 ms** | **11.2 ms** | 0% | **97.7%** |

**p95 latency: 2,399 ms → 6.7 ms (358× faster).** Requests/sec is similar for B and C here because the shoppers' think time limits how fast requests arrive; the stress test below shows the real capacity.

### Capacity (stress) test: 50 users, no think time, 20s sustained

| Setup | Max throughput | Median | p95 | p99 | Errors | Cache hit rate |
|---|---|---|---|---|---|---|
| A: no indexes, no cache | 63 req/s | 601 ms | 1,411 ms | 1,692 ms | 0% | — |
| B: indexes | 462 req/s | 91 ms | 131 ms | 157 ms | 0% | — |
| C: indexes + Redis | **1,305 req/s** | **27 ms** | **49 ms** | **61 ms** | 0% | **99.3%** |

**Throughput: 63 → 1,305 req/s (20.7×)** on a single Node process. Indexes gave 7.3×; Redis gave another 2.8× on top.

### How to reproduce

```bash
cd server
npm run seed -- --fresh --count=50000
npm start                                       # with REDIS_URL set (or CACHE_ENABLED=false for setup B)
k6 run loadtest/products.js                     # realistic traffic (run from the repo root)
k6 run -e THINK=0 -e VUS=50 loadtest/products.js  # capacity test
```
