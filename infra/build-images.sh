#!/usr/bin/env bash
# Builds the four release images and pushes them (the "Deploy" workflow). PUSH=false builds only: the workflow's dry run, which needs no
# cloud account, so the exact build commands of a release are tried without releasing anything.
#   REPO=<registry path> TAG=<commit> [PUSH=false] [SERVICE_WORKER=off] [DOMAIN=<apex>] bash infra/build-images.sh
set -euo pipefail
: "${REPO:?}" "${TAG:?}"
PUSH="${PUSH:-true}"

publish() {
  if [[ "$PUSH" == "true" ]]; then
    docker push "$1"
  fi
}

for target in api worker migrate; do
  docker build -f infra/docker/backend.Dockerfile --target "$target" -t "$REPO/$target:$TAG" .
  publish "$REPO/$target:$TAG"
done

docker build -f infra/docker/frontend.Dockerfile \
  --build-arg BUILD_ID="$TAG" \
  --build-arg VITE_SERVICE_WORKER="${SERVICE_WORKER:-off}" \
  --build-arg VITE_COMMON_LOGIN_HOSTS="${DOMAIN:-}" \
  -t "$REPO/web:$TAG" .
publish "$REPO/web:$TAG"
