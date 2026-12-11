import test from 'node:test';
import assert from 'node:assert/strict';
import {descriptor} from '../../.generated/runtime-3341-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-3341/artifact-candidate.mjs';
import {expectedIntegrationKitFiles,buildHtmlIntegration} from '../../shared/integration-kit-v2/build.mjs';
import {escapeHtml} from '../../shared/gam/ad-unit-code.mjs';

const text=new TextDecoder(),core=['README.txt','ads.js','ads.min.js','config.json','div-export.csv','implementation.html','manifest.json','min-height.css','sticky.css'];
const ids=['5.banner<"','constructor'];
function snapshot(format){return {
  site:{id:'managed-artifact',name:'Managed <pilot>',gam_path:'/12345/site/'},
  config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:''},integrationKitFormat:format,keywordGate:{enabled:true,key:'ad_mode',values:['promo'],pauseRefresh:true}}})},
  units:ids.map((code,index)=>({code,type:index?'BTF':'ATF',enabled:1,size_map_key:'map',media_type:'banner'})),
  maps:[{name:'map',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[728,90]]}])}],rules:[],bidders:[],overrides:[],
};}
function csvRows(input){const rows=[],row=[];let field='',quoted=false;for(let i=0;i<input.length;i++){const char=input[i];if(char==='"'){if(quoted&&input[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(!quoted&&(char===','||char==='\n')){row.push(field);field='';if(char==='\n'){rows.push(row.slice());row.length=0;}}else field+=char;}return rows;}

test('all three kits retain the exact candidate contract, literal inventory and format-independent canonical ad programs',async()=>{
  const pin=pinRuntime(descriptor,{allowPreview:true});let first;
  for(const format of ['html','react','both']){
    const saved=snapshot(format),before=JSON.stringify(saved);
    const candidate=await buildArtifactCandidate({snapshot:saved,takeOver:{enabled:false},pin,buildTimestamp:'20261211_000000'});
    assert.equal(JSON.stringify(saved),before,'generation is read-only');
    const manifest=JSON.parse(text.decode(candidate.files['manifest.json'])),config=JSON.parse(text.decode(candidate.files['config.json']));
    assert.equal(manifest.kind,'builtin-runtime-candidate');assert.equal(manifest.completeRelease,false);assert.equal(manifest.configHash,await digest(saved));
    assert.equal(manifest.integrationKitFormat,format);assert.equal(config.integrationKitFormat,format);assert.equal(config.options.enablePrebid,false);assert.equal(config.prebidBuild,null);assert.equal(manifest.prebidBuild,null);
    assert.deepEqual(config.runtime,pin);assert.deepEqual(manifest.runtime,pin);assert.ok(Array.isArray(manifest.warnings));
    assert.deepEqual(Object.keys(candidate.files).sort(),[...core,'gam-reporting.json',...expectedIntegrationKitFiles(format)].sort());
    assert.deepEqual(Object.keys(manifest.files).sort(),Object.keys(candidate.files).filter(name=>name!=='manifest.json').sort());
    for(const [name,entry]of Object.entries(manifest.files)){assert.equal(entry.byteSize,candidate.files[name].byteLength);assert.equal(entry.sha256,await sha256(candidate.files[name]));}
    const html=text.decode(candidate.files['implementation.html']);for(const id of ids)assert.ok(html.includes(`id="${escapeHtml(id)}"`));
    assert.ok(html.includes("./integration/shared/ad-runtime-loader.js"));assert.ok(html.includes('signalsReady'));assert.equal(html,buildHtmlIntegration({units:ids.map(id=>({id})),siteName:saved.site.name,loaderImport:'./integration/shared/ad-runtime-loader.js',runtimeUrl:'./ads.js',stylesheetUrl:'./min-height.css'}));assert.ok(html.includes('updatePublisherAdSignals'));
    assert.deepEqual(csvRows(text.decode(candidate.files['div-export.csv'])).slice(1).map(row=>row[0]),ids);
    assert.deepEqual(config.managedDisplay.units.map(unit=>unit.id),ids);
    assert.doesNotMatch(text.decode(candidate.files['ads.js']),/tessera/i);
    if(first){assert.deepEqual(candidate.files['ads.js'],first['ads.js']);assert.deepEqual(candidate.files['ads.min.js'],first['ads.min.js']);}
    else first=candidate.files;
  }
});
test('publisher-provided names containing the former brand are data, not owned public branding',async()=>{
  const saved=snapshot('html');saved.site.name='Tessera Publisher';saved.site.gam_path='/12345/Tessera-Publisher/';saved.units[0].code='Tessera.banner';
  const candidate=await buildArtifactCandidate({snapshot:saved,takeOver:{enabled:false},pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_000000'});
  const config=JSON.parse(text.decode(candidate.files['config.json']));assert.equal(config.managedDisplay.gamPath,saved.site.gam_path);assert.equal(config.managedDisplay.units[0].id,'Tessera.banner');assert.ok(text.decode(candidate.files['implementation.html']).includes('Tessera Publisher'));
  assert.equal(csvRows(text.decode(candidate.files['div-export.csv']))[1][0],'Tessera.banner');assert.ok(text.decode(candidate.files['ads.js']).includes('/12345/Tessera-Publisher/'));
});

test('root HTML uses the exact early bridge shared with the corrected nested kit',async()=>{
  const candidate=await buildArtifactCandidate({snapshot:snapshot('both'),takeOver:{enabled:false},pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_000000'});
  const root=text.decode(candidate.files['implementation.html']),nested=text.decode(candidate.files['integration/html/index.html']);
  assert(root.indexOf('updatePublisherAdSignals')<root.indexOf('type=\"module\"'));assert(nested.indexOf('updatePublisherAdSignals')<nested.indexOf('type=\"module\"'));
  const css=text.decode(candidate.files['min-height.css']);assert(css.includes('[data-ad-position='));assert(css.includes('min-height:250px'));
});
