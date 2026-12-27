/** Native data extracted from the supplied Novosti-rs-AdX-test-v1.zip CSV files,
 * independently checked against the original wrapper AST. No publisher code or
 * live ad library is stored or run by this fixture. The original Branding map's
 * 1200px row is gated by defineSlot(width > 1599), so its effective row is 1600px.
 */
export const NOVOSTI_ORIGINAL_SHA256 = '5c2d4b72d6fae80e9262ff00aef2354fc52615f8a8f70a2b98d367c6c05fae53';
export const NOVOSTI_STAMP = '20261217_170000';
export const NOVOSTI_WIDTHS = [320,360,390,468,469,768,1023,1024,1199,1200,1440,1599,1600,1899,1900,1919,1920];
export const NOVOSTI_REFRESH_BUCKETS = ['initial','1','2','3','4_5','6_10','11_20','21_plus'];
export const NOVOSTI_UNITS = [
  {"code":"Billboard","domId":"Billboard","gamPath":"/34670701/novosti.rs/Billboard","position":"Billboard","type":"ATF","map":"Billboard","refreshSeconds":30},
  {"code":"Sticky","domId":"Adhesion","gamPath":"/34670701/novosti.rs/Sticky","position":"Adhesion","type":"ATF","map":"Sticky","refreshSeconds":30},
  {"code":"Branding_Left","domId":"Branding_Left","gamPath":"/34670701/novosti.rs/Branding_Left","position":"Branding_Left","type":"ATF","map":"Branding","refreshSeconds":0},
  {"code":"Branding_Right","domId":"Branding_Right","gamPath":"/34670701/novosti.rs/Branding_Right","position":"Branding_Right","type":"ATF","map":"Branding","refreshSeconds":0},
  {"code":"P1","domId":"P1","gamPath":"/34670701/novosti.rs/P1","position":"P1","type":"ATF","map":"P","refreshSeconds":30},
  {"code":"InText_1","domId":"InText_1","gamPath":"/34670701/novosti.rs/InText_1","position":"InText_1","type":"ATF","map":"InText","refreshSeconds":30},
  {"code":"Billboard2_Homepage","domId":"Billboard2_Homepage","gamPath":"/34670701/novosti.rs/Billboard2_Homepage","position":"Billboard2_Homepage","type":"BTF","map":"Billboard_Secondary","refreshSeconds":30},
  {"code":"Billboard_3","domId":"Billboard_3","gamPath":"/34670701/novosti.rs/Billboard_3","position":"Billboard_3","type":"BTF","map":"Billboard_Secondary","refreshSeconds":30},
  {"code":"Billboard_4","domId":"Billboard_4","gamPath":"/34670701/novosti.rs/Billboard_4","position":"Billboard_4","type":"BTF","map":"Billboard_Secondary","refreshSeconds":30},
  {"code":"Billboard_5","domId":"Billboard_5","gamPath":"/34670701/novosti.rs/Billboard_5","position":"Billboard_5","type":"BTF","map":"Billboard_Secondary","refreshSeconds":30},
  {"code":"Billboard_6","domId":"Billboard_6","gamPath":"/34670701/novosti.rs/Billboard_6","position":"Billboard_6","type":"BTF","map":"Billboard_Secondary","refreshSeconds":30},
  {"code":"Billboard_7","domId":"Billboard_7","gamPath":"/34670701/novosti.rs/Billboard_7","position":"Billboard_7","type":"BTF","map":"Billboard_Secondary","refreshSeconds":30},
  {"code":"P2","domId":"P2","gamPath":"/34670701/novosti.rs/P2","position":"P2","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P3","domId":"P3","gamPath":"/34670701/novosti.rs/P3","position":"P3","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P4","domId":"P4","gamPath":"/34670701/novosti.rs/P4","position":"P4","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P5","domId":"P5","gamPath":"/34670701/novosti.rs/P5","position":"P5","type":"BTF","map":"P5_P6","refreshSeconds":30},
  {"code":"P6","domId":"P6","gamPath":"/34670701/novosti.rs/P6","position":"P6","type":"BTF","map":"P5_P6","refreshSeconds":30},
  {"code":"P7","domId":"P7","gamPath":"/34670701/novosti.rs/P7","position":"P7","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P8","domId":"P8","gamPath":"/34670701/novosti.rs/P8","position":"P8","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P9","domId":"P9","gamPath":"/34670701/novosti.rs/P9","position":"P9","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P10","domId":"P10","gamPath":"/34670701/novosti.rs/P10","position":"P10","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P11","domId":"P11","gamPath":"/34670701/novosti.rs/P11","position":"P11","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"P12","domId":"P12","gamPath":"/34670701/novosti.rs/P12","position":"P12","type":"BTF","map":"P","refreshSeconds":30},
  {"code":"InText_2","domId":"InText_2","gamPath":"/34670701/novosti.rs/InText_2","position":"InText_2","type":"BTF","map":"InText","refreshSeconds":30},
  {"code":"InText_3","domId":"InText_3","gamPath":"/34670701/novosti.rs/InText_3","position":"InText_3","type":"BTF","map":"InText","refreshSeconds":30},
  {"code":"InText_4","domId":"InText_4","gamPath":"/34670701/novosti.rs/InText_4","position":"InText_4","type":"BTF","map":"InText","refreshSeconds":30},
  {"code":"InText_5","domId":"InText_5","gamPath":"/34670701/novosti.rs/InText_5","position":"InText_5","type":"BTF","map":"InText","refreshSeconds":30},
  {"code":"Citulje_P1","domId":"Citulje_P1","gamPath":"/34670701/citulje.novosti.rs/P1","position":"citulje","type":"BTF","map":"Citulje","refreshSeconds":0},
];

export const NOVOSTI_MAPS = {
  "Sticky": [
    {"viewport":[0,0],"sizes":[[300,50],[320,50],[300,100],[320,100]]},
    {"viewport":[469,0],"sizes":[[468,60],[300,50],[320,50]]},
    {"viewport":[1024,0],"sizes":[[728,90],[750,100]]},
    {"viewport":[1600,0],"sizes":[[728,90],[970,90],[980,90],[1000,100],[750,100],[750,200]]},
  ],
  "Billboard": [
    {"viewport":[0,0],"sizes":[[300,50],[300,75],[320,80],[320,50],[300,100],[320,100]]},
    {"viewport":[469,0],"sizes":[[468,60],[300,50],[320,50]]},
    {"viewport":[1024,0],"sizes":[[728,90],[970,66],[950,90],[970,90],[980,90],[1000,100],[750,100],[750,200],[980,120],[930,180],[970,250],[980,240],[980,250],[990,250],[1060,250]]},
  ],
  "Branding": [
    {"viewport":[0,0],"sizes":[]},
    {"viewport":[1600,0],"sizes":[[480,1080],[120,600],[160,600]]},
    {"viewport":[1900,0],"sizes":[[480,1080],[300,600]]},
  ],
  "P": [
    {"viewport":[0,0],"sizes":[[200,200],[250,250],[300,250],[336,280]]},
    {"viewport":[469,0],"sizes":[[200,200],[250,250],[300,250]]},
    {"viewport":[1024,0],"sizes":[[200,200],[250,250],[300,250],[120,600],[160,600],[300,600]]},
  ],
  "P5_P6": [
    {"viewport":[0,0],"sizes":[[200,200],[250,250],[300,250],[336,280]]},
    {"viewport":[469,0],"sizes":[[200,200],[250,250],[300,250]]},
    {"viewport":[1024,0],"sizes":[[200,200],[250,250],[300,250]]},
  ],
  "InText": [
    {"viewport":[0,0],"sizes":[[300,50],[300,75],[320,80],[320,50],[300,100],[320,100],[200,200],[250,250],[300,250],[320,250],[320,240],[336,280],"fluid"]},
    {"viewport":[469,0],"sizes":[[300,50],[320,50],[468,60],[200,200],[250,250],[300,250],[320,250],[320,240],[336,280],"fluid"]},
    {"viewport":[1024,0],"sizes":[[580,280],[200,200],[250,250],[300,250],[320,250],[320,240],[336,280],"fluid"]},
  ],
  "Billboard_Secondary": [
    {"viewport":[0,0],"sizes":[[320,100],[360,120],[360,100],"fluid"]},
    {"viewport":[1024,0],"sizes":[[728,90],[900,250],"fluid"]},
  ],
  "Citulje": [
    {"viewport":[0,0],"sizes":[[300,250]]},
  ],
};

export function novostiCompatibility() {
  return {schemaVersion:1, enabled:true, keywordSource:'global-binding', duplicateDomIds:'visible-only',
    sendPosition:true, legacyRefreshBucket:true, units:{
      Sticky:{domId:'Adhesion',gamCode:'Sticky',position:'Adhesion'},
      Citulje_P1:{gamPath:'/34670701/citulje.novosti.rs/P1',position:'citulje'}
    }};
}

/** All saved codes remain stable; aliases are only part of the opt-in profile. */
export function novostiFixture({compatibility = true, units = NOVOSTI_UNITS, refresh = true} = {}) {
  const config = {enablePrebid:false, runtimeControls:{sticky:{bottomAdUnitId:units.some(unit=>unit.code==='Sticky')?'Sticky':'',topAdUnitId:''},
    floors:{enabled:false}, currencyConversion:{enabled:false}, output:{cleanComments:true}}};
  if (compatibility) {
    const profile = novostiCompatibility();
    profile.units = Object.fromEntries(Object.entries(profile.units).filter(([code])=>units.some(unit=>unit.code===code)));
    config.runtimeControls.publisherCompatibility = profile;
  }
  const regularRefresh = {enabled:refresh,minSeconds:30,minViewPct:60,exitViewPct:59,
    accumulateViewTime:false,minGapSeconds:30,maxRefreshes:30,requirePreviousViewable:false,checkEveryMs:1000};
  const rules = [{rule_key:'__DEFAULT__',rule_json:JSON.stringify({refresh:regularRefresh,cmpTimeout:8000})},
    {rule_key:'__ATF__',rule_json:JSON.stringify({lazy:{enabled:false,fetchMarginPx:0,renderMarginPx:0}})},
    {rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:500}})},
    ...units.filter(unit => unit.refreshSeconds === 0).map(unit => ({rule_key:unit.code,
      rule_json:JSON.stringify({refresh:{...regularRefresh,enabled:false}})}))];
  return {site:{id:'novosti-compat-fixture',name:'Novosti compatibility fixture',domain:'novosti.rs',gam_path:'/34670701/novosti.rs/'},
    config:{config_json:JSON.stringify(config)},
    units:units.map((unit,index)=>({code:unit.code,type:unit.type,media_type:'banner',enabled:1,size_map_key:unit.map,sort_order:index})),
    bidders:[],overrides:[],maps:Object.entries(NOVOSTI_MAPS).map(([name,rows])=>({name,map_json:JSON.stringify(rows)})),rules};
}

export function novostiExpectedSizes(unit, width, height = 900) {
  const match = [...NOVOSTI_MAPS[unit.map]].sort((a,b)=>b.viewport[0]-a.viewport[0]||b.viewport[1]-a.viewport[1])
    .find(row=>width>=row.viewport[0]&&height>=row.viewport[1]);
  return structuredClone(match?.sizes ?? []);
}
