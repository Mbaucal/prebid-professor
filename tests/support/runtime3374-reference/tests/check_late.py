"""Simulate a late flex slot, a hidden duplicate and an extra resize without switching the active host."""
import argparse
import json
import os
from pathlib import Path
from verify_nportal_flex import v

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('source',type=Path)
    ap.add_argument('--json',type=Path,required=True)
    args=ap.parse_args()
    rows=[]
    with v.sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH')or None,args=['--disable-dev-shm-usage','--disable-gpu'])
        for name in ('ads.js','ads.min.js'):
            src=(args.source/name).read_text()
            for width in (390,768,1363):
                result={'file':name,'width':width,'networkAttempts':0}
                ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':width,'height':950})
                try:
                    page=v.initial(ctx,src,'pixel',("P1",),result)
                    page.evaluate("""()=>document.body.insertAdjacentHTML('afterbegin',
                     '<div class="bnr intext" style="display:none" data-copy="hidden"><div class="bnr-wrapper"><div id="In_Text_2" class="wrapperAd lazyAd"></div></div></div>')""")
                    v.advance(page,800)
                    result['whileHidden']=len([r for r in v.rows(page) if r['path']==v.ROOT+v.SPECIAL])
                    page.evaluate("""()=>document.body.insertAdjacentHTML('afterbegin',
                     '<div class="bnr intext" data-copy="active"><div class="bnr-wrapper"><div id="In_Text_2" class="wrapperAd lazyAd"></div></div></div>')""")
                    v.advance(page,1500)
                    page.evaluate("dispatchEvent(new Event('resize'))")
                    v.advance(page,62000)
                    special=[r for r in v.rows(page) if r['path']==v.ROOT+v.SPECIAL]
                    result['afterVisible']=len(special)
                    result['copies']=[r['copy'] for r in special]
                    result['sizes']=[r['size']for r in special]
                    v.clean(page,result)
                    result['passed']=result['whileHidden']==0 and result['copies']==['active'] and result['sizes']==[[1,1]]
                finally:
                    ctx.close()
                rows.append(result)
                print(result,flush=True)
        browser.close()
    args.json.write_text(json.dumps(rows,indent=2)+'\n')
    return int(not all(r['passed']for r in rows))

if __name__=='__main__':raise SystemExit(main())
