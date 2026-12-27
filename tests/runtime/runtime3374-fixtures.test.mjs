import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {qualificationSnapshots} from '../support/runtime3374-package-fixtures.mjs';
test('qualification targets exercise separate identities and both integration modes',()=>{
  const cases=qualificationSnapshots();assert.equal(cases.length,4);
  assert.equal(new Set(cases.map(c=>c.snapshot.site.domain)).size,4,'Isolated D1 site domains must be unique');
  for(const c of cases.filter(c=>c.name!=='nportal')){
    assert.notEqual(c.snapshot.site.domain,'novosti.rs');assert.notEqual(c.snapshot.site.gam_path,'/34670701/novosti.rs/');
    assert.equal(c.snapshot.units.length,2);assert.equal(c.snapshot.maps.length,1);
    const saved=JSON.parse(c.snapshot.config.config_json);assert.equal(saved.enablePrebid,false);
    assert.equal(saved.runtimeControls.publisherCompatibility.enabled,c.mode==='publisher-integration');
    if(c.mode==='publisher-integration'){assert.notEqual(c.dom,c.code);assert.ok(!c.path.endsWith('/'+c.dom));}
  }
  assert.notEqual(cases[1].path,cases[3].path);assert.notEqual(cases[1].snapshot.site.domain,cases[3].snapshot.site.domain);
});
test('Nportal target preserves12units5maps4ATF8BTF and special1x1/no-refresh',()=>{
  const s=qualificationSnapshots()[0].snapshot;assert.equal(s.site.id,'nportal-novosti-rs');assert.equal(s.units.length,12);assert.equal(s.maps.length,5);
  assert.equal(s.units.filter(u=>u.type==='ATF').length,4);assert.equal(s.units.filter(u=>u.type==='BTF').length,8);
  const rows=s.maps.flatMap(m=>JSON.parse(m.map_json));assert.equal(rows.length,16);assert.equal(rows.reduce((n,row)=>n+row.sizes.length,0),130);
  for(const m of s.maps)for(const row of JSON.parse(m.map_json))assert.equal(row.sizes.some(size=>size[0]===1&&size[1]===1),m.name==='In_Text_2');
  const rule=s.rules.find(r=>r.rule_key==='In_Text_2');assert.equal(JSON.parse(rule.rule_json).refresh.enabled,false);
  assert.equal(JSON.parse(s.rules.find(r=>r.rule_key==='__BTF__').rule_json).lazy.fetchMarginPx,350);
});
test('suppliedQA scripts and baseline bytes are preserved unchanged',()=>{
  const base=new URL('../support/runtime3374-reference/',import.meta.url),p=JSON.parse(readFileSync(new URL('provenance.json',base),'utf8'));
  assert.equal(Object.keys(p.unmodifiedFiles).length,11);
  for(const[name,sha]of Object.entries(p.unmodifiedFiles))assert.equal(createHash('sha256').update(readFileSync(new URL(name,base))).digest('hex'),sha,name);
});
