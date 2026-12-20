"""Check the maximum number of refreshes and bucket values during a single long visit."""
from pathlib import Path
import os,sys,hashlib,json
import verify_biz as h
base=Path(sys.argv[1])
results=[]
with h.sync_playwright()as pw:
    b=pw.chromium.launch(headless=True,executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-dev-shm-usage','--disable-gpu'])
    for filename in ['ads.min.js','ads.js']:
        src=(base/filename).read_bytes()
        ctx=b.new_context(offline=True,service_workers='block',viewport={'width':1366,'height':936})
        item=dict(file=filename,sha256=hashlib.sha256(src).hexdigest(),networkAttempts=0,passed=False)
        page=h.initial(ctx,src.decode(),'banner',('P1',),item)
        page.evaluate("__emitGpt('slotVisibilityChanged',{slot:__fixture.slots[0],inViewPercentage:100})")
        for _ in range(8):h.advance(page,100000)
        data=h.rows(page)
        item['requests']=len(data)
        item['counts']=[r['targeting']['refresh_count'][0] for r in data]
        item['buckets']=[r['targeting']['refresh_bucket'][0] for r in data]
        item['intervalsMs']=[b2['at']-a['at'] for a,b2 in zip(data,data[1:])]
        item['timeSimulatedMs']=800000
        h.clean(page,item)
        item['passed']=len(data)==21 and all(30000<=t<35000 for t in item['intervalsMs']) and item['counts']==list(map(str,range(21))) and item['buckets']==[h.expected_bucket(i)for i in range(21)]
        ctx.close()
        print(item,flush=True)
        results.append(item)
    b.close()
Path(sys.argv[2]).write_text(json.dumps(results,indent=2))
assert all(i['passed']for i in results)
