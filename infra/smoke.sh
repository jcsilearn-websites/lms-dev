#!/usr/bin/env bash
# Checks a deployed environment from outside: bash infra/smoke.sh https://admin.<domain>
set -euo pipefail
BASE="${1:?usage: smoke.sh https://admin.<domain>}"
headers() { curl -fsS --max-time 30 -o /dev/null -D - "$BASE$1" | tr -d '\r' | tr '[:upper:]' '[:lower:]'; }
want() { grep -q -- "$2" <<<"$1" || { echo "FAILED: $3" >&2; exit 1; }; }

curl -fsS --max-time 30 --retry 6 --retry-delay 10 --retry-all-errors "$BASE/api/health/ready"
echo
page=$(headers /)
want "$page" "content-security-policy: default-src 'none'" "the pages carry the Content-Security-Policy"
want "$page" "cache-control: no-cache" "the HTML is revalidated"
for file in /sw.js /sw-control.json; do
  want "$(headers "$file")" "cache-control: no-cache, no-store, must-revalidate" "$file is never cached"
done
# an unsigned request for a video file must never be served
code=$(curl -s --max-time 30 -o /dev/null -w '%{http_code}' "$BASE/video/00000000-0000-0000-0000-000000000000/x/hls/master.m3u8")
[[ "$code" == "403" ]] || { echo "FAILED: unsigned video request answered $code, expected 403" >&2; exit 1; }
echo "smoke checks passed for $BASE"
