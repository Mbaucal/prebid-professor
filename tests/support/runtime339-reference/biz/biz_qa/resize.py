"""Extra diagnostic: crossing viewport thresholds in-place without reloading."""
from collections import Counter
from pathlib import Path
import hashlib,os,sys,json
import verify_biz as h
base=Path(sys.argv[1])
files=['ads.js'] if len(sys.argv)>3 else ['ads.js','ads.min.js']
out=[]
def html(slots):
    return '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0} iframe{border:none;display:block}</style><body>'+''.join(h.markup(d)for d in slots)+'</body>'
h.html=html
slots=('P1','Branding_Left','P6','P2','Branding_Right','P4','P5')
with h.sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH')or None,args=['--disable-dev-shm-usage','--disable-gpu'])
 for filename in files:
    raw=(base/filename).read_bytes()
    for widths in [[468,469,1023,1024,1599,1600,1899,1900],[1920,1900,1899,1600,1599,1024,1023,469,468]]:
        ctx=b.new_context(offline=True,service_workers='block',viewport={'width':widths[0],'height':3600})
        result=dict(file=filename,sha256=hashlib.sha256(raw).hexdigest(),widths=widths,networkAttempts=0,steps=[],passed=False)
        try:
            page=h.initial(ctx,raw.decode(),'wide',slots,result)
            previous=set()
            called=0
            for i,w in enumerate(widths):
                if i:page.set_viewport_size({'width':w,'height':3600})
                h.advance(page,750)
                h.advance(page,650)
                active=set(d for d in slots if h.active(d,w))
                expected=active-previous
                allrows=h.rows(page)
                new=allrows[called:]
                for r in new:h.check_initial(r,w)
                calls=[r['logical']for r in new]
                result['steps'].append(dict(w=w,expected=sorted(expected),calls=calls,match=Counter(expected)==Counter(calls)))
                previous=active
                called=len(allrows)
            h.clean(page,result)
            result['passed']=all(i['match'] for i in result['steps'])
        except Exception as e:
            result['error']=str(e)
        finally:ctx.close()
        print(filename,result['passed'],result['steps'],result.get('error',''),flush=True)
        out.append(result)
 b.close()
Path(sys.argv[2]).write_text(json.dumps(out,indent=2))

assert all(r["passed"] for r in out)
