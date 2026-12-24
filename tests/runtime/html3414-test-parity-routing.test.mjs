/** Current routing stays separate from retained historical mock fixtures. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {parse} from 'acorn';
import {isHtml3414TestRuntime,html3414TestKeys} from '../../scripts/html3414-test-parity.mjs';

test('only the exact current identity enters the twelve TEST candidate/draft acquisitions',()=>{
  assert(isHtml3414TestRuntime({id:'ad-runtime-3.41.4',version:'3.41.4'}));
  assert(isHtml3414TestRuntime({version:'3.41.4',pin:{runtimeId:'ad-runtime-3.41.4',runtimeVersion:'3.41.4'}}));
  for(const runtime of [{id:'ad-runtime-3.41.2',version:'3.41.2'},{id:'ad-runtime-3.41.4',version:'3.41.2'},
    {id:'ad-runtime-3.41.2',version:'3.41.4'},{id:'ad-runtime-3.41.3',version:'3.41.3'},
    {version:'3.41.4',pin:{runtimeId:'ad-runtime-3.41.2',runtimeVersion:'3.41.2'}}])assert(!isHtml3414TestRuntime(runtime));
  assert.equal(html3414TestKeys.length,12);assert.equal(new Set(html3414TestKeys).size,12);
  for(const demand of ['gam','prebid'])for(const takeover of ['none','interval-0','interval-5'])
    for(const route of ['site-runtime','saved-package'])assert(html3414TestKeys.includes(`html3414-${demand}-${takeover}/${route}/3.41.4`));
});

test('existing TEST upload, configuration, cache and saved-generation helpers retain their exact source',async()=>{
  const path='scripts/verify-workerd-generation-parity.mjs',old=execFileSync('git',['show','9724f724a09df0c87f9eaf46b8980d0ce5e09872:'+path],{encoding:'utf8'}),current=await readFile(path,'utf8');
  const functions=source=>new Map(parse(source,{ecmaVersion:'latest',sourceType:'module'}).body.filter(node=>node.type==='FunctionDeclaration').map(node=>[node.id.name,source.slice(node.start,node.end)]));
  const before=functions(old),after=functions(current);
  for(const name of ['enablePrebid','select','addTakeOver','directGenerate','generatePath','bidCacheVariants','checkBidCache','servedScripts'])assert.equal(after.get(name),before.get(name),name);
});


test('344 keeps distinct acquisitions and cannot enter legacy mock execution',async()=>{
 const producer=await readFile('scripts/verify-workerd-generation-parity.mjs','utf8');
 assert.match(producer,/if\(isHtml3413TestRuntime\(runtime\)\|\|isHtml3414TestRuntime\(runtime\)\)continue/);
 assert.match(producer,/const configName=`html3414-\$\{demand\}-\$\{takeover\}`/);
 assert.match(producer,/captureHtml3414TestOriginal\(\{entry,bundled,direct,snapshot:html3414Snapshots/);
 const browser=await readFile('scripts/verify-generation-parity-browser.py','utf8');
 assert.match(browser,/if entry\['version'\] in \('3\.41\.3','3\.41\.4'\) and entry\.get\('runtimeId'\)=='ad-runtime-'\+entry\['version'\]:/);
 assert.match(browser,/compiled_receipts\+=bind_pending_3414\(/);
 const failClosed=browser.indexOf("if entry['version']=='3.41.4' or entry.get('runtimeId')=='ad-runtime-3.41.4':");
 assert(failClosed>=0&&failClosed<browser.indexOf("if entry['version'] in ('3.41.3','3.41.4')"),'Either344 identity must be checked before mock/handoff routing.');
 assert.match(browser,/assert entry\['version'\]=='3\.41\.4' and entry\.get\('runtimeId'\)=='ad-runtime-3\.41\.4'/);
 const binder=await readFile('scripts/compiled_test_html3414_handoff.py','utf8');
 assert.match(binder,/'qualified': False, 'fullAcceptance': False/);
 assert.doesNotMatch(binder,/from compiled_test_html3413|bind_pending_3413/);
});
