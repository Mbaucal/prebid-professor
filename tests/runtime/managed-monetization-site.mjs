import {bidCacheSite} from './bid-cache323-site.mjs';

/** Synthetic saved site only; no publisher identity, paid traffic or profile changes. */
const chain=sid=>({ver:'1.0',complete:1,nodes:[{asi:'seller.example.invalid',sid,hp:1}]});
export function managedMonetizationSite({cache=true,aliases=false,manual=false,dynamic=false,feedback=false,pixels=false,enablePrebid=true,ids=['P1'],schedule=null,routeRules=false,pauseRefresh=true}={}){
 const snapshot=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:120}});snapshot.site={id:'managed-monetization-qa',name:'Independent full managed native QA',domain:'managed-monetization.example.invalid',gam_path:'/12345/managed-monetization/'};
 snapshot.units=ids.map((code,index)=>({...snapshot.units[0],code,sort_order:index}));snapshot.maps=[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}];
 snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0},timeout:2000,cmpTimeout:10000,refresh:{enabled:true,minSeconds:30,minViewPct:50,exitViewPct:10,requirePreviousViewable:false,accumulateViewTime:true,maxRefreshes:5,checkEveryMs:1000}})}];
 snapshot.bidders=[{bidder:'openx',enabled:1,params_json:JSON.stringify({unit:'10001',delDomain:'synthetic.example.invalid'}),account_json:JSON.stringify({baseAdapter:'openx',schain:{mode:'inherit'}})},
 {bidder:'pubmatic',enabled:1,params_json:JSON.stringify({publisherId:'20002',adSlot:'30003@300x250'}),account_json:JSON.stringify({baseAdapter:'pubmatic',schain:{mode:'inherit'}})}];
 if(aliases)snapshot.bidders.push({bidder:'pm_secondary',enabled:1,params_json:JSON.stringify({publisherId:'20004',adSlot:'40005@300x250'}),account_json:JSON.stringify({baseAdapter:'pubmatic',schain:{mode:'custom',config:chain('account-secondary')}})});
 if(routeRules){snapshot.units[0].size_map_key='P1';snapshot.maps=[{name:'P1',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[300,600]]}])},{name:'home_P1',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[728,90]]}])},{name:'sport_P1',map_json:JSON.stringify([{viewport:[0,0],sizes:[[320,100]]},{viewport:[1000,0],sizes:[[970,250]]}])}];snapshot.rules.push({rule_key:'P1',rule_json:JSON.stringify({refresh:{enabled:false},conditionalMappings:[{id:'sports-article',name:'Sports article',enabled:true,priority:100,match:'all',conditions:[{key:'category',operator:'equals',value:'Sport'},{key:'pageType',operator:'equals',value:'article'}],sizeMapKey:'sport_P1',slotAction:'inherit'}]})});}
 const config=JSON.parse(snapshot.config.config_json);config.enablePrebid=enablePrebid;if(!enablePrebid)snapshot.bidders=[];config.userSync={syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]};
 if(schedule){const rule=JSON.parse(snapshot.rules[0].rule_json);rule.refresh.schedule=schedule;snapshot.rules[0].rule_json=JSON.stringify(rule);}config.runtimeControls.integrationKitFormat='both';config.runtimeControls.keywordGate={enabled:true,key:'control_mode',values:['promo'],pauseRefresh};
 config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:chain('site-primary').nodes};
 config.runtimeControls.floors={enabled:manual||dynamic,currency:'EUR',hardFloor:.5,bidderFloors:{},rules:{'banner|300x250':.5}};
 config.runtimeControls.dynamicFloors={enabled:dynamic,endpoint:dynamic?'https://managed-monetization.example.invalid/model.json':''};
 config.runtimeControls.bidViewability={enabled:feedback,firePixels:pixels};snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
