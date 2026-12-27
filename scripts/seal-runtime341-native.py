#!/usr/bin/env python3
"""Freeze committed QA code before native original-artifact acceptance starts."""
import argparse
import json
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'tests/runtime341'))
from native_qualification import seal_harness


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    seal=seal_harness(ROOT,args.out)
    print(json.dumps({'kind':seal['kind'],'sourceHead':seal['sourceHead'],'files':len(seal['files'])}))


if __name__=='__main__':main()
