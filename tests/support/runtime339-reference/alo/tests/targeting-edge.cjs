const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const base=process.argv[2]||'compat';
const report=[];
for(const file of ['ads.js','ads.min.js']){
 const raw=readFileSync(join(base,file),'utf8');
 const body = raw.slice(raw.indexOf('function keywords()'),raw.indexOf('function visible(node',raw.indexOf('function keywords()'))) + raw.slice(raw.indexOf('function bucket(count)'),raw.indexOf('function close(code)',raw.indexOf('function bucket(count)')));
 const funcs=Function('win','adsKeywords','settings',body+';return {bucket,keywords}')({location:{search:''}},null,{enabled:true,keywordSource:'global-binding'});
 const buckets=['initial','1','2','3','4_5','4_5',...Array(5).fill('6_10'),...Array(10).fill('11_20'),'21_plus','21_plus'];
 buckets.forEach((b,i)=>assert.equal(funcs.bucket(i),b));
 const tests=[
  [null,null,'',{}],
  [{ads_lazy:1,ads_viewability:0,ads_debug:'1'},null,'?adsDebug=1',{}],
  [undefined,{tags:'  Sport, ,Fudbal  '},'',{articleTags:['Sport','Fudbal']}],
  [{articleTags:null, tags:[1,' Politics ',false]},null,'',{articleTags:['1','Politics','false']}],
  [{articleTags:[],tags:['ignored']},null,'',{}],
  [{articleId:[1,2],category:'ok',foo:'no',hb_x:1,position:'other'},null,'',{articleId:'1,2',category:'ok'}],
  [{pageType:'article',tags:['','  ']}, {pageType:'home'},'?adDebug=yes',{pageType:'article'}],
  [{articleTags:['A,B','C']},null,'?wrapperDebug',{articleTags:['A,B','C']}],
  [null,null,'?adsDebug=0&adDebug=1',{}],
  [{articleId:123},null,'?adsDebug=true&ads_lazy=0px&ads_viewability=0',{articleId:'123'}]
 ];
 for (const [ads,backup,param,expected] of tests) {
  const method=Function('win','adsKeywords','settings',body+';return keywords()');
  const kv=method({adsKeywords:backup,location:{search:param}},ads,{enabled:true,keywordSource:'global-binding'});
  assert.deepEqual({...kv},expected);
 }
 report.push({file,sha256:createHash('sha256').update(raw).digest('hex'),bucketCases:buckets.length,keywordCases:tests.length,status:'passed'});
}
console.log(JSON.stringify(report,null,2));
