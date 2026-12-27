#!/usr/bin/env python3
"""Native original-ZIP MBA-512 boundary matrix; no external demand."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tests/runtime3412'))
from late_bid_native import main

if __name__ == '__main__':
    main()
