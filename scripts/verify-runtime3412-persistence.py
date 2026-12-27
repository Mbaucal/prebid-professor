#!/usr/bin/env python3
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/runtime3412'))
from persistence_qualification import qualify

parser = argparse.ArgumentParser()
parser.add_argument('--receipt', required=True)
parser.add_argument('--head', required=True)
parser.add_argument('--runtime-sha256', required=True)
args = parser.parse_args()
print(json.dumps(qualify(args.receipt, root=ROOT, expected_head=args.head, expected_runtime=args.runtime_sha256)))
