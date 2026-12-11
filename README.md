# ⚡ ShopSwift

A full-stack **MERN e-commerce platform** built with flash sales in mind: high read traffic, limited stock, and many buyers competing for the same items.

> **Status:** Phase 1 (core MERN) complete. Caching, indexing, queues and Docker/Nginx deployment are on the [roadmap](#roadmap).

## Features

**Shop**
- Product catalog with search, category and price filters, sorting and pagination (filters are kept in the URL)
- Product pages with live stock indicators ("Only 3 left")
- Persistent server-side cart with stock validation
- Checkout with shipping address, GST and free-shipping rules
- Order history, order details, mock card payment, cancellation

**Admin panel**
- Dashboard: revenue, order counts by status, low-stock alerts, recent orders
- Product management: create, edit, deactivate and reactivate
- Order management with an enforced status workflow (`pending → paid → shipped → delivered`)
- User management: promote or demote admins

## Engineering highlights

| Problem | Solution |
|---|---|
| Two users buying the last item at the same time | Stock is reserved with a conditional atomic update (`findOneAndUpdate({ stock: { $gte: qty } }, { $inc: { stock: -qty } })`). If any item in the order fails, earlier reservations are rolled back. Tested with 10 concurrent buyers on 3 units: exactly 3 orders succeeded and stock never went below 0. |
| Price tampering from the client | Order prices are always read from the database and totals are calculated on the server. |
| Secure auth | Short-lived JWT access token kept in memory, plus a rotating refresh token in an `httpOnly`, `SameSite=strict` cookie. `tokenVersion` allows "log out from all devices". |
| Many parallel 401s when the token expires | The Axios interceptor shares one in-flight refresh request, then retries the queued calls. |
| Double cancellation restocking twice | The status flip is an atomic compare-and-set, so stock is restored once. |
| Old orders changing when a product is edited | Order items store a snapshot of name, price and image. Products are soft-deleted. |
| Bad input | Every body and query is validated with Zod. One central error handler maps Mongoose errors to clean 4xx responses. |

## Tech stack

- **Frontend:** React 19, React Router 7, Axios, Vite
- **Backend:** Node.js, Express 5, Mongoose 9, Zod, JWT, bcrypt, Helmet
- **Database:** MongoDB

## Project structure

```
ShopSwift/
├── client/                 # React + Vite SPA
│   └── src/
│       ├── api/            # axios instance + token refresh interceptor
│       ├── context/        # Auth and Cart state
│       ├── components/     # Navbar, ProductCard, shared UI
│       └── pages/          # shop pages + admin/ panel
└── server/                 # Express REST API
    └── src/
        ├── config/         # env + db connection
        ├── models/         # User, Product, Cart, Order
        ├── controllers/    # business logic
        ├── routes/         # route definitions
        ├── middleware/     # auth, validation, errors
        ├── validators/     # zod schemas
        └── seed.js         # demo data
```

## Getting started

**Prerequisites:** Node.js 20+ and MongoDB (local, Atlas, or `docker run -d -p 27017:27017 mongo:8`).

```bash
# 1. API
cd server
cp .env.example .env        # then set your own JWT secrets
npm install
npm run seed -- --fresh     # demo users + products
npm run dev                 # http://localhost:5000

# 2. Client (new terminal)
cd client
npm install
npm run dev                 # http://localhost:5173
```

**Demo accounts**

| Role | Email | Password |
|---|---|---|
| Admin | `admin@shopswift.dev` | `admin123` |
| User | `user@shopswift.dev` | `user123` |

To generate a large catalog for load testing: `npm run seed -- --count=5000`

## API overview

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/auth/register` · `/login` · `/refresh` · `/logout` | Public |
| POST | `/api/auth/logout-all` · GET `/api/auth/me` | User |
| GET | `/api/products?keyword=&category=&minPrice=&maxPrice=&sort=&page=&limit=` | Public |
| GET | `/api/products/:idOrSlug` · `/api/products/categories` | Public |
| POST / PATCH / DELETE | `/api/products` · `/api/products/:id` | Admin |
| GET / DELETE | `/api/cart` | User |
| POST / PATCH / DELETE | `/api/cart/items` · `/api/cart/items/:productId` | User |
| POST | `/api/orders` | User |
| GET | `/api/orders/mine` · `/api/orders/:id` | User (owner) / Admin |
| PATCH | `/api/orders/:id/pay` · `/api/orders/:id/cancel` | User (owner) |
| GET · PATCH | `/api/orders` · `/api/orders/:id/status` | Admin |
| GET · PATCH | `/api/admin/stats` · `/api/admin/users` · `/api/admin/users/:id/role` | Admin |
| GET | `/api/health` | Public |

## Roadmap

- [x] **Phase 1:** Core MERN: auth, products, cart, orders, admin panel
- [ ] **Phase 2:** Performance: MongoDB compound and text indexes (with `explain()` before/after), Redis cache-aside for products, k6 load tests
- [ ] **Phase 3:** System design: Redis atomic stock for flash sales, Redis rate limiter, BullMQ worker for emails and invoices, Socket.io live stock
- [ ] **Phase 4:** DevOps: Docker and docker-compose, Nginx reverse proxy and load balancer across 3 API instances
- [ ] **Phase 5:** Deployment: AWS EC2, HTTPS with Let's Encrypt, GitHub Actions CI/CD

## License

MIT
