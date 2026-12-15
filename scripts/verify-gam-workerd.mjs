/** Real compiled TEST or production Worker and native workerd fetch; all Google responses stay local.
 * Fresh synthetic credentials exist only in memory. No remote account or inventory is touched.
 */
import assert from 'node:assert/strict';
import {generateKeyPairSync, randomBytes, verify} from 'node:crypto';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Miniflare} from './local-miniflare.mjs';
import {soapTrafficFixture} from '../tests/gam/soap-traffic-fixture.mjs';
import {prebidPlan} from '../tests/gam/traffic-fixture.mjs';
import {reportingSetup} from '../shared/gam/reporting-catalog.mjs';
const traffic=soapTrafficFixture();let trafficMode=false;

const compiled = process.argv[2] || '.generated/gam-worker-dry-run';
const production = process.argv[3] === 'production';
const names = (await readdir(compiled)).filter(name => /\.(mjs|js)$/.test(name));
assert.equal(names.length, 1, 'One Wrangler-compiled Worker is required');
const script = await readFile(join(compiled, names[0]), 'utf8');
const config = JSON.parse(await readFile(production ? 'wrangler.jsonc' : 'ops/runtime-test/wrangler.active.jsonc', 'utf8'));
assert.equal(config.name, production ? 'prebid-professor' : 'prebid-professor-test');
const origin = production ? 'https://prebid-professor.mbaucal.workers.dev' : config.vars.TEST_PUBLIC_ORIGIN;
const apiPath = production ? '/api/integrations/gam' : '/test-api/integrations/gam';
const directory = await mkdtemp(join(tmpdir(), 'tessera-gam-workerd-'));
const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength:2048});
const credentials = {type:'service_account', client_email:'fixture@fixture.iam.gserviceaccount.com',
  private_key:privateKey.export({type:'pkcs8', format:'pem'}), token_uri:'https://unexpected.invalid/token'};
const authPrefix = production ? '' : 'TEST_';
const bindings = {...config.vars, [authPrefix+'ADMIN_EMAIL']:'fixture@example.invalid',
  [authPrefix+'ADMIN_PASSWORD']:randomBytes(24).toString('base64url'),
  [authPrefix+'SESSION_SECRET']:randomBytes(48).toString('base64url'),
  GAM_CREDENTIALS_KEY:randomBytes(48).toString('base64url')};
const events = [], checks = [], failures = [];
const token = 'synthetic-oauth-access-token';
const safeMarker = 'SYNTHETIC_UPSTREAM_DETAIL_MUST_STAY_PRIVATE';
let mode = 'success', cookie = '', mf, failCapacity = false, rejectedCapacity = 0, loseReportingCreate = false, loseReportingUpdate = false;
const checked = (name, condition = true) => { assert(condition, name); checks.push(name); };
const soap = (operation, value) => new Response(`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${operation}Response><rval>${value}</rval></${operation}Response></soap:Body></soap:Envelope>`, {headers:{'content-type':'text/xml'}});
async function outbound(request) {
  try {
    const url = new URL(request.url);
    events.push({host:url.hostname, path:url.pathname, method:request.method, mode});
    assert.equal(request.method, 'POST');
    // The Node outbound bridge reconstructs Request metadata; verify redirect
    // refusal by the observable 307 response and absence of a second destination.
    if (request.url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(await request.text());
      assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const [header, payload, signature] = form.get('assertion').split('.');
      assert(verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url')));
      const claims = JSON.parse(Buffer.from(payload, 'base64url'));
      assert.equal(claims.iss, credentials.client_email);
      assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
      assert.equal(claims.exp - claims.iat, 3600);
      if (mode === 'oauth-redirect') return new Response(null, {status:307, headers:{location:'https://unexpected.invalid/capture'}});
      if (mode === 'oauth-rejected') return Response.json({error:'invalid_grant', error_description:safeMarker}, {status:400});
      return Response.json({access_token:token});
    }
    assert.equal(url.hostname, 'ads.google.com');
    assert.equal(request.headers.get('authorization'), `Bearer ${token}`);
    const body = await request.text();
    if (mode === 'soap-redirect') return new Response(null, {status:307, headers:{location:'https://unexpected.invalid/capture'}});
    if (mode === 'soap-rejected') return new Response(`<Envelope><Body><Fault><detail><ApiExceptionFault><errors><reason>PERMISSION_DENIED</reason><trigger>${safeMarker}</trigger></errors></ApiExceptionFault></detail></Fault></Body></Envelope>`, {status:500});
    if (url.pathname.endsWith('/NetworkService')) {
      assert(body.includes('<getCurrentNetwork '));
      return soap('getCurrentNetwork', '<networkCode>123456</networkCode><displayName>Synthetic GAM</displayName><effectiveRootAdUnitId>1</effectiveRootAdUnitId><currencyCode>EUR</currencyCode><timeZone>Europe/Belgrade</timeZone>');
    }
    if (trafficMode && failCapacity && url.pathname.endsWith('/LineItemService') && /LIMIT 1 OFFSET 0/.test(body)) {
      rejectedCapacity++;
      return new Response('<Envelope><Body><Fault><detail><ApiExceptionFault><errors><reason>UNPARSABLE</reason></errors></ApiExceptionFault></detail></Fault></Body></Envelope>', {status:500});
    }
    if(trafficMode){
      if(loseReportingUpdate&&body.includes('<updateCustomTargetingKeys ')){
        loseReportingUpdate=false;
        await traffic.respond(body,url.pathname);
        return new Response('Synthetic response lost after the update committed',{status:502,headers:{'content-type':'text/xml'}});
      }
      if(loseReportingCreate&&body.includes('<createCustomTargetingKeys ')){
        loseReportingCreate=false;
        await traffic.respond(body,url.pathname);
        return new Response('Synthetic response lost after the create committed',{status:502,headers:{'content-type':'text/xml'}});
      }
      return await traffic.respond(body,url.pathname);
    }
    assert(url.pathname.endsWith('/InventoryService'));
    assert(body.includes('<getAdUnitsByStatement '));
    assert(!body.includes('createAdUnits'));
    if (body.includes('WHERE id = 1 ')) return soap('getAdUnitsByStatement', '<totalResultSetSize>1</totalResultSetSize><results><id>1</id><name>Root</name><adUnitCode>root</adUnitCode><status>ACTIVE</status></results>');
    assert(body.includes('WHERE parentId = 1 '));
    return soap('getAdUnitsByStatement', '<totalResultSetSize>0</totalResultSetSize>');
  } catch (error) {
    failures.push({name:error.name, message:error.message});
    return new Response('Synthetic outbound verification failed', {status:500});
  }
}
async function call(path, body) {
  const response = await mf.dispatchFetch(origin + apiPath + path, {
    method:body ? 'POST' : 'GET', headers:{cookie, origin, 'content-type':'application/json'},
    body:body ? JSON.stringify(body) : undefined,
  });
  return {status:response.status, data:await response.json()};
}
const connect = () => call('/connect', {networkCode:'123456', credentials});
try {
  mf = new Miniflare({modules:true, script, compatibilityDate:config.compatibility_date,
    compatibilityFlags:config.compatibility_flags || [],
    cf:false, host:'127.0.0.1', port:0, resourcePersistencePath:directory, bindings,
    d1Databases:{DB:'local-gam-database'}, r2Buckets:{BUILDS:'local-gam-files'}, outboundService:outbound});
  checked('GAM status requires the application login', (await call('/status')).status === 401);
  const login = await mf.dispatchFetch(origin + '/api/auth/login', {method:'POST', redirect:'manual',
    headers:{origin, 'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({email:bindings[authPrefix+'ADMIN_EMAIL'], password:bindings[authPrefix+'ADMIN_PASSWORD']}).toString()});
  assert.equal(login.status, 303);
  cookie = login.headers.get('set-cookie').split(';')[0];
  const status = await call('/status');
  checked('Authenticated status reports a configured empty connection store', status.status === 200 && status.data.configured && status.data.connections.length === 0);
  const catalogEvents=events.length;
  const catalogResponse=await call('/key-values/catalog');
  assert.equal(catalogResponse.status,200,JSON.stringify(catalogResponse.data));
  assert.equal(catalogResponse.data.keys.length,15);
  assert.equal(catalogResponse.data.keys.reduce((sum,key)=>sum+key.values.length,0),286);
  const policy = catalogResponse.data.keys.find(key => key.key === 'refresh_policy');
  assert.deepEqual(policy.values, [...policy.defaultValues, 'user_action']);
  assert.equal(policy.defaultValues.includes('user_action'), false);
  assert.equal(catalogResponse.data.keys.filter(key => key.defaultSelected !== false)
    .reduce((sum, key) => sum + (key.defaultValues ?? key.values).length, 0), 283);
  assert.equal(catalogResponse.data.keys.find(key=>key.key==='aq_page_request')?.defaultSelected,false);
  checked('Compiled authenticated Key-values catalog needs no connection or Google read',events.length===catalogEvents);
  const crossOrigin = await mf.dispatchFetch(origin + apiPath + '/connect', {method:'POST',
    headers:{cookie, origin:'https://unexpected.invalid', 'content-type':'application/json'}, body:'{}'});
  checked('Cross-origin connection is rejected before Google or storage access', crossOrigin.status === 403 && events.length === 0);

  const connected = await connect();
  assert.equal(failures.length, 0, JSON.stringify(failures));
  assert.equal(connected.status, 201, connected.data.error);
  checked('Native Worker fetch completes OAuth and GAM network verification', connected.data.connection.networkCode === '123456');
  checked('Connection response excludes credentials', !('sealed' in connected.data.connection) && !JSON.stringify(connected).includes('PRIVATE KEY'));
  const bucket = await mf.getR2Bucket('BUILDS');
  const stored = await (await bucket.get('api-integrations/gam/v1/connections/123456.json')).text();
  checked('Real local R2 stores only encrypted private-key material', !stored.includes('PRIVATE KEY') && Boolean(JSON.parse(stored).sealed));
  const parents = await call('/parents?network=123456');
  assert.equal(parents.status, 200, parents.data.error);
  checked('Stored credential decrypts and native class-backed SOAP fetch reads inventory', parents.data.parent.id === '1' && parents.data.units.length === 0);

  trafficMode=true;
  const users=await call('/line-items/lookups?network=123456&kind=user');
  assert.equal(users.status,200,JSON.stringify(users.data));
  checked('Trafficker lookup uses supported status PQL and excludes inactive users',users.data.items.length===1&&users.data.items[0].id==='30');
  const defaults=await call('/line-items/defaults?network=123456');
  assert.equal(defaults.status,200,JSON.stringify(defaults.data));
  checked('Native SOAP resolves script placement and trafficker by exact name/email without writes', defaults.data.issues.length===0&&defaults.data.draft.order.traffickerId==='30'&&defaults.data.draft.inventory.ids[0]==='40'&&traffic.calls.length===0);
  async function trafficJob(plan,{exerciseLostUpdate=false}={}){
    let r=await call('/line-items/preview',plan);assert.equal(r.status,201,JSON.stringify(r.data));let j=r.data;
    while(j.status==='reviewing'){r=await call(`/line-items/jobs/${j.id}/review`,{cursor:j.cursor});assert.equal(r.status,200,JSON.stringify(r.data));j=r.data;}
    assert.equal(j.conflictCount,0,JSON.stringify(j.conflicts));
    r=await call(`/line-items/jobs/${j.id}/start`,{confirm:true,confirmNetwork:'123456'});assert.equal(r.status,200,JSON.stringify(r.data));j=r.data;
    let recoveredUpdate=false;
    if(exerciseLostUpdate)loseReportingUpdate=true;
    for(let i=0;j.status==='creating'&&i<100;i++){
      r=await call(`/line-items/jobs/${j.id}/step`,{cursor:j.cursor});assert.equal(r.status,200,JSON.stringify(r.data));j=r.data;
      if(exerciseLostUpdate&&j.awaitingCheck){
        assert.equal(loseReportingUpdate,false);assert.equal(recoveredUpdate,false);
        const committedWrites=traffic.calls.length;
        const repeated=await call(`/line-items/jobs/${j.id}/step`,{cursor:j.cursor});
        assert.equal(repeated.status,200);assert.equal(repeated.data.awaitingCheck,true);
        assert.equal(traffic.calls.length,committedWrites);
        const reconciled=await call(`/line-items/jobs/${j.id}/check`,{cursor:j.cursor});
        assert.equal(reconciled.status,200,JSON.stringify(reconciled.data));j=reconciled.data;
        assert.equal(j.awaitingCheck,false);assert.equal(traffic.calls.length,committedWrites);
        recoveredUpdate=true;
      }
      assert.equal(j.error,'',JSON.stringify(j));
    }
    if(exerciseLostUpdate)assert.equal(recoveredUpdate,true);
    assert.equal(j.status,'completed');return j;
  }
  const unselectedKey={id:'9000001',name:'geo_country',displayName:'Operator country label',type:'PREDEFINED',status:'ACTIVE',reportableType:'OFF'};
  const selectedKey={id:'9000002',name:'aq_bid_origin',displayName:'Operator bid origin label',type:'PREDEFINED',status:'ACTIVE',reportableType:'OFF'};
  traffic.db.key.push(unselectedKey,selectedKey);
  const unselectedBefore=structuredClone(unselectedKey),selectedBefore=structuredClone(selectedKey),adObjectsBefore=structuredClone({orders:traffic.db.order,lineItems:traffic.db.lineItem,creatives:traffic.db.creative,links:traffic.db.association});
  const subsetPlan={mode:'reporting',networkCode:'123456',reportingWritePolicy:'add_only',reportingSelection:[{key:'aq_bid_origin',values:['cached']},{key:'aq_first_request',values:[]}]};
  const beforeSubset=traffic.calls.length;
  let subsetResponse=await call('/line-items/preview',subsetPlan);
  assert.equal(subsetResponse.status,201,JSON.stringify(subsetResponse.data));
  let subsetJob=subsetResponse.data;
  while(subsetJob.status==='reviewing'){
    subsetResponse=await call(`/line-items/jobs/${subsetJob.id}/review`,{cursor:subsetJob.cursor});
    assert.equal(subsetResponse.status,200,JSON.stringify(subsetResponse.data));subsetJob=subsetResponse.data;
  }
  assert.equal(subsetJob.canStart,true,JSON.stringify(subsetJob));
  assert.equal(subsetJob.reporting.keyCount,2);assert.equal(subsetJob.reporting.valueCount,1);
  assert.equal(subsetJob.reporting.writePolicy,'add_only');
  assert.equal(subsetJob.counts.key.update,0);assert.equal(subsetJob.counts.key.done,1);assert.equal(subsetJob.counts.key.new,1);
  assert.equal(traffic.calls.length,beforeSubset);assert.deepEqual(selectedKey,selectedBefore);
  checked('Compiled subset preview selects exactly two keys and one value without writing');
  subsetResponse=await call(`/line-items/jobs/${subsetJob.id}/start`,{confirm:true,confirmNetwork:'123456'});
  assert.equal(subsetResponse.status,200,JSON.stringify(subsetResponse.data));subsetJob=subsetResponse.data;
  assert.equal(subsetJob.status,'creating');loseReportingCreate=true;
  subsetResponse=await call(`/line-items/jobs/${subsetJob.id}/step`,{cursor:subsetJob.cursor});
  assert.equal(subsetResponse.status,200,JSON.stringify(subsetResponse.data));subsetJob=subsetResponse.data;
  assert.equal(subsetJob.status,'creating');assert.equal(subsetJob.awaitingCheck,true);
  assert.deepEqual(selectedKey,selectedBefore);
  const uncertainCalls=traffic.calls.length;
  subsetResponse=await call(`/line-items/jobs/${subsetJob.id}/step`,{cursor:subsetJob.cursor});
  assert.equal(subsetResponse.status,200,JSON.stringify(subsetResponse.data));subsetJob=subsetResponse.data;
  assert.equal(traffic.calls.length,uncertainCalls);assert.equal(subsetJob.awaitingCheck,true);
  subsetResponse=await call(`/line-items/jobs/${subsetJob.id}/check`,{cursor:subsetJob.cursor});
  assert.equal(subsetResponse.status,200,JSON.stringify(subsetResponse.data));subsetJob=subsetResponse.data;
  assert.equal(subsetJob.awaitingCheck,false);assert.equal(traffic.calls.length,uncertainCalls);
  checked('Compiled add-only create uncertainty reconciles without a second create or any existing-key update');
  for(let i=0;subsetJob.status==='creating'&&i<30;i++){
    subsetResponse=await call(`/line-items/jobs/${subsetJob.id}/step`,{cursor:subsetJob.cursor});
    assert.equal(subsetResponse.status,200,JSON.stringify(subsetResponse.data));subsetJob=subsetResponse.data;
    assert.equal(subsetJob.error,'',JSON.stringify(subsetJob));
  }
  assert.equal(subsetJob.status,'completed');
  const subsetResults=subsetJob.reporting.results;
  assert.equal(subsetResults.length,2);
  assert.equal(subsetResults.find(row=>row.key==='aq_bid_origin').outcome,'existing');
  assert.equal(subsetResults.find(row=>row.key==='aq_bid_origin').reportableType,'OFF');
  assert.equal(subsetResults.find(row=>row.key==='aq_first_request').outcome,'existing');
  assert.equal(subsetResults.find(row=>row.key==='aq_first_request').reconciled,true);
  assert.deepEqual(subsetResults.find(row=>row.key==='aq_first_request').values,[]);
  assert.equal(subsetResults.find(row=>row.key==='aq_bid_origin').values[0].name,'cached');
  assert.equal(subsetResults.find(row=>row.key==='aq_bid_origin').values[0].outcome,'created');
  assert(subsetResults.every(row=>/^[1-9][0-9]*$/.test(row.id)));
  assert.deepEqual(unselectedKey,unselectedBefore);
  assert.deepEqual(selectedKey,selectedBefore);
  assert.deepEqual({orders:traffic.db.order,lineItems:traffic.db.lineItem,creatives:traffic.db.creative,links:traffic.db.association},adObjectsBefore);
  assert(traffic.calls.slice(beforeSubset).every(write=>write.kind==='key'||write.kind==='value'));
  assert(traffic.calls.slice(beforeSubset).every(write=>write.operation!=='update'));
  checked('Compiled add-only subset preserves selected OFF metadata, unselected keys and ad objects while adding one value');
  const reopenedSubset=await call(`/line-items/jobs/${subsetJob.id}`);
  assert.equal(reopenedSubset.status,200);assert.deepEqual(reopenedSubset.data.reporting.results,subsetResults);
  const afterSubset=traffic.calls.length;
  const subsetReplay=await trafficJob(subsetPlan);
  assert.equal(traffic.calls.length,afterSubset);
  assert(subsetReplay.reporting.results.every(row=>row.outcome==='existing'));
  checked('Compiled saved subset results survive reopening and a new identical preparation sends no writes');
  const beforeInvalidSelection=events.length;
  assert.equal((await call('/line-items/preview',{...subsetPlan,reportingSelection:[]})).status,422);
  assert.equal((await call('/line-items/preview',{...subsetPlan,reportingSelection:[{key:'aq_bid_origin',values:['not-a-bid-origin']}]})).status,422);
  checked('Compiled invalid selections are rejected before Google access',events.length===beforeInvalidSelection);
  const beforeAdSetup=traffic.calls.length;
  const prebid=await trafficJob({...defaults.data.draft,ranges:[{from:'0.01',to:'0.03',step:'0.01'}],creative:{...defaults.data.draft.creative,copies:2}},{exerciseLostUpdate:true});
  const adUpdates=traffic.calls.slice(beforeAdSetup).filter(write=>write.operation==='update').flatMap(write=>write.payloads);
  assert.deepEqual(new Set(adUpdates.map(key=>key.id)),new Set([selectedKey.id,unselectedKey.id]));
  assert.equal(adUpdates.length,2);
  assert.deepEqual(selectedKey,{...selectedBefore,reportableType:'ON'});
  assert.deepEqual(unselectedKey,{...unselectedBefore,reportableType:'ON'});
  checked('Compiled ordinary ad plans retain their existing reviewed metadata-update contract');
  checked('Compiled ordinary ad lost-update response requires read-only reconciliation and never repeats the committed update');
  checked('Native SOAP creates advertiser, order, hb_pb values, CPM-named creatives, priced line items and size-override links',prebid.counts.lineItem.created===3&&prebid.counts.creative.created===6&&prebid.counts.association.created===6);
  const catalog=reportingSetup();
  for(const spec of catalog.keys){
    const keys=traffic.db.key.filter(key=>key.name.toLowerCase()===spec.key.toLowerCase());
    assert.equal(keys.length,1,spec.key);assert.equal(keys[0].reportableType,'ON');
    assert.equal(keys[0].type,spec.type);
    const values=traffic.db.value.filter(value=>String(value.customTargetingKeyId)===keys[0].id);
    assert.deepEqual(new Set(values.map(value=>value.name)),new Set(spec.values),spec.key);
    assert(values.every(value=>value.matchType==='EXACT'));
  }
  const priceKey=traffic.db.key.find(key=>key.name==='hb_pb');
  assert(traffic.db.lineItem.every(item=>{
    const children=[].concat(item.targeting.customTargeting.children);
    return children.length===1&&String(children[0].keyId)===priceKey.id;
  }));
  checked('Compiled ad setup provisions all fourteen reporting keys and 283 known values without adding line-item criteria');
  const count=traffic.calls.length;
  await trafficJob({...defaults.data.draft,ranges:[{from:'0.01',to:'0.03',step:'0.01'}],creative:{...defaults.data.draft.creative,copies:2}});
  checked('Native SOAP replay reuses matching entities without new writes',traffic.calls.length===count);
  const single=await trafficJob({...prebidPlan(),mode:'single',name:'Native Standard',lineItemType:'STANDARD',rate:'2.50',costType:'CPM',goal:100000,end:'2099-01-01T12:00',creative:{mode:'none'}});
  checked('Native SOAP ordinary Standard line item preserves goal and end date',single.counts.lineItem.created===1&&single.counts.creative.total===0);
  const retryPlan = {...prebidPlan(),mode:'single',name:'Native capacity recovery',lineItemType:'PRICE_PRIORITY',rate:'1.00',costType:'CPM',creative:{mode:'none'}};
  const createsBeforeRecovery = traffic.calls.length;
  failCapacity = true;
  let reviewResult = await call('/line-items/preview', retryPlan);
  assert.equal(reviewResult.status,201,JSON.stringify(reviewResult.data));
  let retryJob = reviewResult.data;
  for (let step=0;retryJob.status === 'reviewing' && !retryJob.error && step<30;step++) {
    reviewResult = await call(`/line-items/jobs/${retryJob.id}/review`,{cursor:retryJob.cursor});
    assert.equal(reviewResult.status,200,JSON.stringify(reviewResult.data));
    retryJob = reviewResult.data;
  }
  assert.equal(rejectedCapacity,1);
  assert.equal(retryJob.conflictCount,0);
  assert.equal(retryJob.unverifiedCount,1);
  assert.equal(retryJob.canStart,false);
  assert(retryJob.verificationIssues.some(issue => issue.message.includes('UNPARSABLE')));
  const rejectedStart = await call(`/line-items/jobs/${retryJob.id}/start`,{confirm:true,confirmNetwork:'123456'});
  assert.equal(rejectedStart.status,409);
  checked('Compiled native capacity rejection remains unverified and blocks creation without a false conflict',traffic.calls.length === createsBeforeRecovery);
  const retryId = retryJob.id;
  failCapacity = false;
  reviewResult = await call(`/line-items/jobs/${retryJob.id}/review`,{cursor:retryJob.cursor,retry:true});
  retryJob = reviewResult.data;
  for (let step=0;retryJob.status === 'reviewing' && !retryJob.error && step<30;step++) {
    reviewResult = await call(`/line-items/jobs/${retryJob.id}/review`,{cursor:retryJob.cursor});
    assert.equal(reviewResult.status,200,JSON.stringify(reviewResult.data));
    retryJob = reviewResult.data;
  }
  checked('Compiled native retry verifies the same saved job without writing',retryJob.id === retryId && retryJob.canStart && retryJob.verificationCount === 0 && traffic.calls.length === createsBeforeRecovery);
  let startedRetry = await call(`/line-items/jobs/${retryJob.id}/start`,{confirm:true,confirmNetwork:'123456'});
  retryJob = startedRetry.data;
  for (let step=0;retryJob.status === 'creating' && step<30;step++) {
    startedRetry = await call(`/line-items/jobs/${retryJob.id}/step`,{cursor:retryJob.cursor});
    assert.equal(startedRetry.status,200,JSON.stringify(startedRetry.data));
    retryJob = startedRetry.data;
    assert.equal(retryJob.error,'',JSON.stringify(retryJob));
  }
  checked('Compiled native continuation creates exactly the one missing line item',retryJob.status === 'completed' && retryJob.counts.lineItem.done === 1 && traffic.calls.length === createsBeforeRecovery+1);
  const beforeVerifiedReplay = traffic.calls.length, rejectedBeforeReplay = rejectedCapacity;
  failCapacity = true;
  await trafficJob(retryPlan);
  checked('Compiled native fully existing replay skips capacity and creates nothing',traffic.calls.length === beforeVerifiedReplay && rejectedCapacity === rejectedBeforeReplay);
  failCapacity = false;
  const reportingKey=traffic.db.key.find(key=>key.name==='aq_bid_origin');
  Object.assign(reportingKey,{name:'AQ_BID_ORIGIN',displayName:'Existing operator label',type:'FREEFORM',reportableType:'OFF'});
  const originalKey=structuredClone(reportingKey),beforeReporting=traffic.calls.length;
  const reportingPlan={mode:'reporting',networkCode:'123456',reportingValues:{refresh_count:['1','2'],refresh_interval:['30']}};
  reviewResult=await call('/line-items/preview',reportingPlan);
  assert.equal(reviewResult.status,201,JSON.stringify(reviewResult.data));
  let reportingJob=reviewResult.data;
  for(let i=0;reportingJob.status==='reviewing'&&i<100;i++){
    reviewResult=await call(`/line-items/jobs/${reportingJob.id}/review`,{cursor:reportingJob.cursor});
    assert.equal(reviewResult.status,200,JSON.stringify(reviewResult.data));reportingJob=reviewResult.data;
  }
  assert.equal(reportingJob.canStart,true,JSON.stringify(reportingJob));
  assert.equal(reportingJob.reporting.writePolicy,'add_only');
  assert.equal(reportingJob.counts.key.update,0);assert.equal(reportingJob.counts.key.done,14);
  assert.equal(reportingJob.counts.value.new,3);assert.equal(reportingJob.counts.value.existing,283);
  assert.equal(traffic.calls.length,beforeReporting);assert.deepEqual(reportingKey,originalKey);
  checked('Compiled standalone preview is read-only and preserves an existing OFF key without proposing updates');
  reviewResult=await call(`/line-items/jobs/${reportingJob.id}/start`,{confirm:true,confirmNetwork:'123456'});
  assert.equal(reviewResult.status,200,JSON.stringify(reviewResult.data));reportingJob=reviewResult.data;
  for(let i=0;reportingJob.status==='creating'&&i<100;i++){
    reviewResult=await call(`/line-items/jobs/${reportingJob.id}/step`,{cursor:reportingJob.cursor});
    assert.equal(reviewResult.status,200,JSON.stringify(reviewResult.data));reportingJob=reviewResult.data;
    assert.equal(reportingJob.error,'',JSON.stringify(reportingJob));
  }
  assert.equal(reportingJob.status,'completed');
  assert.deepEqual(reportingKey,originalKey);
  const reportingWrites=traffic.calls.slice(beforeReporting);
  assert.equal(reportingWrites.filter(write=>write.operation==='update').length,0);
  assert(reportingWrites.every(write=>write.kind==='key'||write.kind==='value'));
  assert.equal(reportingWrites.filter(write=>write.kind==='value').flatMap(write=>write.payloads).length,3);
  for(const kind of ['advertiser','order','creative','lineItem','association'])assert.equal(reportingJob.counts[kind].total,0);
  checked('Compiled standalone execution preserves all existing key metadata and creates only three explicit numeric values');
  const afterReporting=traffic.calls.length;
  await trafficJob(reportingPlan);
  checked('Compiled standalone replay reuses case-insensitive keys and all values without another write',traffic.calls.length===afterReporting);

  // Seed a pre-add-only snapshot in local R2. Production never rewrites it.
  let legacyResponse=await call('/line-items/preview',subsetPlan);
  assert.equal(legacyResponse.status,201,JSON.stringify(legacyResponse.data));
  let legacyJob=legacyResponse.data;
  while(legacyJob.status==='reviewing'){
    legacyResponse=await call(`/line-items/jobs/${legacyJob.id}/review`,{cursor:legacyJob.cursor});
    assert.equal(legacyResponse.status,200,JSON.stringify(legacyResponse.data));legacyJob=legacyResponse.data;
  }
  const legacyStorageKey=`api-integrations/gam/line-items/v1/jobs/${legacyJob.id}.json`;
  const legacySaved=await(await bucket.get(legacyStorageKey)).json();
  delete legacySaved.plan.reporting.writePolicy;
  delete legacySaved.executionLane;
  const legacyPlanBefore=structuredClone(legacySaved.plan);
  await bucket.put(legacyStorageKey,JSON.stringify(legacySaved));
  // Previews normally do not claim a network. Model a historical held lease
  // explicitly; strict closure must still prove this review never wrote.
  await bucket.put('api-integrations/gam/line-items/v1/locks/123456.json',JSON.stringify({owner:legacyJob.id,actor:legacySaved.actor,createdAt:Date.now()}));
  legacyResponse=await call(`/line-items/jobs/${legacyJob.id}`);
  assert.equal(legacyResponse.status,200);legacyJob=legacyResponse.data;
  assert.equal(legacyJob.executionAllowed,false);assert.equal(legacyJob.canStart,false);
  assert.equal(legacyJob.canClosePreview,true);
  const beforeLegacyWrites=traffic.calls.length,beforeLegacyEvents=events.length;
  assert.equal((await call(`/line-items/jobs/${legacyJob.id}/start`,{confirm:true,confirmNetwork:'123456'})).status,409);
  assert.equal((await call(`/line-items/jobs/${legacyJob.id}/step`,{cursor:legacyJob.cursor})).status,409);
  const blockedSelection=await call('/line-items/preview',subsetPlan);
  assert.equal(blockedSelection.status,409);assert.equal(blockedSelection.data.activeJob.id,legacyJob.id);
  assert.equal(blockedSelection.data.activeJob.canClosePreview,true);
  assert.equal(blockedSelection.data.activeJob.status,'ready');
  assert.equal(traffic.calls.length,beforeLegacyWrites);assert.equal(events.length,beforeLegacyEvents);
  checked('Compiled old reporting snapshots cannot start or step and new plans retain the active network lock');
  const staleClose=await call(`/line-items/jobs/${legacyJob.id}/close-preview`,{confirm:true,confirmNetwork:'123456',cursor:legacyJob.cursor-1});
  assert.notEqual(staleClose.status,200);
  const closedPreview=await call(`/line-items/jobs/${legacyJob.id}/close-preview`,{confirm:true,confirmNetwork:'123456',cursor:legacyJob.cursor});
  assert.equal(closedPreview.status,200,JSON.stringify(closedPreview.data));assert.equal(closedPreview.data.status,'cancelled');
  assert.equal(traffic.calls.length,beforeLegacyWrites);assert.equal(events.length,beforeLegacyEvents);
  assert.deepEqual((await(await bucket.get(legacyStorageKey)).json()).plan,legacyPlanBefore);
  assert.equal((await(await bucket.get('api-integrations/gam/line-items/v1/locks/123456.json')).json()).owner,null);
  checked('Compiled explicit close-preview changes only the unstarted job and lock, with zero Google calls and unchanged plan');

  let adBlocker=await call('/line-items/preview',{...retryPlan,name:'Add-only active ad blocker'});
  assert.equal(adBlocker.status,201,JSON.stringify(adBlocker.data));let adJob=adBlocker.data;
  while(adJob.status==='reviewing'){
    adBlocker=await call(`/line-items/jobs/${adJob.id}/review`,{cursor:adJob.cursor});
    assert.equal(adBlocker.status,200,JSON.stringify(adBlocker.data));adJob=adBlocker.data;
  }
  adBlocker=await call(`/line-items/jobs/${adJob.id}/start`,{confirm:true,confirmNetwork:'123456'});
  assert.equal(adBlocker.status,200,JSON.stringify(adBlocker.data));adJob=adBlocker.data;assert.equal(adJob.status,'creating');
  const beforeBlockedWrites=traffic.calls.length,beforeBlockedEvents=events.length;
  const blockedByAd=await call('/line-items/preview',subsetPlan);
  assert.equal(blockedByAd.status,409);assert.equal(blockedByAd.data.activeJob.id,adJob.id);
  assert.equal(blockedByAd.data.activeJob.mode,'single');assert.equal(blockedByAd.data.activeJob.canClosePreview,false);
  assert.notEqual((await call(`/line-items/jobs/${adJob.id}/close-preview`,{confirm:true,confirmNetwork:'123456',cursor:adJob.cursor})).status,200);
  assert.equal((await call(`/line-items/jobs/${adJob.id}`)).data.status,'creating');
  assert.equal(traffic.calls.length,beforeBlockedWrites);assert.equal(events.length,beforeBlockedEvents);
  assert.equal((await(await bucket.get('api-integrations/gam/line-items/v1/locks/123456.json')).json()).owner,adJob.id);
  checked('Compiled add-only preparation neither starts nor closes an active ad job and preserves its lock');

  const cancelledBlocker=await call(`/line-items/jobs/${adJob.id}/cancel`,{});
  assert.equal(cancelledBlocker.status,200);assert.equal(cancelledBlocker.data.status,'cancelled');
  let historical=await call('/line-items/preview',{...prebidPlan(),namePrefix:'Independent reporting',ranges:[{from:'0.01',to:'0.10',step:'0.01'}],creative:{...prebidPlan().creative,layout:'per-price',copies:20}});
  assert.equal(historical.status,201,JSON.stringify(historical.data));let historicalJob=historical.data;
  const historicalKey=`api-integrations/gam/line-items/v1/jobs/${historicalJob.id}.json`;
  const historicalSaved=await(await bucket.get(historicalKey)).json();
  delete historicalSaved.plan.reporting;
  await bucket.put(historicalKey,JSON.stringify(historicalSaved));
  while(historicalJob.status==='reviewing'){
    historical=await call(`/line-items/jobs/${historicalJob.id}/review`,{cursor:historicalJob.cursor});
    assert.equal(historical.status,200,JSON.stringify(historical.data));historicalJob=historical.data;
  }
  historical=await call(`/line-items/jobs/${historicalJob.id}/start`,{confirm:true,confirmNetwork:'123456'});
  assert.equal(historical.status,200,JSON.stringify(historical.data));historicalJob=historical.data;
  for(let i=0;historicalJob.phase!=='Kreativi'&&i<30;i++){
    historical=await call(`/line-items/jobs/${historicalJob.id}/step`,{cursor:historicalJob.cursor});
    assert.equal(historical.status,200,JSON.stringify(historical.data));historicalJob=historical.data;
  }
  assert.equal(historicalJob.phase,'Kreativi');
  historical=await call(`/line-items/jobs/${historicalJob.id}/step`,{cursor:historicalJob.cursor});
  assert.equal(historical.status,200,JSON.stringify(historical.data));historicalJob=historical.data;
  assert.equal(historicalJob.phase,'Kreativi');assert(historicalJob.counts.creative.created>0&&historicalJob.counts.creative.created<200);
  const untouchedJob=await(await bucket.get(historicalKey)).text();
  const untouchedLock=await(await bucket.get('api-integrations/gam/line-items/v1/locks/123456.json')).text();
  const untouchedAds=structuredClone(Object.fromEntries(['advertiser','order','creative','lineItem','association'].map(kind=>[kind,traffic.db[kind]])));
  const untouchedKeys=structuredClone(traffic.db.key),untouchedValues=structuredClone(traffic.db.value),beforeIndependentWrites=traffic.calls.length;
  const independent=await trafficJob({mode:'reporting',networkCode:'123456',reportingWritePolicy:'add_only',reportingSelection:[{key:'refresh_count',values:['43401']}]});
  assert.equal(independent.status,'completed');
  assert.equal(independent.relatedAdJob.id,historicalJob.id);assert.equal(independent.relatedAdJob.phase,'Kreativi');
  assert.equal(await(await bucket.get(historicalKey)).text(),untouchedJob);
  assert.equal(await(await bucket.get('api-integrations/gam/line-items/v1/locks/123456.json')).text(),untouchedLock);
  assert.deepEqual(Object.fromEntries(['advertiser','order','creative','lineItem','association'].map(kind=>[kind,traffic.db[kind]])),untouchedAds);
  assert.deepEqual(traffic.db.key,untouchedKeys);
  for(const value of untouchedValues)assert.deepEqual(traffic.db.value.find(row=>row.id===value.id),value);
  assert.equal(traffic.db.value.length,untouchedValues.length+1);
  const independentWrites=traffic.calls.slice(beforeIndependentWrites);
  assert.equal(independentWrites.length,1);assert.equal(independentWrites[0].kind,'value');assert.notEqual(independentWrites[0].operation,'update');
  assert.equal(independentWrites[0].payloads[0].name,'43401');
  checked('Compiled standalone additions complete during historical partial creatives with the exact old job, global lock and ad entities unchanged');
  trafficMode=false;

  for (const nextMode of ['oauth-redirect', 'soap-redirect', 'oauth-rejected', 'soap-rejected']) {
    mode = nextMode;
    const before = events.length;
    const result = await connect();
    assert.equal(result.status, 502);
    assert(!JSON.stringify(result).includes(safeMarker));
    if (mode.endsWith('redirect')) {
      checked(`${mode} is rejected without following Location`, /preusmerenje/.test(result.data.error) && events.length - before === (mode === 'oauth-redirect' ? 1 : 2));
    } else checked(`${mode} returns the correct sanitized error`, result.data.error.includes(mode === 'oauth-rejected' ? 'nije prihvatio' : 'PERMISSION_DENIED'));
    assert.equal(await (await bucket.get('api-integrations/gam/v1/connections/123456.json')).text(), stored);
  }
  checked('No unexpected outbound requests or failed fixture checks', failures.length === 0 && events.every(e => ['oauth2.googleapis.com', 'ads.google.com'].includes(e.host)));
  const report = {scope:`Local compiled ${production ? 'production' : 'TEST'} Worker in workerd; synthetic Google only`, checks, events,
    realGoogleRequests:0, realInventoryWrites:0, passed:true};
  await mkdir('.generated/gam-ui-evidence', {recursive:true});
  await writeFile(`.generated/gam-ui-evidence/workerd${production ? '-production' : ''}.json`, JSON.stringify(report, null, 2));
  console.log(`PASS ${checks.length} compiled Worker OAuth/SOAP checks; no real Google requests`);
} finally {
  if (mf) await mf.dispose();
  await rm(directory, {recursive:true, force:true});
}
