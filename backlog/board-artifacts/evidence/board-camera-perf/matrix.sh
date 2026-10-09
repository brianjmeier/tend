#!/bin/bash
cd "$(dirname "$0")/../../../.."
for variant in plain filter stream; do
  for level in 100 34 25 14 10 0; do
    case $variant in
      plain) env HEADED=1 LEVELS=$level FIXTURE_ROOT=$PWD node backlog/board-artifacts/evidence/board-camera-perf/wk-frames.mjs 5231 cam ;;
      filter) env HEADED=1 LEVELS=$level INJECT=filter FIXTURE_ROOT=$PWD node backlog/board-artifacts/evidence/board-camera-perf/wk-frames.mjs 5231 cam+filter ;;
      stream) env HEADED=1 LEVELS=$level STREAM=1 FIXTURE_ROOT=$PWD node backlog/board-artifacts/evidence/board-camera-perf/wk-frames.mjs 5231 cam+stream ;;
    esac
  done
done
