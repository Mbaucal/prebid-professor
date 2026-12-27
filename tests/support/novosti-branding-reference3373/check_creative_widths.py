"""Offline extension of Tessera's Novosti test harness. The generated JS is read verbatim.
An optional diagnostic CSS rule is added only AFTER baseline measurement.
No network and no live GPT or CMP. Results describe horizontal geometry only.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import runpy

TEMPLATES = ['homepage', 'category', 'short-article', 'long-article']
SIZES = [(1600,[120,600]), (1600,[160,600]), (1600,[480,1080]),
         (1899,[120,600]), (1899,[160,600]), (1900,[300,600]),
         (1920,[300,600]), (1920,[480,1080]), (1024,None), (320,None)]
# Diagnostic hypothesis only, for the supplied publisher-layout.js (486 px offset).
CSS = """@media(min-width:1600px){
  .big-banner.banner-left:has(> #Branding_Left.wrapperAd iframe){
    transform:translateX(calc(486px - 100%));
  }
}"""
MEASURE = """() => [...document.querySelectorAll('iframe[data-synthetic-creative]')].map(f=>{
  const row=__fixture.wire.find(x=>x.nativeId===f.parentElement.parentElement.id);
  if(!row) throw Error("Cannot map creative to the GPT event");
  const r=f.getBoundingClientRect();
  let left=Math.max(0,r.left),right=Math.min(innerWidth,r.right);
  for(let a=f.parentElement;a&&a!==document.body;a=a.parentElement){
    const s=getComputedStyle(a),b=a.getBoundingClientRect();
    if(['hidden','clip'].includes(s.overflowX)){left=Math.max(left,b.left);right=Math.min(right,b.right)}
  }
  return {path:row.path,x:r.x,width:r.width,height:r.height,visibleWidth:Math.max(0,right-left)};
})"""

def replace_once(source, before, after):
    if source.count(before)!=1:
        raise RuntimeError("Unexpected simulated GPT implementation")
    return source.replace(before,after)

def mock(base, preferred):
    # Use only sizes allowed by the active mapping of the actual generated JS.
    base=replace_once(base,'[480,1080]:null;',json.dumps(preferred)+':null;')
    base=replace_once(base,'allowed.find(s=>s[0]===300&&s[1]===250)||',
                      'allowed.slice().sort((a,b)=>b[0]-a[0])[0]||')
    return replace_once(base,'host.appendChild(frame);',"""
        host.style.textAlign='center';
        const box=document.createElement('div');
        box.style.width=String(size[0])+'px'; box.style.height=String(size[1])+'px';
        box.style.margin='auto'; box.appendChild(frame); host.appendChild(box);
    """)

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--repo',required=True,type=Path,help='Tessera source checkout at PR #270')
    ap.add_argument('--script',required=True,type=Path,help='Unmodified ads.min.js or ads.js')
    ap.add_argument('--output',required=True,type=Path)
    ap.add_argument('--experiment',action='store_true',help='Measure a proposed alignment separately')
    args=ap.parse_args()
    root=args.repo.resolve()
    qa=runpy.run_path(str(root/'scripts/verify-runtime3372-zero-width.py'))
    fixtures=root/'tests/support/novosti-original-templates3372'
    def readgz(name):
        return gzip.decompress((fixtures/(name+'.gz')).read_bytes()).decode()
    css, jq, owl=map(readgz,['original.css','jquery.js','owl.js'])
    layout=(fixtures/'publisher-layout.js').read_text(encoding='utf8')
    raw=args.script.read_bytes()
    base=qa['mapped_stub']()
    out={'script':args.script.name,'sha256':hashlib.sha256(raw).hexdigest(),
         'experimentalCss':CSS if args.experiment else None,
         'method':'Offline Chromium. Simulated GPT and CMP. CSS pixels intersecting viewport and clipping ancestors, horizontal only.',
         'cases':[]}
    def advance(ms):
        qa['advance'](page,ms)

    with qa['sync_playwright']() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH') or None,
                                   args=['--disable-dev-shm-usage','--disable-gpu'])
        out['chromium']=browser.version
        for width, preferred in SIZES:
            # Substitute only the test double for this disposable process.
            qa['native_context'].__globals__['mapped_stub']=lambda:mock(base,preferred)
            for template in TEMPLATES:
                ctx,page,attempts,errors=qa['native_context'](browser,width=width,html=readgz(template+'.html'),source=None)
                try:
                    page.add_style_tag(content=css)
                    for text in [jq,owl,layout]:
                        page.add_script_tag(content=text)
                    page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.pruneInitialCopies()')
                    page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.positionPage()')
                    page.add_script_tag(content=raw.decode('utf-8'))
                    advance(500)
                    page.evaluate('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding()')
                    advance(350)
                    if page.evaluate('__fixture.wire.length'):
                        raise AssertionError("Request before simulated CMP")
                    page.evaluate('data=>__emitCmp(data)',qa['DECIDED'])
                    advance(1500)
                    rows=page.evaluate(MEASURE)
                    data=dict(template=template,viewportWidth=width,preferredBranding=preferred,baseline=rows)
                    if preferred:
                        for side in ('Left','Right'):
                            match=[r for r in rows if r['path'].endswith('/Branding_'+side)]
                            if len(match)!=1 or [match[0]['width'],match[0]['height']]!=preferred:
                                raise AssertionError(f'Unexpected {side} size or missing slot: {match}')
                        if args.experiment:
                            page.add_style_tag(content=CSS)
                            advance(300)
                            data['afterExperiment']=page.evaluate(MEASURE)
                    elif not any(r['path'].endswith('/'+('Billboard' if width==1024 else 'P1')) for r in rows):
                        raise AssertionError("Missing control slot")
                    if attempts or errors or page.evaluate('__fixture.errors.length+__fixture.forbidden.length'):
                        raise RuntimeError(str((attempts,errors)))
                    data['externalAttempts']=len(attempts)
                    out['cases'].append(data)
                finally:
                    ctx.close()
            print('Measured',width,preferred,flush=True)
        browser.close()
    args.output.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('Measurements complete. Inspect baseline and optional afterExperiment separately.')

if __name__=='__main__':
    main()
