// Offline checks. Usage: node test_tags.cjs release compat [--branding]
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const [release,compat,option] = process.argv.slice(2);
assert.ok(!option || option==='--branding');
const branding = option === '--branding';
const report=[];
const examples = [
 [{articleTags:[' Ekonomija ', '', 'BIZ,vesti','računi']}, null,['Ekonomija','BIZ,vesti','računi']],
 [{articleTags:' Banke, , Štednja ,'}, null,['Banke','Štednja']],
 [{articleTags:null,tags:' A,,B  '},null,['A','B']],
 [{tags:[' A,B ',0,false]},null,['A,B','0','false']],
 [{articleTags:[],tags:'ignored'},null,undefined],
 [{articleTags:'',tags:'ignored'},null,undefined],
 [{articleTags:'  ',tags:'ignored'},null,undefined],
 [{articleTags:[1,2,2,3],tags:['wrong']},null,['1','2','2','3']],
 [undefined,{tags:'  Sport, Fudbal '},['Sport','Fudbal']],
 [{articleTags:0,tags:'wrong'},null,['0']],
 [{articleTags:'Privreda',tags:'wrong'},{articleTags:'ignored'},['Privreda']],
 [{articleTags:[' X ',' Y '],articleId:[1,2],category:'Svet',subcategory:'Biz',pageType:'article',other:'kept'},null,['X','Y']],
 [{articleTags:[' x ',null,false,0,'']},null,['x','null','false','0']],
 [{tags:undefined},null,undefined],
 [{},null,undefined],
 [null,null,undefined],
 [{ads_debug:1,ads_lazy:'300',ads_viewability:70,adsDebug:'true',hb_bidder:'skip',tag:'other'},null,undefined],
 [{category:['Bizportal'],ads_debug:1,ads_viewability:100,ads_lazy:'500px',articleTags:' X ,  Y ',articleId:123,position:'wrong',adTest:'skip'},null,['X','Y']],
 [{tags:'  Srbija, , tržište',ads_lazy:1,ads_debug:true,ads_viewability:0},null,['Srbija','tržište']],
 [{articleId:[1,2],category:'Vesti',subcategory:['Ekonomija','Berza'],pageType:'article',other:'drop'},null,undefined]
];
function parse(path,file,withBranding=false){
 const raw=readFileSync(join(path,file),'utf8');
 let restored = raw;
 if(withBranding){
    let fixed = '(right <= left && (positive || !enabled || (id !== "Branding_Left" && id !== "Branding_Right") || r.width !== 0 || parent !== node.parentElement || s.position !== "fixed" || s.overflowX !== "hidden" || parent.clientWidth !== 0 || !proof(parent).ok || (p.height <= 0 && !proof(parent, ["height", "block-size", "max-height", "max-block-size"]).ok))) || clipRight < clipLeft || r.width > 0 && clipRight <= clipLeft';
    let previous = 'right <= left || clipRight < clipLeft || r.width > 0 && clipRight <= clipLeft';
    const fmt = x => file==='ads.js'? x : x.replace(/\s+/g,'');
    assert.equal(raw.split(fmt(fixed)).length,2);
    restored = raw.replace(fmt(fixed),fmt(previous));
 }
 const i=restored.indexOf('function keywords()'), j=restored.indexOf('function visible(node',i);
 assert.ok(i>0&&j>i);
 return {
    digest:createHash('sha256').update(raw).digest('hex'),
    before:restored.slice(0,i),after:restored.slice(j),
    read:Function('adsKeywords','win','settings',restored.slice(i,j)+';return keywords();')
 };
}
for(const name of ['ads.js','ads.min.js']){
 const native=parse(release,name),edited=parse(compat,name,branding);
 assert.ok(edited.before===native.before && edited.after===native.after,'Unexpected change outside the specified patches');
 let matchingNative=0;
 for(const [source,fallback,expected] of examples){
    const settings={enabled:true,keywordSource:'global-binding'};
    for(const obj of [source,fallback]){
       if(!obj)continue;
       for(const value of Object.values(obj))if(Array.isArray(value))Object.freeze(value);
       Object.freeze(obj);
    }
    const page=Object.freeze({adsKeywords:fallback});
    const a={...native.read(source,page,settings)},b={...edited.read(source,page,settings)};
    assert.deepEqual(b.articleTags,expected);
    assert.equal('tags' in b,false);
    if(JSON.stringify(a.articleTags)===JSON.stringify(expected)&&!('tags'in a))matchingNative++;
    delete b.articleTags;
    const allowed=Object.fromEntries(Object.entries(a).filter(([k])=>['category','subcategory','pageType','articleId'].includes(k)));
    assert.deepEqual(b,allowed);
 }
 report.push({file:name,sha256:edited.digest,cases:examples.length,passed:examples.length,nativeMatchingWithNoSeparateTags:matchingNative,onlyExpectedChanges:true,branding});
}
console.log(JSON.stringify(report,null,2));
