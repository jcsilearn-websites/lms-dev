# API, worker and migration/operations images from one build (docs/deploy-gcp.md). Build from the repository root:
#   docker build -f infra/docker/backend.Dockerfile --target api     -t lms-api .
#   docker build -f infra/docker/backend.Dockerfile --target worker  -t lms-worker .
#   docker build -f infra/docker/backend.Dockerfile --target migrate -t lms-migrate .
# No ffmpeg on purpose: production transcodes with the managed provider (ADR 0015).

FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY loadtest/package.json loadtest/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter @lms/backend
COPY backend/src backend/src
COPY backend/tsconfig.json backend/tsup.config.ts backend/
RUN cd backend && ./node_modules/.bin/tsup

FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter @lms/backend

FROM node:24-bookworm-slim AS runtime
# argon2 runs on the libuv thread pool, which must be sized before the process starts
ENV NODE_ENV=production UV_THREADPOOL_SIZE=8
WORKDIR /app/backend
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/backend/node_modules /app/backend/node_modules
COPY backend/package.json ./

# ---- migrations and owner scripts (a Cloud Run job): the sources run with tsx, so every `pnpm ...` operator command of the docs
# runs as the job's ARGUMENT: src/cli/<name>.ts (admin:create, privacy:reapply-erasures, mfa:reset, mfa:rekey) or
# ../scripts/backup/<name>.mjs. Without an argument the image migrates.
FROM runtime AS migrate
RUN npm install --global --no-audit --no-fund tsx@4.23.15 && npm cache clean --force
COPY backend/src ./src
COPY backend/migrations ./migrations
COPY scripts/backup /app/scripts/backup
USER node
ENTRYPOINT ["tsx"]
CMD ["src/db/migrate-cli.ts"]

FROM runtime AS worker
COPY --from=build /app/backend/dist ./dist
USER node
EXPOSE 3001
# Cloud Run ignores HEALTHCHECK (infra/terraform has the probes); it serves `docker run` and other orchestrators
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.WORKER_HEALTH_PORT||3001)+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/worker.js"]

FROM runtime AS api
COPY --from=build /app/backend/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/server.js"]
