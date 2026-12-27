"""Read-only attribution helpers; debugger pauses alter timing, never acceptance."""

PASSIVE_IO = r'''(() => {
  const q=window.__qa3412LazyDiagnostic={events:[],errors:[],serial:0};
  let current=null,io=null,resize=null,mutation=null;
  const seen=new WeakSet();
  function rect(node){if(!node)return null;const r=node.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,top:r.top,bottom:r.bottom,left:r.left,right:r.right};}
  function record(kind,entry){
    try{
      const outer=document.getElementById('publisher-peer');
      const row=window.__AD_PUBLISHER_INTEGRATION?.snapshot().slots.find(s=>s.logicalId==='Peer'&&s.current);
      const host=row&&document.getElementById(row.nativeId);
      const ready=window.__AD_READINESS?.snapshot().consent;
      const event={seq:++q.serial,kind,at:Date.now(),performanceAt:performance.now(),phase:window.__qa341?.phase,
        nativeId:row?.nativeId??null,current:row?.current??null,outer:rect(outer),host:rect(host),
        consent:ready?{ready:ready.ready,epoch:ready.epoch}:null,
        gamCalls:window.__qa341?.gamCalls.map(c=>({phase:c.phase,at:c.at,nativeIds:c.slots.map(s=>s.nativeId)}))??[]};
      if(entry)event.entry={time:entry.time,isIntersecting:entry.isIntersecting,ratio:entry.intersectionRatio,
        bounding:{width:entry.boundingClientRect.width,height:entry.boundingClientRect.height,top:entry.boundingClientRect.top,bottom:entry.boundingClientRect.bottom}};
      if(q.events.length<500)q.events.push(event);
      return {outer,host};
    }catch(error){q.errors.push(String(error));return {};}
  }
  function watch(){
    const {outer,host}=record('watch');
    if(host&&host!==current){if(io&&current)io.unobserve(current);current=host;if(io)io.observe(host);}
    for(const node of [outer,host])if(node&&resize&&!seen.has(node)){seen.add(node);resize.observe(node);}
  }
  function start(){
    if(typeof IntersectionObserver==='function')io=new IntersectionObserver(entries=>entries.forEach(e=>record('independent-native-IO',e)),{threshold:[0,.5,1]});
    if(typeof ResizeObserver==='function')resize=new ResizeObserver(()=>record('independent-native-resize'));
    mutation=new MutationObserver(()=>watch());mutation.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['style','class','hidden']});
    addEventListener('resize',()=>record('native-window-resize'));
    addEventListener('orientationchange',()=>record('native-orientationchange'));
    watch();
  }
  if(document.documentElement)start();else addEventListener('DOMContentLoaded',start,{once:true});
})();'''


PLAIN_STATE = r'''({
  phase:typeof window.__qa341==='undefined'?null:window.__qa341.phase,
  code:typeof code==='undefined'?null:code,
  job:typeof job==='undefined'||!job?null:{code:job.code,displayed:job.displayed,prefetched:job.prefetched,bidsReady:job.bidsReady,
    pendingDisplay:job.pendingDisplay,retired:job.retired,currentBySlot:window.adSlots[job.code]===job.slot},
  peerJob:typeof jobs==='undefined'||!jobs.get('Peer')?null:{displayed:jobs.get('Peer').displayed,prefetched:jobs.get('Peer').prefetched,
    bidsReady:jobs.get('Peer').bidsReady,pendingDisplay:jobs.get('Peer').pendingDisplay,retired:jobs.get('Peer').retired,
    currentBySlot:window.adSlots.Peer===jobs.get('Peer').slot},
  entry:typeof entry==='undefined'||!entry?null:{intersecting:entry.isIntersecting,ratio:entry.intersectionRatio,time:entry.time},
  lastPeer:typeof _adLastRefreshSentAt==='undefined'||typeof _adLastRefreshSentAt.Peer==='undefined'?null:_adLastRefreshSentAt.Peer,
  lastPeerDefined:typeof _adLastRefreshSentAt!=='undefined'&&typeof _adLastRefreshSentAt.Peer!=='undefined',
  lastPrimary:typeof _adLastRefreshSentAt==='undefined'||typeof _adLastRefreshSentAt.Primary==='undefined'?null:_adLastRefreshSentAt.Primary,
  pendingCount:typeof pendingSlots==='undefined'?null:pendingSlots.size,
  pendingHasFirst:typeof pendingSlots==='undefined'||typeof pending==='undefined'||!pending.length?null:pendingSlots.has(pending[0]),
  pendingLength:typeof pending==='undefined'?null:pending.length,
  settledDelivery:typeof settled==='undefined'?null:typeof settled==='boolean'?settled:'function',
  consent:typeof consent==='undefined'?null:{ready:consent.ready,epoch:consent.epoch},
  nativeType:typeof native,nativeName:typeof native==='function'?native.name:null,
  nativeIsPublicRefresh:typeof native==='function'&&typeof service!=='undefined'?native===service.refresh:null
})'''


class PausedScopeTrace:
    """CDP evaluates plain reads with side-effect rejection and always resumes."""
    def __init__(self, context, page, source, url):
        self.records, self.breakpoints, self.errors, self.exceptions = [], {}, [], []
        self.cdp = context.new_cdp_session(page)
        self.cdp.on('Debugger.paused', self.paused)
        self.cdp.on('Runtime.exceptionThrown', lambda event: self.exceptions.append(event))
        self.cdp.send('Runtime.enable')
        self.cdp.send('Debugger.enable')
        anchors = [
            ('display-entry', 'if (!entry.isIntersecting || entry.intersectionRatio < settings.displayPct || !ready(job) || sent(job)) return;'),
            ('settled-job', 'if ((slots || []).indexOf(job.slot) < 0 || !current(job) || !job.displayed || hooks.handed && hooks.handed(job.code, job.slot)) return;'),
            ('handed-read', 'return _adLastRefreshSentAt[code] != null;'),
            ('readiness-active', 'var active = activeSlots(pending, "after-auction");'),
            ('readiness-empty-settled', 'options.settled(pending);'),
            ('timestamp-before-native', '_adLastRefreshSentAt[id] = sentAt;'),
            ('actual-native-call', 'result = native.call(service, ready, nativeOptions);'),
        ]
        lines = source.splitlines()
        for label, anchor in anchors:
            positions = [i for i, line in enumerate(lines) if anchor in line]
            if not positions:
                self.errors.append('Original source anchor absent: ' + label)
            for position in positions:
                result = self.cdp.send('Debugger.setBreakpointByUrl', {'url': url, 'lineNumber': position})
                self.breakpoints[result['breakpointId']] = {'label': label, 'lineNumber': position}

    def paused(self, event):
        try:
            frame = event['callFrames'][0]
            value = self.cdp.send('Debugger.evaluateOnCallFrame', {
                'callFrameId': frame['callFrameId'], 'expression': PLAIN_STATE,
                'returnByValue': True, 'throwOnSideEffect': True, 'silent': True})
            record = {'labels': [self.breakpoints.get(key, {'unknown': key}) for key in event.get('hitBreakpoints', [])],
                      'functionName': frame['functionName'], 'location': frame['location'],
                      'value': value.get('result', {}).get('value'), 'exceptionDetails': value.get('exceptionDetails')}
            scalar = self.cdp.send('Debugger.evaluateOnCallFrame', {
                'callFrameId': frame['callFrameId'],
                'expression': "({phase:window.__qa341?.phase,lastPeer:typeof _adLastRefreshSentAt==='undefined'||typeof _adLastRefreshSentAt.Peer==='undefined'?null:_adLastRefreshSentAt.Peer,lastPrimary:typeof _adLastRefreshSentAt==='undefined'||typeof _adLastRefreshSentAt.Primary==='undefined'?null:_adLastRefreshSentAt.Primary,consentReady:typeof consent==='undefined'?null:consent.ready})",
                'returnByValue': True, 'throwOnSideEffect': True, 'silent': True})
            record['scalarState'] = scalar.get('result', {}).get('value')
            record['scalarExceptionDetails'] = scalar.get('exceptionDetails')
            if any(item.get('label') == 'actual-native-call' for item in record['labels']):
                native = self.cdp.send('Debugger.evaluateOnCallFrame', {'callFrameId': frame['callFrameId'],
                    'expression': 'native', 'returnByValue': False, 'throwOnSideEffect': True, 'silent': True})
                record['nativeIdentity'] = {key: native.get('result', {}).get(key) for key in ('type', 'className', 'description')}
            if len(self.records) < 1000:
                self.records.append(record)
        except Exception as error:
            self.errors.append(str(error))
        finally:
            try:
                self.cdp.send('Debugger.resume')
            except Exception as error:
                self.errors.append('Resume: ' + str(error))

    def close(self):
        try:
            self.cdp.send('Debugger.disable')
        except Exception as error:
            self.errors.append('Disable: ' + str(error))
        try:
            self.cdp.detach()
        except Exception as error:
            self.errors.append('Detach: ' + str(error))

