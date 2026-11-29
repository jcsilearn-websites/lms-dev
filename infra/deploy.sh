#!/usr/bin/env bash
# Deploys one image tag to one environment (the pipeline and, by hand, a person with the same rights).
#   PROJECT=... REGION=... TAG=<commit> MIGRATE=true bash infra/deploy.sh
# MIGRATE=false is the ROLLBACK: migrations are forward-only and written expand/contract, so the previous release runs on the
# newer schema (docs/deploy-gcp.md, "Roll back").
set -euo pipefail
: "${PROJECT:?}" "${REGION:?}" "${TAG:?}"
MIGRATE="${MIGRATE:-true}"
[[ "$TAG" =~ ^[0-9a-f]{7,40}$ ]] || { echo "TAG must be a commit id" >&2; exit 1; }
REPO="${REGION}-docker.pkg.dev/${PROJECT}/lms"
gc() { gcloud --project "$PROJECT" --quiet "$@"; }

echo "Revisions serving before this deploy (for a rollback by revision):"
for service in lms-api lms-worker lms-web; do
  gc run services describe "$service" --region "$REGION" --format="value(metadata.name,status.latestReadyRevisionName)"
done

# 1. the migrations first, from the image of THIS release; a failure stops the deploy and leaves the running release alone
if [[ "$MIGRATE" == "true" ]]; then
  gc run jobs update lms-migrate --region "$REGION" --image "$REPO/migrate:$TAG"
  gc run jobs execute lms-migrate --region "$REGION" --wait
fi

# the erasure re-apply job (run by a person after a restore) carries the code of the running release
gc run jobs update lms-reapply-erasures --region "$REGION" --image "$REPO/migrate:$TAG"

# 2. the services: the worker first (it understands the jobs a newer API enqueues), then the API, then the pages
for pair in worker:lms-worker api:lms-api web:lms-web; do
  gc run services update "${pair#*:}" --region "$REGION" --image "$REPO/${pair%:*}:$TAG"
  # in case traffic was pinned to a revision by an earlier rollback
  gc run services update-traffic "${pair#*:}" --region "$REGION" --to-latest
done
