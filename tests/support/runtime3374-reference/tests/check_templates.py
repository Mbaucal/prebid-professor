"""Offline reduced Nportal templates using the observed IDs and flex ancestors.
The captures are replicated structurally. No publisher scripts or live ad calls.
"""
import argparse
import json
import hashlib
import os
from pathlib import Path
from collections import Counter
from verify_nportal_flex import v

TEMPLATES={
    'homepage':['Adhesion']+['P'+str(i)for i in range(1,8)],
    'article-142267':['Adhesion','In_Text_1','In_Text_2','P1','P2','P3'],
    'article-142265':['Adhesion','In_Text_1','In_Text_2','In_Text_3','P1','P2','P3'],
}

def layout(slots):
    base=['''<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{margin:0}.bnr{display:flex;justify-content:center;align-items:center;margin:0 20px}
    .bnr-wrapper{display:flex;min-width:300px;align-items:center;justify-content:center}
    .single-news-content{max-width:1260px;margin:0 auto}
    </style></head><body data-copy="active">''']
    for dom in slots:
        if dom in v.BTF:
            base.append('<div style="height:1550px"></div>')
        if dom=='Adhesion':
            base.append('<div id="Adhesion" class="wrapperAd"></div>')
            continue
        cls='wrapperAd lazyAd' if dom in v.BTF else 'wrapperAd'
        text=dom.startswith('In_Text_')
        if text: base.append('<div class="single-news-content">')
        group='bnr intext' if text else 'bnr'
        base.append(f'<div class="{group}"><div class="bnr-wrapper"><div id="{dom}" class="{cls}"></div></div></div>')
        if text: base.append('</div>')
    return ''.join(base)+'<div style="height:1800px"></div></body></html>'

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('source',type=Path)
    ap.add_argument('--json',type=Path,required=True)
    args=ap.parse_args()
    v.html=layout
    report={'scope':'Reduced DOM. No live GAM. Desktop CSS measurements reproduced, other widths simulated.','results':[]}
    with v.sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH')or None,
                                   args=['--disable-dev-shm-usage','--disable-gpu'])
        report['chromium']=browser.version
        for fn in ['ads.js','ads.min.js']:
            raw=(args.source/fn).read_bytes()
            for template,slots in TEMPLATES.items():
                for width in [390,768,1363]:
                    ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':width,'height':950})
                    row=dict(file=fn,sha256=hashlib.sha256(raw).hexdigest(),template=template,width=width,networkAttempts=0)
                    try:
                        page=v.initial(ctx,raw.decode(),'pixel',slots,row)
                        row['initial']=[r['nativeId']for r in v.rows(page)]
                        row['lazyBeforeScroll']=page.evaluate("""()=>Array.from(document.querySelectorAll('.lazyAd'))
                            .map(e=>[e.id,e.getBoundingClientRect().width,e.getBoundingClientRect().height])""")
                        for i in range(35):
                            if page.evaluate('scrollY+innerHeight>=document.documentElement.scrollHeight-1'): break
                            page.evaluate('scrollBy(0,640)')
                            v.advance(page,180)
                        wire=v.rows(page)
                        row['expected']=slots
                        row['calls']=[r['nativeId']for r in wire]
                        row['missing']=sorted(set(slots)-set(row['calls']))
                        row['special']=[r['size']for r in wire if r['nativeId']==v.SPECIAL]
                        for r in wire:v.check_initial(r)
                        v.clean(page,row)
                        row['passed']=Counter(row['calls'])==Counter(slots) and (v.SPECIAL not in slots or row['special']==[[1,1]])
                    finally:ctx.close()
                    report['results'].append(row)
                    print(fn,template,width,row['calls'],row['passed'],flush=True)
        browser.close()
    report['passed']=sum(int(r['passed']) for r in report['results'])
    report['expected']=sum(len(r['expected']) for r in report['results'])
    report['received']=sum(len(r['calls']) for r in report['results'])
    args.json.write_text(json.dumps(report,indent=2)+'\n')
    return int(report['passed']!=len(report['results']))

if __name__=='__main__':
    raise SystemExit(main())
