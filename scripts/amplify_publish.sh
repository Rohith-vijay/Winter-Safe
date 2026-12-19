#!/usr/bin/env bash
# Publish a built web folder to an Amplify Hosting app (manual deploy, no Git connection).
#   bash scripts/amplify_publish.sh <app-id> frontend/dist
set -euo pipefail
APP="$1"; DIR="$2"; REGION="${AWS_REGION:-ap-south-1}"; BRANCH="${AMPLIFY_BRANCH:-main}"
ZIP="$(mktemp -d)/site.zip"
( cd "$DIR" && python -c "import shutil,sys; shutil.make_archive(sys.argv[1][:-4], 'zip', '.')" "$ZIP" )
read -r JOB URL < <(aws amplify create-deployment --app-id "$APP" --branch-name "$BRANCH" --region "$REGION" \
  --query "[jobId,zipUploadUrl]" --output text | tr -d "\r")
curl -fsS -X PUT -H "Content-Type: application/zip" --upload-file "$ZIP" "$URL"
aws amplify start-deployment --app-id "$APP" --branch-name "$BRANCH" --job-id "$JOB" --region "$REGION" --query "jobSummary.status" --output text
for _ in $(seq 1 60); do
  S="$(aws amplify get-job --app-id "$APP" --branch-name "$BRANCH" --job-id "$JOB" --region "$REGION" --query "job.summary.status" --output text | tr -d "\r")"
  [ "$S" = "SUCCEED" ] && { echo "Amplify: published job $JOB"; exit 0; }
  [ "$S" = "FAILED" ] && { echo "Amplify: job $JOB failed"; exit 1; }
  sleep 5
done
echo "Amplify: job $JOB still running"; exit 1
