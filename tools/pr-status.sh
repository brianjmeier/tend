#!/usr/bin/env bash
# Read-only PR status check. Outputs a compact summary of CI, reviews, comments, and conflicts.
# Usage: pr-status.sh [PR_NUMBER]
# If no PR number given, detects from current branch.
set -euo pipefail

# --- Resolve PR ---
PR_NUMBER="${1:-}"

if [[ -z "$PR_NUMBER" ]]; then
  PR_JSON=$(gh pr view --json number,title,url,headRefName,baseRefName,state,isDraft,mergeable,mergeStateStatus 2>/dev/null) || {
    echo "No PR found for current branch."
    exit 1
  }
else
  PR_JSON=$(gh pr view "$PR_NUMBER" --json number,title,url,headRefName,baseRefName,state,isDraft,mergeable,mergeStateStatus 2>/dev/null) || {
    echo "PR #$PR_NUMBER not found."
    exit 1
  }
fi

PR_NUMBER=$(echo "$PR_JSON" | jq -r '.number')
PR_TITLE=$(echo "$PR_JSON" | jq -r '.title')
PR_URL=$(echo "$PR_JSON" | jq -r '.url')
PR_STATE=$(echo "$PR_JSON" | jq -r '.state')
PR_DRAFT=$(echo "$PR_JSON" | jq -r '.isDraft')
PR_MERGEABLE=$(echo "$PR_JSON" | jq -r '.mergeable')
PR_MERGE_STATUS=$(echo "$PR_JSON" | jq -r '.mergeStateStatus')

# Derive owner/repo from the PR URL
REPO=$(echo "$PR_URL" | sed -E 's|https://github.com/([^/]+/[^/]+)/pull/[0-9]+|\1|')

# --- Header ---
STATE_LABEL="$PR_STATE"
[[ "$PR_DRAFT" == "true" ]] && STATE_LABEL="draft"

echo "PR #${PR_NUMBER}: ${PR_TITLE}"
echo "URL: ${PR_URL}"
echo "State: ${STATE_LABEL}"
echo ""

NEEDS_ATTENTION=()

# --- CI Status ---
CHECKS_JSON=$(gh pr checks "$PR_NUMBER" --json name,state,conclusion 2>/dev/null || echo "[]")

if [[ "$CHECKS_JSON" == "[]" ]] || [[ $(echo "$CHECKS_JSON" | jq 'length') -eq 0 ]]; then
  CI_STATUS="no checks"
else
  TOTAL=$(echo "$CHECKS_JSON" | jq 'length')
  PASS=$(echo "$CHECKS_JSON" | jq '[.[] | select(.conclusion == "SUCCESS" or .conclusion == "NEUTRAL" or .conclusion == "SKIPPED")] | length')
  FAIL=$(echo "$CHECKS_JSON" | jq '[.[] | select(.conclusion == "FAILURE" or .conclusion == "CANCELLED" or .conclusion == "TIMED_OUT")] | length')
  RUNNING=$(echo "$CHECKS_JSON" | jq '[.[] | select(.state == "IN_PROGRESS" or .state == "QUEUED" or .state == "PENDING")] | length')

  if [[ "$FAIL" -gt 0 ]]; then
    FAILED_NAMES=$(echo "$CHECKS_JSON" | jq -r '.[] | select(.conclusion == "FAILURE" or .conclusion == "CANCELLED" or .conclusion == "TIMED_OUT") | .name' | head -3 | paste -sd ", " -)
    CI_STATUS="${FAIL} failing (${FAILED_NAMES})"
    NEEDS_ATTENTION+=("CI: ${FAIL} check(s) failing")
  elif [[ "$RUNNING" -gt 0 ]]; then
    CI_STATUS="${RUNNING}/${TOTAL} running"
  else
    CI_STATUS="all green"
  fi
fi

printf "CI:        %s\n" "$CI_STATUS"

# --- Reviews ---
REVIEWS_JSON=$(gh api "repos/${REPO}/pulls/${PR_NUMBER}/reviews" --jq '[.[] | {user: .user.login, state: .state}]' 2>/dev/null || echo "[]")

if [[ "$REVIEWS_JSON" == "[]" ]] || [[ $(echo "$REVIEWS_JSON" | jq 'length') -eq 0 ]]; then
  REVIEW_STATUS="no reviews yet"
else
  # Dedupe to latest review per user
  LATEST_REVIEWS=$(echo "$REVIEWS_JSON" | jq '[group_by(.user)[] | last]')
  APPROVED=$(echo "$LATEST_REVIEWS" | jq '[.[] | select(.state == "APPROVED")] | length')
  CHANGES=$(echo "$LATEST_REVIEWS" | jq '[.[] | select(.state == "CHANGES_REQUESTED")] | length')
  COMMENTED=$(echo "$LATEST_REVIEWS" | jq '[.[] | select(.state == "COMMENTED")] | length')

  parts=()
  [[ "$APPROVED" -gt 0 ]] && parts+=("${APPROVED} approved")
  [[ "$CHANGES" -gt 0 ]] && parts+=("${CHANGES} changes requested")
  [[ "$COMMENTED" -gt 0 ]] && parts+=("${COMMENTED} commented")
  REVIEW_STATUS=$(IFS=", "; echo "${parts[*]}")

  [[ "$CHANGES" -gt 0 ]] && NEEDS_ATTENTION+=("Reviews: ${CHANGES} requesting changes")
fi

printf "Reviews:   %s\n" "$REVIEW_STATUS"

# --- Review Comments (inline on code, using GraphQL for accurate resolved state) ---
REPO_OWNER="${REPO%%/*}"
REPO_NAME="${REPO##*/}"

THREADS_JSON=$(gh api graphql -f query='
  query($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        reviewThreads(first: 100) {
          totalCount
          nodes {
            isResolved
            isOutdated
            comments(first: 1) {
              nodes {
                author { login }
                path
                line
                body
                diffHunk
              }
            }
          }
        }
      }
    }
  }' -f owner="$REPO_OWNER" -f name="$REPO_NAME" -F number="$PR_NUMBER" 2>/dev/null || echo '{}')

THREAD_COUNT=$(echo "$THREADS_JSON" | jq '.data.repository.pullRequest.reviewThreads.totalCount // 0')
UNRESOLVED=$(echo "$THREADS_JSON" | jq '[.data.repository.pullRequest.reviewThreads.nodes[]? | select(.isResolved == false)] | length')

ISSUE_COMMENTS_JSON=$(gh api "repos/${REPO}/issues/${PR_NUMBER}/comments" 2>/dev/null || echo "[]")
ISSUE_COMMENT_COUNT=$(echo "$ISSUE_COMMENTS_JSON" | jq 'length')

TOTAL_COMMENTS=$((THREAD_COUNT + ISSUE_COMMENT_COUNT))

if [[ "$THREAD_COUNT" -gt 0 ]]; then
  COMMENT_STATUS="${TOTAL_COMMENTS} comments, ${UNRESOLVED} unresolved inline"
  [[ "$UNRESOLVED" -gt 0 ]] && NEEDS_ATTENTION+=("Comments: ${UNRESOLVED} unresolved thread(s)")
else
  UNRESOLVED=0
  if [[ "$ISSUE_COMMENT_COUNT" -gt 0 ]]; then
    COMMENT_STATUS="${ISSUE_COMMENT_COUNT} general comments"
  else
    COMMENT_STATUS="no comments"
  fi
fi

printf "Comments:  %s\n" "$COMMENT_STATUS"

# --- Comment Details (when there are unresolved threads) ---
if [[ "$UNRESOLVED" -gt 0 ]]; then
  echo ""
  echo "=== Unresolved Review Comments ==="
  echo ""
  echo "$THREADS_JSON" | jq -r '
    .data.repository.pullRequest.reviewThreads.nodes[]? |
    select(.isResolved == false) |
    .comments.nodes[0] |
    "--- \(.author.login) on \(.path):\(.line // "?") ---",
    (if .diffHunk then "```diff", .diffHunk, "```" else empty end),
    "",
    .body,
    ""
  '
fi

# --- General PR Comments (not on specific lines) ---
if [[ "$ISSUE_COMMENT_COUNT" -gt 0 ]]; then
  echo ""
  echo "=== General PR Comments ==="
  echo ""
  echo "$ISSUE_COMMENTS_JSON" | jq -r '
    .[] |
    "--- \(.user.login) (\(.created_at | split("T")[0])) ---",
    .body,
    ""
  '
fi

# --- Merge Conflicts ---
case "$PR_MERGEABLE" in
  MERGEABLE)   CONFLICT_STATUS="clean" ;;
  CONFLICTING) CONFLICT_STATUS="has conflicts"; NEEDS_ATTENTION+=("Merge conflicts detected") ;;
  *)           CONFLICT_STATUS="computing" ;;
esac

printf "Conflicts: %s\n" "$CONFLICT_STATUS"

# --- Verdict ---
echo ""
if [[ ${#NEEDS_ATTENTION[@]} -eq 0 ]]; then
  if [[ "$STATE_LABEL" == "draft" ]]; then
    echo "Ready for review."
  else
    echo "Ready to merge."
  fi
else
  echo "Needs attention:"
  for item in "${NEEDS_ATTENTION[@]}"; do
    echo "  - $item"
  done
fi
