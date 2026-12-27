"""Pure guards for the additional MAIN-only native layout cohort."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT=Path(__file__).resolve().parents[2]
sys.path[:0]=[str(ROOT/'tests/main3414'),str(ROOT/'tests/hosted343'),str(ROOT/'tests/runtime341')]
from main_browser import DOM_OBSERVER,LATE_OBSERVER,PASSIVE_STATE,fixture_html
from main_admission import LATE_BRANDING_CASES

class LateGeometryTests(unittest.TestCase):
    def test_request_identity_observer_does_not_read_layout_until_explicit_final(self):
        # Exercise the real new observer, rather than searching its source for
        # spelling. DOM/request identities are synthetic; no ad program runs.
        script=r'''
const vm=require('node:vm'),fs=require('node:fs');const source=JSON.parse(fs.readFileSync(0,'utf8'));
let reads=0,handler;const node={nodeType:1,isConnected:true,parentElement:null,hidden:false,dataset:{},closest(){return this;},getBoundingClientRect(){reads++;return {width:160,height:600};}};
const slot={getSlotElementId:()=> 'synthetic',getAdUnitPath:()=> '/123/synthetic'};
const context={window:null,WeakMap,Date,Object,document:{getElementById:()=>node},getComputedStyle(){reads++;return {display:'block',visibility:'visible',contentVisibility:'visible',opacity:'1'};},__qa341:{gptEvents:[{type:'slotRequested',slot:{nativeId:'synthetic',object:1}}]},googletag:{cmd:{push(fn){fn();}},pubads:()=>({addEventListener(name,fn){if(name==='slotRequested')handler=fn;else if(name!=='slotRenderEnded')throw Error('unexpected event');}})}};
context.window=context;vm.runInNewContext(source,context);handler({slot});
if(reads!==0)throw Error('observer forced request-time layout');
if(context.__hosted343DOM.requests[0].width!==undefined)throw Error('pretended request-time geometry');
context.__hosted343DOM.finalize();if(reads!==2||context.__hosted343DOM.requests[0].geometryPhase!=='final-only')throw Error('missing honest final observation');
process.stdout.write('PASS');
'''
        result=subprocess.run(['node','-e',script],input=json.dumps(DOM_OBSERVER),text=True,capture_output=True,check=True,cwd=ROOT)
        self.assertEqual(result.stdout,'PASS')
        self.assertNotIn('snapshot(',PASSIVE_STATE)
        self.assertNotIn('__qa341.read',PASSIVE_STATE)

    def test_native_auction_and_gpt_hooks_cannot_invoke_runtime_snapshots_early(self):
        script=r'''const vm=require('node:vm'),fs=require('node:fs');const source=JSON.parse(fs.readFileSync(0,'utf8'));
let snapshots=0,before;const request=()=>{};request.before=fn=>before=fn;
const node={id:'synthetic',parentElement:null};
const slot={getSlotElementId:()=> 'synthetic',getAdUnitPath:()=> '/123/synthetic',getTargetingKeys:()=>[],getTargeting:()=>[],setTargeting(){},setConfig(){}};
const pubads={refresh(){},addEventListener(){},getSlots:()=>[slot]};
const context={window:null,WeakMap,Map,Date,JSON,Object,Array,Number,String,document:{getElementById:()=>node},addEventListener(){},
pbjs:{version:'synthetic-observer-test',requestBids:request,onEvent(){},que:{push(fn){fn();}}},
googletag:{apiReady:true,pubadsReady:true,pubads:()=>pubads,defineSlot:()=>slot,defineOutOfPageSlot:()=>slot,cmd:{push(fn){fn();}}}};
for(const name of ['__AD_READINESS','__AD_BID_CACHE','__AD_REVENUE','__AD_FLOORS','__AD_PLACEMENT','__AD_VIEWABILITY','__AD_PUBLISHER_INTEGRATION','__AD_REQUEST_OPERATIONS'])context[name]={snapshot(){snapshots++;return {};}};
context.window=context;vm.runInNewContext(source,context);context.googletag.defineSlot();
before(()=>{}, {auctionId:'synthetic',adUnits:[{code:'synthetic',bids:[]}]});pubads.refresh([slot]);
if(snapshots!==0)throw Error('actual native hook invoked an early diagnostic');
if(context.pbjs.requestBids!==request)throw Error('native request pointer changed');
if(context.__qa341.calls[0].context.observationPhase!=='deferred-no-runtime-snapshot'||context.__qa341.gamCalls[0].context.observationPhase!=='deferred-no-runtime-snapshot')throw Error('dishonest early context');
context.__mainLateFinalObservation=true;context.__qa341.read();if(snapshots!==8)throw Error('final diagnostic scope missing');process.stdout.write('PASS');'''
        result=subprocess.run(['node','-e',script],input=json.dumps(LATE_OBSERVER),text=True,capture_output=True,check=True,cwd=ROOT)
        self.assertEqual(result.stdout,'PASS')

    def test_long_article_source_keeps_original_program_and_defers_publisher_resize(self):
        config={'publisherBindings':{'atf':{'code':'atf','domId':'Billboard','gamPath':'/123/atf'},'btf':{'code':'btf','domId':'P1','gamPath':'/123/btf'}},
                'core':{'explicitUnits':[{'id':'atf','type':'ATF'},{'id':'btf','type':'BTF'}]}}
        artifact={'config':config}
        for case in LATE_BRANDING_CASES:
            for program in ('ads.js','ads.min.js'):
                source,proof=fixture_html(artifact,program,case,ROOT/'tests/hosted343/novosti-original-layout')
                self.assertGreater(len(source),200000)
                self.assertIn('src="./'+program+'"',source)
                self.assertIn('__NOVOSTI_ORIGINAL_LAYOUT.pruneInitialCopies();__NOVOSTI_ORIGINAL_LAYOUT.positionPage();',source)
                self.assertNotIn('__NOVOSTI_ORIGINAL_LAYOUT.resizeBranding();',source)
                self.assertEqual(proof['kind'],'archived-novosti-long-article-late-geometry-stress')

if __name__=='__main__':unittest.main()
