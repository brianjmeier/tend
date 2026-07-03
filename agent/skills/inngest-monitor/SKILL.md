---
name: inngest-monitor
description: Monitor Inngest function runs in production using the REST API. Query events, check run status, detect failures, bulk cancel runs, and resolve GCS-stored payloads.
license: MIT
compatibility: opencode
metadata:
  audience: engineers
  workflow: monitoring
---

# Inngest Production Monitoring Skill

Use this skill when you need to monitor, debug, or manage Inngest function runs in production environments. The Inngest MCP only works with local dev servers - for production, use this REST API approach.

## Prerequisites

1. `gcloud` CLI installed
2. Authenticated to GCP (see below)
3. Access to the appropriate GCP project
4. `curl` and `jq` installed

## GCP Authentication

Before you can fetch the Inngest signing key, you must be authenticated with gcloud.

### Check if Already Authenticated

```bash
gcloud auth list
```

If you see an active account, you're authenticated. If not, or if you need to switch accounts:

### Login to GCP

```bash
gcloud auth login
```

This opens a browser for OAuth authentication. Use your Theo AI Google account.

### Verify Access to Secrets

```bash
# Test access (should return the key, not an error)
gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=theoai-dev
```

If you get a permission error, contact the team to get Secret Manager access.

---

## GCP Project Names

The Inngest signing key is stored per-environment in these GCP projects:

| Environment | GCP Project      | Cloud Run Service        |
|-------------|------------------|--------------------------|
| Development | `theoai-dev`     | `theo-pred-eng-dev`      |
| Staging     | `theoai-staging` | `theo-pred-eng-staging`  |
| Production  | `theoai-prod`    | `theo-pred-eng-prod`     |

---

## Payload Store (GCS-backed Payloads)

With the payload store middleware, large Inngest step outputs and event payloads are automatically stored in GCS. The Inngest API returns `PayloadRef` objects instead of the actual data.

### Why This Exists

Inngest has payload size limits:
- Step output: 4MB
- Event payload: 3MB
- Function run state: 32MB total

The middleware transparently stores payloads in GCS and returns references. Both `pred-eng` and `dashboard` configure a **2MB threshold** — only payloads >= 2MB are stored in GCS; smaller payloads remain inline.

### Preserved Fields

Even when a payload is offloaded to GCS, these fields are always kept inline (not replaced by a PayloadRef):
- `correlationId`
- `requestKey`
- `chunk`
- `agentType`

This means you can still filter/inspect these fields directly in the Inngest API response without resolving from GCS.

### PayloadRef Structure

When you see this in event data or step output, it's a reference to GCS:

```json
{
  "__PAYLOAD_REF__": true,
  "gcsPath": "inngest-payloads/01HXY123ABC/step-name-a1b2c3d4e5f6.json",
  "hash": "abc123def456...",
  "originalSize": 524288
}
```

| Field | Description |
|-------|-------------|
| `__PAYLOAD_REF__` | Marker to identify stored payloads (always `true`) |
| `gcsPath` | Path within the bucket to the stored JSON |
| `hash` | SHA-256 hash for integrity verification |
| `originalSize` | Original payload size in bytes |

### GCS Bucket Configuration

| Environment | Bucket Name                                    | GCP Project      |
|-------------|------------------------------------------------|------------------|
| Development | `theoai-inngest-payloads-dev`                  | `theoai-dev`     |
| Staging     | `theoai-inngest-payloads-staging`              | `theoai-staging` |
| Production  | `theoai-inngest-payloads-prod`                 | `theoai-prod`    |
| Preview     | `theoai-inngest-payloads-preview-{previewId}`  | (preview project)|

The bucket name is provided to apps via the `GCS_INNGEST_PAYLOAD_BUCKET` env var (sourced from the `shared-gcs-inngest-payload-bucket` secret in Secret Manager, Pulumi-managed).

### GCS Path Format

```
inngest-payloads/{runId}/{identifier}-{hash[0:16]}.json
```

Examples:
- `inngest-payloads/01HXY123ABC/step-name-a1b2c3d4e5f6.json` - step output
- `inngest-payloads/01HXY123ABC/output-f0e1d2c3b4a59687.json` - function return

---

## Resolving PayloadRefs from GCS

### Environment Setup for Payload Resolution

```bash
# Set environment (same as Inngest auth setup)
ENV="dev"  # or "staging" or "prod"
PROJECT="theoai-${ENV}"

# Get the payload bucket name
PAYLOAD_BUCKET="theoai-inngest-payloads-${ENV}"
```

### Check if a Value is a PayloadRef

```bash
# Check if data contains a PayloadRef marker
echo "$DATA" | jq -e '.__PAYLOAD_REF__ == true' > /dev/null && echo "Is PayloadRef" || echo "Not PayloadRef"
```

### Resolve a Single PayloadRef

```bash
# Extract the GCS path from a PayloadRef
GCS_PATH=$(echo "$DATA" | jq -r '.gcsPath')

# Fetch the actual payload from GCS
gcloud storage cat "gs://${PAYLOAD_BUCKET}/${GCS_PATH}" | jq .
```

### List All Payloads for a Run

```bash
# See all stored payloads for a specific Inngest run ID
RUN_ID="01HXY123ABC"
gcloud storage ls "gs://${PAYLOAD_BUCKET}/inngest-payloads/${RUN_ID}/"
```

### Download Payload to Local File

```bash
# Download for offline inspection
gcloud storage cp "gs://${PAYLOAD_BUCKET}/${GCS_PATH}" /tmp/payload.json
cat /tmp/payload.json | jq .
```

### Verify Payload Integrity (Optional)

```bash
# Compare SHA-256 hash for data integrity verification
EXPECTED_HASH=$(echo "$DATA" | jq -r '.hash')
ACTUAL_HASH=$(gcloud storage cat "gs://${PAYLOAD_BUCKET}/${GCS_PATH}" | sha256sum | cut -d' ' -f1)
[ "$EXPECTED_HASH" = "$ACTUAL_HASH" ] && echo "Integrity OK" || echo "Hash mismatch!"
```

---

## Auto-Resolving Event and Run Data

### Get Event with Resolved Payload

```bash
# Fetch event and auto-resolve if it contains a PayloadRef
EVENT_ID="01HXYZ123ABC"
EVENT=$(curl -s "https://api.inngest.com/v1/events/${EVENT_ID}" \
  -H "Authorization: Bearer $INNGEST_KEY")

# Check if event data contains a PayloadRef and resolve it
if echo "$EVENT" | jq -e '.data.data.__PAYLOAD_REF__ == true' > /dev/null 2>&1; then
  GCS_PATH=$(echo "$EVENT" | jq -r '.data.data.gcsPath')
  RESOLVED=$(gcloud storage cat "gs://${PAYLOAD_BUCKET}/${GCS_PATH}")
  echo "$EVENT" | jq --argjson resolved "$RESOLVED" '.data.data = $resolved'
else
  echo "$EVENT" | jq '.data'
fi
```

### Get Run Output with Resolved Payload

```bash
# Fetch run and auto-resolve output if it contains a PayloadRef
RUN_ID="01HXYZ789DEF"
RUN=$(curl -s "https://api.inngest.com/v1/runs/${RUN_ID}" \
  -H "Authorization: Bearer $INNGEST_KEY")

# Check if run output contains a PayloadRef and resolve it
if echo "$RUN" | jq -e '.data.output.__PAYLOAD_REF__ == true' > /dev/null 2>&1; then
  GCS_PATH=$(echo "$RUN" | jq -r '.data.output.gcsPath')
  RESOLVED=$(gcloud storage cat "gs://${PAYLOAD_BUCKET}/${GCS_PATH}")
  echo "$RUN" | jq --argjson resolved "$RESOLVED" '.data.output = $resolved'
else
  echo "$RUN" | jq '.data'
fi
```

---

## Debugging Workflow with Stored Payloads

When debugging a function run that uses payload storage, follow these steps:

### Step 1: Set Up Environment

```bash
ENV="dev"
PROJECT="theoai-${ENV}"
INNGEST_KEY=$(gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=$PROJECT)
PAYLOAD_BUCKET="theoai-inngest-payloads-${ENV}"
```

### Step 2: Get Event from Inngest API

```bash
EVENT_ID="01HXYZ123ABC"
curl -s "https://api.inngest.com/v1/events/${EVENT_ID}" \
  -H "Authorization: Bearer $INNGEST_KEY" | jq '.data'
```

### Step 3: Detect PayloadRef

```bash
# Look for __PAYLOAD_REF__: true in the response
# If present, the actual data is stored in GCS
```

### Step 4: Extract GCS Path and Fetch

```bash
# Get the path from the PayloadRef
GCS_PATH="inngest-payloads/01HXY123ABC/step-a1b2c3d4.json"

# Fetch the actual payload
gcloud storage cat "gs://${PAYLOAD_BUCKET}/${GCS_PATH}" | jq .
```

### Step 5: Browse All Payloads for a Run

```bash
# List everything stored for this run
gcloud storage ls "gs://${PAYLOAD_BUCKET}/inngest-payloads/${RUN_ID}/"

# Fetch each one to inspect
gcloud storage cat "gs://${PAYLOAD_BUCKET}/inngest-payloads/${RUN_ID}/step-one-abc123.json" | jq .
gcloud storage cat "gs://${PAYLOAD_BUCKET}/inngest-payloads/${RUN_ID}/step-two-def456.json" | jq .
```

---

## Inngest Authentication

Inngest uses the **signing key** (NOT event key) for API authentication.

### Get the Signing Key

```bash
# For Development
INNGEST_KEY=$(gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=theoai-dev)

# For Staging
INNGEST_KEY=$(gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=theoai-staging)

# For Production
INNGEST_KEY=$(gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=theoai-prod)
```

### Verify the Key Was Retrieved

```bash
# Should print the key length (around 70-80 chars), NOT empty
echo "Key length: ${#INNGEST_KEY}"
```

If empty, check:
1. Are you authenticated? Run `gcloud auth list`
2. Do you have access? Run `gcloud projects get-iam-policy theoai-dev --format=json | jq '.bindings[] | select(.members[] | contains("YOUR_EMAIL"))'`

### Headers Required

```
Authorization: Bearer <SIGNING_KEY>
Content-Type: application/json
Accept: application/json
```

For branch environments, also add:
```
x-inngest-env: <branch-environment-name>
```

## Base URL

- **Production Inngest Cloud**: `https://api.inngest.com`
- **Local Dev Server**: `http://localhost:8288`

---

## Common Monitoring Tasks

### 1. Check Recent Events

```bash
INNGEST_KEY=$(gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=theoai-dev)

# Get last 50 events
curl -s "https://api.inngest.com/v1/events?limit=50" \
  -H "Authorization: Bearer $INNGEST_KEY" \
  -H "Accept: application/json" | jq '.data[] | {name, received_at: .receivedAt, id: .internal_id}'
```

### 2. Check for Failed Functions

```bash
# Get events and filter for failures
curl -s "https://api.inngest.com/v1/events?limit=100" \
  -H "Authorization: Bearer $INNGEST_KEY" | \
  jq '[.data[] | select(.name == "inngest/function.failed")] | 
      if length == 0 then "No failures found" 
      else map({function: .data.function_id, error: .data.error, at: .receivedAt}) end'
```

### 3. Event Summary Report

```bash
# Count events by type
curl -s "https://api.inngest.com/v1/events?limit=100" \
  -H "Authorization: Bearer $INNGEST_KEY" | \
  jq '.data | group_by(.name) | map({name: .[0].name, count: length}) | sort_by(-.count)'
```

### 4. Get Specific Event Details

```bash
# Replace EVENT_INTERNAL_ID with the actual ID (ULID format like 01HXYZ123ABC)
curl -s "https://api.inngest.com/v1/events/EVENT_INTERNAL_ID" \
  -H "Authorization: Bearer $INNGEST_KEY" | jq '.data'
```

### 5. Get Function Runs for an Event

```bash
# Get all runs triggered by a specific event
curl -s "https://api.inngest.com/v1/events/EVENT_INTERNAL_ID/runs" \
  -H "Authorization: Bearer $INNGEST_KEY" | \
  jq '.data[] | {run_id, status, function_id, started: .run_started_at, ended: .ended_at}'
```

### 6. Get Specific Run Status

```bash
# Get details for a specific function run
curl -s "https://api.inngest.com/v1/runs/RUN_ID" \
  -H "Authorization: Bearer $INNGEST_KEY" | jq '.data'
```

### 7. Cancel a Running Function

```bash
# Cancel a specific run immediately
curl -X DELETE "https://api.inngest.com/v1/runs/RUN_ID" \
  -H "Authorization: Bearer $INNGEST_KEY"
```

### 8. Bulk Cancel Runs

```bash
# Cancel all runs of a function within a time range
curl -X POST "https://api.inngest.com/v1/cancellations" \
  -H "Authorization: Bearer $INNGEST_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "app_id": "theo",
    "function_id": "theo/pred-eng-mass-tort-pipeline",
    "started_after": "2026-01-31T00:00:00Z",
    "started_before": "2026-01-31T23:59:59Z"
  }'
```

### 9. Bulk Cancel with CEL Filter

```bash
# Cancel runs matching a specific condition
curl -X POST "https://api.inngest.com/v1/cancellations" \
  -H "Authorization: Bearer $INNGEST_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "app_id": "theo",
    "function_id": "theo/pred-eng-paraquat-defense-pipeline",
    "started_before": "2026-01-31T23:59:59Z",
    "if": "event.data.runId == \"specific-run-id\""
  }'
```

### 10. Resume a Waiting Function (Signals)

```bash
# Send data to a function waiting via step.waitForSignal()
curl -X POST "https://api.inngest.com/v1/signals" \
  -H "Authorization: Bearer $INNGEST_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "signal": "approval-signal-abc123",
    "data": { "approved": true }
  }'
```

---

## Full API Reference

### Events Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/v1/events` | List events (supports `limit`, `cursor`, `name`, `received_after`, `received_before`) |
| GET | `/v1/events/{internalID}` | Get single event by internal ID |
| GET | `/v1/events/{internalID}/runs` | Get function runs triggered by event |

### Runs Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/v1/runs/{runID}` | Get function run details |
| DELETE | `/v1/runs/{runID}` | Cancel a running function |
| GET | `/v1/runs/{runID}/jobs` | Get queued jobs (rate limited, cached 5s) |

### Cancellations Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/v1/cancellations` | List all bulk cancellations |
| POST | `/v1/cancellations` | Create bulk cancellation |
| DELETE | `/v1/cancellations/{id}` | Delete a cancellation |

### Webhooks Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/v1/webhooks` | List webhooks |
| POST | `/v1/webhooks` | Create webhook |
| GET | `/v1/webhooks/{id}` | Get webhook |
| PUT | `/v1/webhooks/{id}` | Update webhook |
| DELETE | `/v1/webhooks/{id}` | Delete webhook |

### Signals Endpoint

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/v1/signals` | Resume a function waiting for signal |

---

## Query Parameters for /v1/events

| Parameter | Type | Description |
|-----------|------|-------------|
| `limit` | number | 1-100 events to return |
| `cursor` | string | Pagination cursor (use `internal_id` from previous response) |
| `name` | string | Filter by event name |
| `received_after` | string | RFC3339 timestamp (default: 1 hour ago) |
| `received_before` | string | RFC3339 timestamp |

---

## Response Schemas

### Event Object
```json
{
  "internal_id": "01HXYZ123ABC",
  "accountID": "uuid",
  "environmentID": "uuid", 
  "source": "key",
  "receivedAt": "2026-01-31T19:00:00Z",
  "id": "event-id-from-payload",
  "name": "event/name",
  "data": {},
  "ts": 1769886000000
}
```

> **Note**: The `data` field may contain a `PayloadRef` object instead of actual data if the payload was stored in GCS. Check for `data.__PAYLOAD_REF__ === true` and use the GCS resolution commands to fetch the actual payload.

### Function Run Object
```json
{
  "run_id": "01HXYZ789DEF",
  "run_started_at": "2026-01-31T19:00:00Z",
  "ended_at": "2026-01-31T19:05:00Z",
  "status": "Completed",
  "output": {},
  "function_id": "theo/pred-eng-mass-tort-pipeline",
  "function_version": 1,
  "environment_id": "uuid",
  "event_id": "event-id"
}
```

> **Note**: The `output` field may contain a `PayloadRef` object instead of actual data if the output was stored in GCS. Check for `output.__PAYLOAD_REF__ === true` and use the GCS resolution commands to fetch the actual payload.

**Status values**: `Running`, `Completed`, `Failed`, `Cancelled`

---

## Theo-Specific Function IDs

Common pred-eng functions (use with `function_id` in cancellations):

- `theo/pred-eng-mass-tort-pipeline`
- `theo/pred-eng-paraquat-defense-pipeline`
- `theo/pred-eng-gemini-batch-poller`
- `theo/pred-eng-pdf-splitter`
- `theo/pred-eng-document-categorizer`

---

## Troubleshooting

### GCloud Authentication Issues

**"You do not have permission to access this resource"**
```bash
# Re-authenticate
gcloud auth login

# Verify you're using the right account
gcloud auth list

# Check your access to the project
gcloud projects describe theoai-dev
```

**"INNGEST_KEY is empty"**
```bash
# Check if gcloud is authenticated
gcloud auth list

# Try fetching the secret directly to see the error
gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=theoai-dev

# If permission denied, you need Secret Manager access - contact the team
```

**"command not found: gcloud"**
- Install the Google Cloud SDK: https://cloud.google.com/sdk/docs/install
- Or on macOS: `brew install google-cloud-sdk`

### Inngest API 404 Errors
- `/v1/runs` without an ID returns 404 - use `/v1/events/{id}/runs` to find run IDs first
- `/v1/functions` and `/v1/apps` endpoints don't exist in the REST API

### Inngest API 401 Unauthorized
- Check signing key is correct and not expired
- Ensure using signing key, NOT event key
- For branch envs, include `x-inngest-env` header
- Key should start with `signkey-` prefix

### Finding Run IDs
1. Get recent events: `GET /v1/events?limit=10`
2. Get event's internal_id from response
3. Get runs for that event: `GET /v1/events/{internal_id}/runs`
4. Use run_id from response for further queries

### GCS Payload Access Issues

**"AccessDeniedException: 403 Caller does not have storage.objects.get access"**
```bash
# You need storage.objectViewer role on the bucket
# Check your current access:
gcloud storage buckets get-iam-policy "gs://${PAYLOAD_BUCKET}"

# Contact the team to get Storage Object Viewer access
```

**"NotFound: 404 No such object"**
- Verify the runId format (should be ULID like `01HXY123ABC`)
- Check if payloads have expired (30-day lifecycle policy on buckets)
- List available payloads to see what exists:
```bash
gcloud storage ls "gs://${PAYLOAD_BUCKET}/inngest-payloads/"
```

**"PayloadRef detected but cannot resolve"**
```bash
# First, verify the bucket is accessible
gcloud storage ls "gs://${PAYLOAD_BUCKET}/" --limit=1

# Then check if the specific path exists
GCS_PATH="inngest-payloads/01HXY123ABC/step-name-abc123.json"
gcloud storage ls "gs://${PAYLOAD_BUCKET}/${GCS_PATH}"

# If not found, list what's available for that run
gcloud storage ls "gs://${PAYLOAD_BUCKET}/inngest-payloads/01HXY123ABC/"
```

**"Expected a PayloadRef but data is inline"**
- Both apps use a **2MB threshold** — payloads smaller than 2MB are kept inline and never stored in GCS
- Only payloads >= 2MB will produce a `PayloadRef`

**How to Check if Payloads Exist for a Run**
```bash
RUN_ID="01HXY123ABC"
gcloud storage ls "gs://${PAYLOAD_BUCKET}/inngest-payloads/${RUN_ID}/"
# If empty: either no large payloads were stored, or they've been deleted (30-day lifecycle)
```

---

## Combining with GCloud Logs

For comprehensive monitoring, combine Inngest API with Cloud Run logs.

### Set Environment Variables First

```bash
# Choose your environment
ENV="dev"  # or "staging" or "prod"
PROJECT="theoai-${ENV}"
SERVICE="theo-pred-eng-${ENV}"

# Get the signing key
INNGEST_KEY=$(gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=$PROJECT)

# Get the payload bucket (for resolving PayloadRefs)
PAYLOAD_BUCKET="theoai-inngest-payloads-${ENV}"
```

### Get Inngest Failures + Cloud Run Errors

```bash
# Get Inngest failures
curl -s "https://api.inngest.com/v1/events?limit=50" -H "Authorization: Bearer $INNGEST_KEY" | \
  jq '[.data[] | select(.name | contains("failed"))]'

# Get Cloud Run errors for same time period
gcloud logging read "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"$SERVICE\" AND severity>=\"ERROR\"" \
  --project=$PROJECT --format='table(timestamp,textPayload)' --limit=50
```

### Quick Status Check Script

```bash
#!/bin/bash
# Usage: ./inngest-status.sh [dev|staging|prod]

ENV="${1:-dev}"
PROJECT="theoai-${ENV}"

echo "=== Inngest Status for $ENV ==="
INNGEST_KEY=$(gcloud secrets versions access latest --secret=shared-inngest-signing-key --project=$PROJECT 2>/dev/null)

if [ -z "$INNGEST_KEY" ]; then
  echo "ERROR: Could not fetch signing key. Run 'gcloud auth login' first."
  exit 1
fi

echo ""
echo "Recent events:"
curl -s "https://api.inngest.com/v1/events?limit=20" -H "Authorization: Bearer $INNGEST_KEY" | \
  jq '.data | group_by(.name) | map({name: .[0].name, count: length}) | sort_by(-.count)'

echo ""
echo "Failed functions:"
curl -s "https://api.inngest.com/v1/events?limit=100" -H "Authorization: Bearer $INNGEST_KEY" | \
  jq '[.data[] | select(.name == "inngest/function.failed")] | if length == 0 then "None" else . end'
```
