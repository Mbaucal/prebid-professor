// The real authenticated MAIN entry point on in-memory SQLite and a private fake bucket.
import {mainAbFixture} from './ab-tests-main-fixture.mjs';

export async function revenueFixture() {
  const h=await mainAbFixture({seed:false}),db=h.f.sqlite;
  const stored=(site='alpha-site')=>JSON.parse(db.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(site).config_json);
  for(const site of ['alpha-site','beta-site']){
    const config={siteId:site,enablePrebid:false,unrelated:{nested:['keep']},
      builtinRuntimeSelection:{runtime:{runtimeVersion:'3.39.0'}},runtimeControls:{sticky:{bottomAdUnitId:'Footer'},keywordGate:{enabled:false}}};
    db.prepare("INSERT INTO publishers(id,name,domain,gam_path,status,current_version,current_release_id) VALUES(?,?,?,?, 'live','current','live-package')")
      .run(site,site,site+'.example.invalid','/999/'+site+'/');
    db.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)').run(site+'-config',site,JSON.stringify(config));
    for(const code of ['Article','Billboard','Disabled','Footer']){
      db.prepare('INSERT INTO ad_units(id,publisher_id,code,type,enabled) VALUES(?,?,?,?,?)')
        .run(site+code,site,code,code==='Billboard'?'ATF':'BTF',code==='Disabled'?0:1);
    }
    for(const [key,lazy] of Object.entries({__DEFAULT__:{enabled:true,renderMarginPx:200},__ATF__:{enabled:false},Article:{renderMarginPx:350}})){
      db.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').run(site+key,site,key,JSON.stringify({lazy}));
    }
  }
  return {...h,db,stored};
}
