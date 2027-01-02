import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const workflow=readFileSync('.github/workflows/html341-platform.yml','utf8');
test('Preview2, Preview3 and Preview4 keep all three native UI engines and every earlier setup run',()=>{
  const job=workflow.split('\n  ui3412:\n')[1].split('\n  runtime3413-native:\n')[0];
  assert.match(job,/engine: \[chromium, firefox, webkit\]/);
  for(const version of ['', ' --runtime 3.41.4', ' --runtime 3.41.4-preview.2', ' --runtime 3.41.4-preview.3', ' --runtime 3.41.4-preview.4'])
    assert(job.includes('python scripts/verify-html3412-platform-ui.py --browser ${{ matrix.engine }}'+version+'\n'));
  assert(job.includes('.generated/html3414-preview2-platform-ui/${{ matrix.engine }}/**'));
  assert(job.includes('.generated/html3414-preview3-platform-ui/${{ matrix.engine }}/**'));
  assert(job.includes('.generated/html3414-preview4-platform-ui/${{ matrix.engine }}/**'));
  assert(job.includes('python scripts/verify-export-html341x.py --browser ${{ matrix.engine }}'));
  for(const name of ['runtime3414-preview2-deferred-recovery','runtime3414-preview2-compiler','runtime3414-preview2-first-batch','runtime3414-preview2-automatic-refresh','runtime3414-preview2-readme','runtime3414-preview2-registration','runtime3414-preview2-catalog','html3414-preview2-platform','ab-loader3414-preview2','ab-page-count-html3414-preview2'])
    assert(workflow.includes('tests/runtime/'+name+'.test.mjs'),name);
  for(const name of ['runtime3414-registration','html3414-platform','ab-loader3414','ab-page-count-html3414'])assert(workflow.includes('tests/runtime/'+name+'.test.mjs'),name);
  for(const name of ['runtime3414-preview4-delivery','runtime3414-preview4-compiler','runtime3414-preview4-readme','runtime3414-preview4-registration','runtime3414-preview4-catalog','html3414-preview4-platform'])
    assert(workflow.includes('tests/runtime/'+name+'.test.mjs'),name);
  for(const name of ['runtime3414-preview3-sticky-refresh','runtime3414-preview3-compiler','runtime3414-preview3-readme','runtime3414-preview3-registration','runtime3414-preview3-catalog','html3414-preview3-platform'])
    assert(workflow.includes('tests/runtime/'+name+'.test.mjs'),name);
});
test('the shared setup and Export harnesses require the exact Preview2, Preview3 and Preview4 and retain error/recovery checks',()=>{
  const setup=readFileSync('scripts/verify-html3412-platform-ui.py','utf8'),fixture=readFileSync('scripts/html3412-platform-ui-fixture.mjs','utf8');
  assert(setup.includes("choices=['3.41.2','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']"));
  assert(fixture.includes("['3.41.2','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'].includes(selectedVersion)"));
  assert(setup.includes("'HTML · Preview2'"));assert(setup.includes("'HTML · Preview3'"));assert(setup.includes("'HTML · Preview4'"));assert(setup.includes('for width in [1440,390]'));
  for(const state of ['loading','save-error','saving','pending-on','build-error','build-selected','reopened','complete-on'])assert(setup.includes("capture('"+state+"')"),state);
  const builder=readFileSync('scripts/qa-export-html341x.mjs','utf8'),reader=readFileSync('scripts/verify-export-html341x.py','utf8');
  assert(builder.includes("'3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']"));
  for(const version of ['3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'])for(const mode of ['off','on'])assert(reader.includes("'"+version+'-'+mode+"'"));
  assert(reader.includes("len(expected) == 34"));
  assert(reader.includes("artifact['runtimeVersion'] + '-off'"),'Prerelease identities must not be truncated to six characters');
});
