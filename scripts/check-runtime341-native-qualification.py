#!/usr/bin/env python3
"""Check actual registered HTML341 native receipts without running a compiler."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT/'tests/runtime341'))
from artifact_attestation import parsed, read_file
from native_qualification import qualify_runtime341, qualify_runtime341_release, qualify_runtime341_refresh_core


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--private-reference-zip', type=Path)
    parser.add_argument('--release', action='store_true')
    parser.add_argument('--cohort', choices=['refresh-core'])
    parser.add_argument('--runtime-sha256')
    parser.add_argument('--source-head')
    args = parser.parse_args()
    if args.release:
        if not args.runtime_sha256:parser.error('--runtime-sha256 is required for whole-version qualification')
        proof=qualify_runtime341_release(args.report,args.runtime_sha256,args.source_head)
        if args.out:
            args.out.parent.mkdir(parents=True,exist_ok=True)
            with args.out.open('x')as output:output.write(json.dumps(proof,indent=2)+'\n')
        print(json.dumps({'status':proof['status'],'scope':proof['scope'],'fullAcceptance':proof['fullAcceptance'],'nativeCases':proof['coverage']['total']}))
        return
    if args.fixtures is None:
        parser.error('--fixtures is required for generated-row native qualification')
    metadata = parsed(read_file(args.fixtures), 'Native fixture metadata')
    keys = ([row['key'] for row in metadata.get('artifacts', [])] if not args.cohort else
            metadata.get('cohorts',{}).get('refresh',{}).get('artifactKeys',[]))
    qualifier=qualify_runtime341_refresh_core if args.cohort else qualify_runtime341
    proof = qualifier(args.fixtures, args.report, keys, private_reference_zip=args.private_reference_zip)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        with args.out.open('x') as output:
            output.write(json.dumps(proof, indent=2)+'\n')
    print(json.dumps({'status':proof['status'],'scope':proof['scope'],'fullAcceptance':proof['fullAcceptance'],
                      'artifacts':len(proof['artifacts']),'nativeCases':proof['coverage']['total']}))


if __name__ == '__main__':
    main()
