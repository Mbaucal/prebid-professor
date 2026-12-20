/** Independent, deliberately non-publisher qualification inputs. */
export const FIXTURE_STAMP='20261218_120000';
export function genericSnapshot({publisherIntegration=true,changedRoot=false}={}){
  const root=changedRoot?'/7654321/second-root/':'/9876543/independent.example/';
  const dom=publisherIntegration?'article:rectangle':'ArticleRectangle';
  const lazyDom=publisherIntegration?'story_lazy':'DeferredRectangle';
  const units=[{code:'ArticleRectangle',type:'ATF',media_type:'banner',enabled:1,size_map_key:'OnlyRectangle',sort_order:1},
    {code:'DeferredRectangle',type:'BTF',media_type:'banner',enabled:1,size_map_key:'OnlyRectangle',sort_order:2}];
  const compatibility={schemaVersion:1,enabled:publisherIntegration,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,
    units:{ArticleRectangle:{domId:dom,gamCode:'IndependentGamCode',position:'independent-position'},DeferredRectangle:{domId:lazyDom,gamCode:'LazyGamCode',position:'lazy-position'}}};
  const snapshot={site:{id:changedRoot?'qualification-second-root':publisherIntegration?'qualification-pi-on':'qualification-pi-off',name:'Independent qualification',domain:changedRoot?'second.example.invalid':publisherIntegration?'independent.example.invalid':'standard.example.invalid',gam_path:root},
    config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:'',topAdUnitId:''},floors:{enabled:false},currencyConversion:{enabled:false},output:{cleanComments:true},publisherCompatibility:compatibility}})},
    units,bidders:[],overrides:[],maps:[{name:'OnlyRectangle',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1600,0],sizes:[]}])}],
    rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({refresh:{enabled:false,minSeconds:30,minViewPct:60,maxRefreshes:20,minGapSeconds:30,accumulateViewTime:false},cmpTimeout:8000})},
      {rule_key:'__ATF__',rule_json:JSON.stringify({lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})},
      {rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:350,renderMarginPx:350}})}]};
  return {snapshot,name:changedRoot?'independent-root-change':publisherIntegration?'independent-on':'independent-off',mode:publisherIntegration?'publisher-integration':'standard',dom,lazyDom,
    code:'ArticleRectangle',lazyCode:'DeferredRectangle',path:root+(publisherIntegration?'IndependentGamCode':'ArticleRectangle'),lazyPath:root+(publisherIntegration?'LazyGamCode':'DeferredRectangle')};
}
