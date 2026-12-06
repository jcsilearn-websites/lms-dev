# The built SPA behind an unprivileged nginx (docs/deploy-gcp.md). Build from the repository root:
#   docker build -f infra/docker/frontend.Dockerfile --build-arg BUILD_ID=<commit> --build-arg VITE_SERVICE_WORKER=off -t lms-web .
# VITE_SERVICE_WORKER=off is the default here: turn the service worker on only after it was tried in staging (ADR 0025).

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY loadtest/package.json loadtest/
RUN pnpm install --frozen-lockfile --filter @lms/frontend...
COPY backend/src backend/src
COPY frontend frontend
COPY infra/docker/nginx-headers.mjs infra/docker/
ARG BUILD_ID=dev
ARG VITE_SERVICE_WORKER=off
# the host of the common sign-in page (the apex): must equal COMMON_LOGIN_HOSTS of the API (docs/adr/0027-common-login.md)
ARG VITE_COMMON_LOGIN_HOSTS=
ENV BUILD_ID=$BUILD_ID VITE_SERVICE_WORKER=$VITE_SERVICE_WORKER VITE_COMMON_LOGIN_HOSTS=$VITE_COMMON_LOGIN_HOSTS
RUN cd frontend && ./node_modules/.bin/vite build
# the security headers come from the ONE policy of the application (backend/src/contracts/csp.ts)
RUN node infra/docker/nginx-headers.mjs > /app/security-headers.conf

FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY infra/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
