# syntax=docker/dockerfile:1

# ---- dependencies: production only, cached unless the lockfile changes ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- runtime ----
FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=5000
WORKDIR /app

# npm/npx/corepack are not needed at runtime: less attack surface (it does not shrink
# the image, since the files still exist in the base layer underneath)
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src

# never run as root inside the container
USER node
EXPOSE 5000

# /api/health returns 503 when MongoDB is unreachable
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/api/health > /dev/null || exit 1

# the same image runs the worker: docker run ... node src/worker.js
CMD ["node", "src/server.js"]
