#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"/..
build="${1:-compat}"
: "${CHROMIUM_PATH:?Set CHROMIUM_PATH to the Chromium executable}"
opts=()
case "$build" in
  compat) opts+=(--compat) ;;
  release) ;;
  *) exit 2 ;;
esac
out="run-$build-$(date +%Y%m%d-%H%M%S)"
mkdir "$out"
for group in block flex additional targeting
do
 python3 -B tests/verify_alo.py "$build" --group "$group" --json "$out/$group.json" "${opts[@]}"
done
python3 -B tests/test_width.py "$build" --dom P1 --gam-path /21952471017/Alo.rs/P1 --json "$out/width.json"
for name in resize templates cmp_late cmp_repeat fixed
do
 python3 -B "tests/$name.py" "$build" "$out/$name.json"
done
if [[ "$build" == compat ]]; then
 node tests/targeting-edge.cjs "$build" > "$out/edge.json"
fi
