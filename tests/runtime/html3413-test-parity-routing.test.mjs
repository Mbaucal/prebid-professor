/** Current routing stays separate from retained historical mock fixtures. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {parse} from 'acorn';
import {isHtml3413TestRuntime,html3413TestKeys} from '../../scripts/html3413-test-parity.mjs';

test('only the exact current identity enters the twelve TEST candidate/draft acquisitions',()=>{
  assert(isHtml3413TestRuntime({id:'ad-runtime-3.41.3',version:'3.41.3'}));
  assert(isHtml3413TestRuntime({version:'3.41.3',pin:{runtimeId:'ad-runtime-3.41.3',runtimeVersion:'3.41.3'}}));
  for(const runtime of [{id:'ad-runtime-3.41.2',version:'3.41.2'},{id:'ad-runtime-3.41.3',version:'3.41.2'},
    {id:'ad-runtime-3.41.2',version:'3.41.3'},{id:'ad-runtime-3.41.4',version:'3.41.4'},
    {version:'3.41.3',pin:{runtimeId:'ad-runtime-3.41.2',runtimeVersion:'3.41.2'}}])assert(!isHtml3413TestRuntime(runtime));
  assert.equal(html3413TestKeys.length,12);assert.equal(new Set(html3413TestKeys).size,12);
  for(const demand of ['gam','prebid'])for(const takeover of ['none','interval-0','interval-5'])
    for(const route of ['site-runtime','saved-package'])assert(html3413TestKeys.includes(`html3413-${demand}-${takeover}/${route}/3.41.3`));
});

test('existing TEST upload, configuration, cache and saved-generation helpers retain their exact source',async()=>{
  const path='scripts/verify-workerd-generation-parity.mjs',old=execFileSync('git',['show','9724f724a09df0c87f9eaf46b8980d0ce5e09872:'+path],{encoding:'utf8'}),current=await readFile(path,'utf8');
  const functions=source=>new Map(parse(source,{ecmaVersion:'latest',sourceType:'module'}).body.filter(node=>node.type==='FunctionDeclaration').map(node=>[node.id.name,source.slice(node.start,node.end)]));
  const before=functions(old),after=functions(current);
  for(const name of ['enablePrebid','select','addTakeOver','directGenerate','generatePath','bidCacheVariants','checkBidCache','servedScripts'])assert.equal(after.get(name),before.get(name),name);
});
