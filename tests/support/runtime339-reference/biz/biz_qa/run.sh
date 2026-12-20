#!/bin/bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
build="${1:-$here/../biz/release}"
out="${2:-$here/results}"
export CHROMIUM_PATH="${CHROMIUM_PATH:-$here/chromium}"
mkdir -p "$out"
if ! [[ -s "$build/ads.js" && -s "$build/ads.min.js" ]];then echo "Missing ads.js or ads.min.js in $build";exit 2;fi
for group in flex block additional; do
  (python3 -B "$here/verify_biz.py" "$build" --group "$group" --json "$out/$group.json" >"$out/$group.log" 2>&1 || echo "$group failed") &
done
(python3 -B "$here/verify_biz.py" "$build" --group targeting --json "$out/targeting.json" >"$out/targeting.log" 2>&1 || echo "targeting failed"
 python3 -B "$here/test_width.py" "$build" --json "$out/width.json" >"$out/width.log" 2>&1 || echo "width failed") &
for group in cmp_repeat cmp_late resize long_refresh;do
  (python3 -B "$here/$group.py" "$build" "$out/$group.json" >"$out/$group.log" 2>&1 || echo "$group failed")
done
wait
python3 -B "$here/summarize.py" "$out"
