"""Offline load ordering with a queued GPT object, CMP events and duplicate wrapper initialization."""
import hashlib, json, os, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'biz_qa'))
import verify_biz as h
output=[]
def run(browser,file,mode):
    raw=file.read_bytes()
    record={'file':file.name,'sha256':hashlib.sha256(raw).hexdigest(),'case':mode,'networkAttempts':0,'passed':False}
    ctx=browser.new_context(offline=True,service_workers='block',viewport={'width':1366,'height':940})
    url='https://offline.invalid/?adTest=biz-check'
    def local(r):
        if r.request.url==url and r.request.is_navigation_request() and r.request.frame==page.main_frame:
            r.fulfill(content_type='text/html',body=h.html(['Billboard','P1']))
        else:
            record['networkAttempts']+=1
            r.abort()
    try:
        page=ctx.new_page()
        ctx.route('**/*',local)
        page.goto(url,wait_until='domcontentloaded')
        page.clock.install()
        page.add_script_tag(content=h.STUB)
        page.add_script_tag(content='const adsKeywords={category:"Bizportal",subcategory:"Finansije",articleId:123,pageType:"article",articleTags:["Biz","Finansije"]};')
        page.evaluate('''()=>{window.simGPT=window.googletag;window.googletag={cmd:[]};window.activate=()=>{
          const q=window.googletag.cmd;Object.assign(window.googletag,window.simGPT);for(const f of q)f()
        }}''')
        page.add_script_tag(content=raw.decode())
        h.advance(page,700)
        if mode=='double-load':
            page.add_script_tag(content=raw.decode())
        if mode=='consent-first':
            page.evaluate('tc=>__emitCmp(tc)',h.DECIDED)
        else:page.evaluate('activate()')
        h.advance(page,1500)
        record['beforeBoth']=len(h.rows(page))
        if mode=='consent-first':page.evaluate('activate()')
        # A CMP notifies listeners added after its initial decision of current state.
        h.advance(page,550)
        page.evaluate('tc=>__emitCmp(tc)',h.DECIDED)
        h.advance(page,3800)
        page.evaluate('tc=>__emitCmp(tc)',h.DECIDED)
        h.advance(page,1000)
        data=h.rows(page)
        record['afterBoth']=[r['nativeId'] for r in data]
        h.clean(page,record)
        for r in data:
            h.check_initial(r,1366)
            assert r['page']['articleTags']==(['Biz','Finansije'] if h.TAG_MODE=='compatible' else ['Biz,Finansije'])
        assert record['beforeBoth']==0 and sorted(record['afterBoth'])==['Billboard','P1']
        record['passed']=True
    except Exception as ex:record['error']=str(ex)[:250]
    finally:ctx.close()
    print(record,flush=True)
    return record
with h.sync_playwright()as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-dev-shm-usage','--disable-gpu'])
    for name in ('ads.js','ads.min.js'):
        for mode in ('consent-first','gpt-first','double-load'):
            output.append(run(browser,Path(sys.argv[1])/name,mode))
    browser.close()
Path(sys.argv[2]).write_text(json.dumps(output,indent=2,ensure_ascii=False))
assert all(i['passed'] for i in output)
