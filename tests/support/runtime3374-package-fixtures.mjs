import {readFileSync} from 'node:fs';
import {genericSnapshot} from './runtime3374-fixture.mjs';
export {FIXTURE_STAMP} from './runtime3374-fixture.mjs';
const read=name=>JSON.parse(readFileSync(new URL('./runtime3374-nportal/'+name,import.meta.url),'utf8'));
export function nportalSnapshot(){
  const source=read('source.json'),qa=read('qa-reference.json'),compatibility=read('publisher-compatibility.json');
  return {site:{id:qa.siteId,name:'nportal.novosti.rs',domain:'nportal.novosti.rs',gam_path:source.root},
    config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:'Sticky',topAdUnitId:'',refreshSeconds:30},floors:{enabled:false},currencyConversion:{enabled:false},output:{cleanComments:true},publisherCompatibility:compatibility}})},
    units:source.slots.map((slot,index)=>({code:slot.code,type:slot.type,media_type:'banner',enabled:1,size_map_key:slot.map,sort_order:index+1})),
    maps:Object.entries(source.maps).map(([name,rows])=>({name,map_json:JSON.stringify(rows)})),bidders:[],overrides:[],
    rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({refresh:qa.globalRefresh,cmpTimeout:8000})},
      {rule_key:'__ATF__',rule_json:JSON.stringify({lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})},
      {rule_key:'__BTF__',rule_json:JSON.stringify({lazy:qa.lazy.__BTF__})},
      {rule_key:'In_Text_2',rule_json:JSON.stringify(qa.inText2)}]};
}
/** These are qualification targets, not a claim about the current hosted DB. */
export function qualificationSnapshots(){
  return [{name:'nportal',snapshot:nportalSnapshot(),mode:'nportal',dom:'P1',code:'P1',path:'/34670701/nportal.rs/P1'},
    genericSnapshot({publisherIntegration:true}),genericSnapshot({publisherIntegration:false}),genericSnapshot({publisherIntegration:true,changedRoot:true})];
}
