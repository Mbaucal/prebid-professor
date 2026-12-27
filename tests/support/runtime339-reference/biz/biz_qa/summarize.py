"""Summarize complete, mutually consistent runs only."""
import json,sys
from pathlib import Path
import verify_biz as h
folder=Path(sys.argv[1])
targets={'flex':2*len(h.WIDTHS),'block':2*len(h.WIDTHS),'additional':32,'targeting':2*len(h.TAG_CASES),
         'cmp_repeat':10,'cmp_late':6,'resize':4,'width':32,'long_refresh':2}
summary={'cases':0,'passed':0,'networkAttempts':0,'inventoryExpected':0,'inventoryReceived':0,'groups':{}}
for g,n in targets.items():
    r=json.loads((folder/(g+'.json')).read_text())
    if g=='cmp_repeat':
        cases=[c for s in r['scripts']for c in s['checks']]
        hashes={Path(s['file']).name:s['sha256'] for s in r['scripts']}
    elif g=='width':
        cases=r['results']
        hashes=r['hashes']
    elif isinstance(r,list):
        cases=r
        hashes={c['file']:c['sha256'] for c in cases}
        assert all(c['sha256']==hashes[c['file']]for c in cases)
    else:
        cases=r['cases']
        hashes=r['files']
        assert r['sourceSha256']==h.SOURCE_SHA256
        assert summary.setdefault('tagMode',r['tagMode'])==r['tagMode']
        summary['inventoryExpected']+=r['expected']
        summary['inventoryReceived']+=r['received']
        if g=='targeting':
            summary['samePublisherKeysAsOriginal']=r['samePublisherKeysAsOriginal']
            summary['totalTagCases']=r['totalTagCases']
        if g in ('flex','block'):
            assert set((c['width'],c['file']) for c in cases)=={(w,name) for w in h.WIDTHS for name in hashes}
    assert len(cases)==n,(g,'incomplete case set',len(cases),n)
    assert set(hashes)=={'ads.js','ads.min.js'} and summary.setdefault('files',hashes)==hashes,(g,'inconsistent build hashes')
    summary['cases']+=len(cases)
    summary['networkAttempts']+=sum(c['networkAttempts'] for c in cases)
    passed=sum(c.get('passed',c.get('pass')) for c in cases)
    summary['passed']+=passed
    summary['groups'][g]=dict(cases=len(cases),passed=passed)
    for c in cases:
        if not c.get('passed',c.get('pass')):print(g,c.get('file'),c.get('case',c.get('scenario')),c.get('width'),c.get('error'))
assert summary['inventoryExpected']==4*sum(bool(h.active(d,w))for d in h.SLOTS for w in h.WIDTHS)
print(json.dumps(summary,indent=2))
(folder/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
sys.exit(int(summary['cases']!=summary['passed']or summary['networkAttempts']!=0 or summary['inventoryExpected']!=summary['inventoryReceived']))
