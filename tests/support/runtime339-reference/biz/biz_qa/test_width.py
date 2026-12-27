"""Offline ATF display regression checks. Uses the synthetic GPT and CMP from verify_biz.py.
Select one active ordinary ATF unit on the tested build with a 300x250 size in its desktop map.
Default settings test the Bizportal.rs release. The network is blocked for every case.
"""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path

import verify_biz as harness

def scenarios(dom):
    def box(copy="active", carrier="news-cell", style="", slot="", attrs="", kind="flex"):
        return (f'<section data-copy="{copy}" class="{carrier}" {attrs} '
                f'style="display:{kind};justify-content:center;align-items:center;{style}">'
                f'<div id="{html.escape(dom, quote=True)}" class="wrapperAd" style="{slot}"></div></section>')
    explicit='width:0px;overflow:hidden'
    hidden=box("hidden", style="display:none")
    zero_parent=box(style="width:0;overflow:hidden")
    # expected before, optional action, expected after a second scan
    return [
        ('ordinary-block', box(kind="block"), ['active'], '', ['active']),
        ('original-flex', box(carrier='bnr-wrapper'), ['active'], '', ['active']),
        ('different-class-flex', box(), ['active'], '', ['active']),
        ('no-class-flex', box(carrier=''), ['active'], '', ['active']),
        ('hidden-then-flex', hidden+box(), ['active'], '', ['active']),
        ('prefer-natural-copy', box('empty')+box('natural',kind="block"), ['natural'], '', ['natural']),
        ('hidden-ancestor', box(style="visibility:hidden"), [], '', []),
        ('opacity-zero', box(style="opacity:0"), [], '', []),
        ('hidden-attribute', box(attrs='hidden'), [], '', []),
        ('blocked-width', box(carrier="bnr-wrapper",slot=explicit), [], '', []),
        ('blocked-max-width', box(carrier='bnr-wrapper',slot='max-width:0;overflow:hidden'), [], '', []),
        ('media-query-zero', '<style>@media (min-width:1100px){.bnr-wrapper > div {width:0;overflow:hidden}}</style>'+box(carrier='bnr-wrapper'), [], '', []),
        ('collapsed-parent', box(carrier="bnr-wrapper",style="width:0;overflow:hidden"), [], '', []),
        ('reveal-parent', zero_parent, [], 'document.querySelector("section").style.width="700px"', ['active']),
        ('parent-resize-only','<style id="probe-rule">.news-cell{width:0;overflow:hidden}</style>'+box(), [], 'document.getElementById(\"probe-rule\").sheet.cssRules[0].style.width="700px"', ['active']),
        ('late-element', '', [], 'document.body.insertAdjacentHTML("afterbegin",'+json.dumps(box())+')', ['active']),
    ]

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('release',type=Path)
    ap.add_argument('--dom', default='P1')
    ap.add_argument('--gam-path', default='/21952471017/Bizportal.rs/P1')
    ap.add_argument('--json', type=Path,required=True)
    args=ap.parse_args()
    out={'scope':'Local model only. Synthetic GPT/CMP. Positive cases use one ATF banner, visible-only mode.',
         'dom':args.dom,'gamPath':args.gam_path,'results':[],'hashes':{}}
    with harness.sync_playwright() as pw:
        b=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH') or None,
                             args=['--disable-dev-shm-usage','--disable-gpu'])
        out['chromium']=b.version
        for name in ('ads.js','ads.min.js'):
            raw=(args.release/name).read_bytes()
            out['hashes'][name]=hashlib.sha256(raw).hexdigest()
            for case,markup,before,action,after in scenarios(args.dom):
                row={'file':name,'test':case,'expected':[before,after],'networkAttempts':0,'passed':False}
                ctx=b.new_context(offline=True,service_workers='block',viewport={'width':1366,'height':950})
                try:
                    harness.html=lambda _: ('<!doctype html><html><head><style>body{margin:0}</style></head>'
                                            '<body>'+markup+'<div style="height:1500px"></div></body></html>')
                    page=harness.initial(ctx,raw.decode('utf-8'),'banner',(args.dom,),row)
                    def copies():
                        return [r['copy'] for r in harness.rows(page) if r['path']==args.gam_path]
                    row['before']=copies()
                    if action:page.evaluate('()=>{'+action+'}')
                    harness.advance(page,900)
                    row['beforeResize']=copies()
                    page.evaluate("()=>{for(let i=0;i<3;i++) dispatchEvent(new Event('resize'))}")
                    harness.advance(page,650)
                    row['after']=copies()
                    row['paths']=[r['path'] for r in harness.rows(page)]
                    harness.clean(page,row)
                    row['passed']=(row['before']==before and row['beforeResize']==after and row['after']==after and
                                   not any(p!=args.gam_path for p in row['paths']))
                except Exception as exc:
                    row['error']=str(exc)[:350]
                finally:ctx.close()
                out['results'].append(row)
                print(name, case, 'PASS' if row['passed'] else 'FAIL', row.get('before'),row.get('after'),row.get('error',''),flush=True)
        b.close()
    out['passed']=sum(r['passed'] for r in out['results'])
    out['total']=len(out['results'])
    args.json.write_text(json.dumps(out,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    print(f"{out['passed']}/{out['total']}")
    return int(out['passed']!=out['total'])

if __name__=='__main__':
    raise SystemExit(main())
