#!/bin/bash
# 本家 OMrice8383/reviewdeck の main に、この repo の main（origin/main）へまだ取り込んでいないコミットがあるか。
#   終了コード 0: ある / 1: 無い / 2: 確かめられなかった。出力は 1 行。
# remote の設定に頼らず URL から取るので、どの checkout でも動く。
set -u
UPSTREAM_URL="${UPSTREAM_URL:-https://github.com/OMrice8383/reviewdeck.git}"
cd "$(dirname "$0")/.." 2>/dev/null || { echo "error: repo not found"; exit 2; }
if ! git fetch -q "$UPSTREAM_URL" +refs/heads/main:refs/remotes/upstream/main 2>/dev/null; then
  echo "error: could not fetch upstream"; exit 2
fi
if ! git fetch -q origin main 2>/dev/null; then
  echo "error: could not fetch origin"; exit 2
fi
n="$(git rev-list --count origin/main..refs/remotes/upstream/main 2>/dev/null)" || { echo "error: rev-list failed"; exit 2; }
if [ "$n" -gt 0 ]; then
  echo "upstream has $n new commit(s): $(git log -1 --format='%h %s' refs/remotes/upstream/main)"
  exit 0
fi
echo "up to date with upstream ($(git rev-parse --short refs/remotes/upstream/main))"
exit 1
