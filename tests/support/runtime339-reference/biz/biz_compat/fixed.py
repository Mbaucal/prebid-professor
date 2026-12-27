"""Offline Chromium scenario tests for Bizportal fixed branding containers.
Usage: python3 -B fixed.py compat fixed.json
For a baseline add --native, or add --targeting-only for a build without the fixed-parent patch.
The unpatched baseline is expected to miss both auto-width Branding containers.
"""
from pathlib import Path
from hashlib import sha256
import argparse, json, os, sys

HERE=Path(__file__).resolve().parent
if not (HERE/'verify_biz.py').is_file():
    sys.path.insert(0,str(HERE.parent/'biz_qa'))
import verify_biz as v

# Expected status is "patched" for cases needing provisional auto-width measurement,
# "both" where native and patched are equivalent, and "never" for deliberately hidden slots.
CASES=[
    ('empty-auto','patched'), ('auto-1600','patched','', '',1600), ('auto-1899','patched','', '',1899),
    ('auto-1900','patched','', '',1900), ('positive-height','patched','height:1080px'),
    ('duplicate','patched'), ('no-fill','patched'), ('large-120','patched','','',1600),
    ('large-160','patched','','',1899), ('large-300','patched','','',1920),
    ('defined-parent','both','width:300px;height:600px'),
    ('inactive','never','','',1599), ('parent-zero-both','never','width:0;height:0'),
    ('width-zero','never','width:0'), ('height-zero','never','height:0'),
    ('max-width-zero','never','max-width:0'), ('max-height-zero','never','max-height:0'),
    ('inline-size-zero','never','inline-size:0'), ('block-size-zero','never','block-size:0'),
    ('child-zero','never','','width:0'), ('hidden','never'), ('opacity','never','opacity:0'),
    ('invisible','never','visibility:hidden'), ('display','never','display:none'),
    ('unrelated-id','never'), ('not-fixed','never','position:absolute'), ('nested','never'),
]

def fixture(slots, case, parent_style, child_style):
    css='''
        body{margin:0}
        .big-banner{position:fixed;top:0;overflow:hidden;text-align:right}
        .big-banner.banner-left{right:calc(50% + 637.5px);margin-right:10px}
        .big-banner.banner-right{left:calc(50% + 637.5px);margin-left:10px}
        iframe{border:none;display:block}
    '''
    def box(dom, copy='active'):
        side='right' if dom=='Branding_Right' else 'left'
        hidden='hidden' if case=='hidden' else ''
        inline='display:none' if copy=='hidden' else parent_style
        child=f'<div class="wrapperAd" id="{dom}" style="{child_style}"></div>'
        if case=='nested':child=f'<section>{child}</section>'
        return f'<aside class="big-banner banner-{side}" data-dom="{dom}" data-copy="{copy}" {hidden} style="{inline}">{child}</aside>'
    dup=box('Branding_Left','hidden') if case=='duplicate' else ''
    measure="""<script>window.__parentBefore = [...document.querySelectorAll('[data-copy=active]')].map(n=>[n.clientWidth,n.clientHeight]);</script>"""
    return '<!doctype html><html><head><style>'+css+'</style></head><body>'+dup+''.join(box(d) for d in slots)+'<main style="height:2200px"></main>'+measure+'</body></html>'

def run(browser, source, name, args, case, status, parent='', child='', width=1920):
    slots=('P1',) if case=='unrelated-id' else v.BRANDS
    branding=not (args.native or args.targeting_only)
    expect=status=='both' or (status=='patched' and branding)
    row=dict(file=name,case=case,width=width,expected=sorted(slots) if expect else [],networkAttempts=0,passed=False)
    ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':width,'height':1200})
    original_stub=v.STUB
    try:
        v.html=lambda ids:fixture(ids,case,parent,child)
        mode='brand-large' if case.startswith('large-') else 'banner'
        if case=='no-fill':
            mode='empty'
            expr="slot.path.endsWith('/Sticky')&&window.__mode==='empty'"
            v.require(expr in v.STUB,'GPT fixture changed, update synthetic no-fill test')
            v.STUB=v.STUB.replace(expr,"slot.path.includes('/Branding_')&&window.__mode==='empty'")
        page=v.initial(ctx,source,mode,slots,row)
        row['parentBefore']=page.evaluate('window.__parentBefore')
        if status=='patched' and case!='positive-height':
            v.require(row['parentBefore']==[[0,0],[0,0]],'Expected an empty automatic 0x0 parent')
        row['initialCalls']=sorted(r['logical'] for r in v.rows(page))
        row['reasons']=page.evaluate('()=>__AD_CONTAINER_READINESS.inspect().candidates.map(c=>c.reason)')
        page.evaluate("""()=>{for(const slot of __fixture.slots)__emitGpt('slotVisibilityChanged',{slot,inViewPercentage:100});for(let i=0;i<3;i++)dispatchEvent(new Event('resize'))}""")
        v.advance(page,98000 if row['initialCalls'] else 1200)
        rows=v.rows(page)
        row['calls']=sorted(r['logical'] for r in rows)
        row['widthsAtRequest']=[r['beforeWidth'] for r in rows]
        row['sizes']=[r['size'] for r in rows]
        v.clean(page,row)
        v.require(row['calls']==row['initialCalls']==row['expected'],'Unexpected or repeated calls')
        for r in rows:
            v.check_initial(r,width,case=='duplicate')
            v.require(r['page'].get('articleTags')==(['A,B'] if args.native else ['A','B']),'articleTags mismatch')
            v.require(all(k not in r['page'] for k in ('tags','ads_lazy','ads_debug','ads_viewability')),'Unexpected targeting')
            size=[int(case.split('-')[1]),600] if mode=='brand-large' else None if mode=='empty' else [2,1]
            v.require(r['size']==size,'Unexpected creative')
        row['passed']=True
    except Exception as exc:
        row['error']=str(exc)[:400]
    finally:
        v.STUB=original_stub
        ctx.close()
    return row

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('build',type=Path)
    ap.add_argument('out',type=Path)
    mode=ap.add_mutually_exclusive_group()
    mode.add_argument('--native',action='store_true')
    mode.add_argument('--targeting-only',action='store_true')
    args=ap.parse_args()
    report={'scope':'Offline synthetic GPT/CMP and creative tests. No real GAM traffic.',
            'build':'native' if args.native else 'targeting-only' if args.targeting_only else 'compatible',
            'hashes':{},'results':[]}
    binary=Path(v.__file__).resolve().parent/'chromium'
    with v.sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH') or (str(binary) if binary.exists() else None),
                                   args=['--disable-dev-shm-usage','--disable-gpu'])
        report['chromium']=browser.version
        for name in ('ads.js','ads.min.js'):
            raw=(args.build/name).read_bytes()
            report['hashes'][name]=sha256(raw).hexdigest()
            for scenario in CASES:
                row=run(browser,raw.decode(),name,args,*scenario)
                report['results'].append(row)
                print(name,scenario[0],row['passed'],row.get('calls'),row.get('error',''),flush=True)
        browser.close()
    report['passed']=sum(r['passed'] for r in report['results'])
    report['total']=len(report['results'])
    args.out.write_text(json.dumps(report,indent=2)+'\n')
    print(str(report['passed'])+'/'+str(report['total']))
    return int(report['passed']!=report['total'])

if __name__=='__main__':
    raise SystemExit(main())
