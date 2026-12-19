#!/usr/bin/env bash
# One-command deploy: backend stack (SAM), then the web app to S3 + CloudFront.
# Used by both a laptop (with an AWS profile) and GitHub Actions (with keys in repository secrets).
#   AWS_PROFILE=winter-safe ALERT_EMAIL=you@example.com bash scripts/deploy.sh   (ALERT_EMAIL only the first time)
set -euo pipefail
cd "$(dirname "$0")/.."
REGION="${AWS_REGION:-ap-south-1}"
STACK="${STACK:-winter-safe}"
command -v sam >/dev/null || sam() { sam.cmd "$@"; }   # Git Bash on Windows
# The alert address: given, or kept from the deployed stack (so CI never needs to know it).
ALERT_EMAIL="${ALERT_EMAIL:-$(aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Parameters[?ParameterKey=='AlertEmail'].ParameterValue" --output text 2>/dev/null || true)}"
: "${ALERT_EMAIL:?set ALERT_EMAIL on the first deploy (the address that gets approval and overdue emails)}"

echo "== backend: sam build + deploy ($STACK, $REGION)"
( cd infra && sam build --cached --parallel && \
  sam deploy --stack-name "$STACK" --region "$REGION" --resolve-s3 --resolve-image-repos \
    --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
    --parameter-overrides "AlertEmail=$ALERT_EMAIL" )

out() { aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
          --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
API_URL="$(out ApiUrl)"; SITE_URL="$(out SiteUrl)"; BUCKET="$(out SiteBucketName)"
DIST="$(aws cloudformation describe-stack-resource --stack-name "$STACK" --region "$REGION" \
          --logical-resource-id SiteCdn --query StackResourceDetail.PhysicalResourceId --output text 2>/dev/null || true)"

echo "== web: build against $API_URL"
( cd frontend && npm ci --no-audit --no-fund && VITE_API_URL="$API_URL" npm run build )
# Vite's hashed files under assets/ can be cached for a year; everything else (index.html, sw.js, icons) must revalidate.
aws s3 sync frontend/dist/assets "s3://$BUCKET/assets" --delete --region "$REGION" --cache-control "public,max-age=31536000,immutable"
aws s3 sync frontend/dist "s3://$BUCKET" --delete --region "$REGION" --exclude "assets/*" --cache-control "no-cache"
[ -n "$DIST" ] && aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/*" --query Invalidation.Id --output text
# Without CloudFront (account not yet verified) the same build is also published to Amplify Hosting, if configured.
AMPLIFY_APP_ID="${AMPLIFY_APP_ID:-d2dgfvrljuexjl}"   # the Amplify Hosting app (not a secret)
if [ -n "${AMPLIFY_APP_ID:-}" ]; then bash scripts/amplify_publish.sh "$AMPLIFY_APP_ID" frontend/dist; fi

echo "== live"
[ "$SITE_URL" = "none" ] && SITE_URL="https://main.${AMPLIFY_APP_ID}.amplifyapp.com"
echo "Site: $SITE_URL/?demo=1"
echo "API:  $API_URL"
curl -fsS "$API_URL/trips" >/dev/null && echo "API answers /trips"
