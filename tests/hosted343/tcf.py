"""Synthetic, standards-encoded TCF2 test decisions; never live user consent."""
import hashlib
import json


def tc_string(granted):
    # Same independently decoded TCF2 core vector layout as the repository's
    # retained native consent suite: GVL100, policy4, CMP42, vendor1..1000.
    bits = []
    def field(value, width):
        bits.append(format(value, '0'+str(width)+'b'))
    stamp = 17978544000  # 2026-12-21T12:00Z in deciseconds.
    for value, width in ((2, 6), (stamp, 36), (stamp, 36), (42, 12), (1 if granted else 3, 12),
                         (0, 6), (4, 6), (13, 6), (100, 12), (4, 6), (1, 1), (0, 1)):
        field(value, width)
    bits.append(('11' if granted else '00')+'0'*10+('1'*10 if granted else '0'*10)+'0'*14+('1'*10 if granted else '0'*10)+'0'*14)
    field(0, 1)
    field(6, 6)
    field(1, 6)
    for _ in range(2):
        field(1000, 16)
        field(0, 1)
        bits.append(('1' if granted else '0')*1000)
    field(0, 12)
    raw = ''.join(bits)
    raw += '0'*(-len(raw) % 6)
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    return ''.join(alphabet[int(raw[i:i+6], 2)] for i in range(0, len(raw), 6))


ACCEPT, REJECT = tc_string(True), tc_string(False)
ACCEPT_SHA, REJECT_SHA = (hashlib.sha256(v.encode()).hexdigest() for v in (ACCEPT, REJECT))


def provider_source(outside=False):
    return r'''(() => {
      const tokens=%TOKENS%,outside=%OUTSIDE%;let ready=false,denied=false,epoch=0,next=0;
      const listeners=new Map(),queued=[];window.__hostedTcfTrace=[];
      const permissions=()=>Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,ready&&!denied&&i<10]));
      const vendors=()=>Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,ready&&!denied]));
      function data(id){return {gdprApplies:!(outside&&ready),cmpId:42,cmpVersion:denied?3:1,tcfPolicyVersion:4,
        isServiceSpecific:true,purposeOneTreatment:false,publisherCC:'GB',cmpStatus:'loaded',
        eventStatus:ready?(denied?'useractioncomplete':'tcloaded'):'cmpuishown',listenerId:id,
        tcString:ready&&!outside?tokens[denied?1:0]:'',
        purpose:{consents:permissions(),legitimateInterests:permissions()},
        vendor:{consents:vendors(),legitimateInterests:vendors()},specialFeatureOptins:{1:!denied,2:!denied},
        publisher:{consents:permissions(),legitimateInterests:permissions(),customPurpose:{consents:{},legitimateInterests:{}}}};}
      function deliver(cb,id,command){const value=data(id);__hostedTcfTrace.push({command,listenerId:id,ready,denied,epoch,gdprApplies:value.gdprApplies,tcString:value.tcString});cb(value,true);}
      const real=function(command,version,callback,id){
        if(command==='addEventListener'){const key=++next;listeners.set(key,callback);deliver(callback,key,command);}
        else if(command==='removeEventListener'){const removed=listeners.delete(id);if(callback)callback(removed);}
        else if(command==='getTCData')deliver(callback,0,command);
        else if(command==='ping')callback({cmpLoaded:true,cmpStatus:'loaded',apiVersion:'2.2',gdprApplies:!(outside&&ready)},true);
        else if(callback)callback(null,false);
      };
      const stub=function(...args){
        if(window.__tcfapi!==stub&&window.__tcfapi===real)return real(...args);
        if(args[0]==='ping')args[2]({cmpLoaded:false,cmpStatus:'stub',apiVersion:'2.2'},true);
        else queued.push(args);
      };
      window.__qa341Consent=()=>({ready,epoch});
      window.__qa341SetConsent=value=>{ready=!!value;epoch++;for(const[id,cb]of [...listeners])deliver(cb,id,'provider-event');};
      window.__hostedSetDenied=()=>{denied=true;__qa341SetConsent(true);};
      window.__hostedRealTcf=real;window.__hostedStubTcf=stub;
      window.__hostedInstallReal=replay=>{window.__tcfapi=real;ready=true;epoch++;
        if(replay)for(const args of queued.splice(0))real(...args);
      };
      window.__tcfapi=real;
    })();'''.replace('%TOKENS%', json.dumps([ACCEPT, REJECT])).replace('%OUTSIDE%', 'true' if outside else 'false')
