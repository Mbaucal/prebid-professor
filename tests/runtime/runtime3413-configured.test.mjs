import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-3413-manifest.mjs';
import {runtime3413QaSnapshots,configuredRuleControls} from '../../scripts/prepare-runtime3413-qa.mjs';
import {previewInput,compilationInput3413} from '../../worker/runtime-3413/snapshot.mjs';
import {compileRuntime3413,reprofileRuntime3413} from '../../worker/runtime-3413/compiler.mjs';
import {compileRuntime3412} from '../../worker/runtime-3412/compiler.mjs';

for(const publisher of ['alo','novosti'])test('configured500 '+publisher+' preserves its explicit owner and parent program',()=>{
 const row=runtime3413QaSnapshots().find(value=>value.key==='configured-'+publisher+'-off');
 const input=previewInput(row.snapshot,descriptor,'20261224_120000');
 assert.equal(row.ruleControl.scope,'synthetic-inventory-archived-effective-rule-control');
 assert.equal(row.mode,'off');assert.equal(row.explicit,true);
 assert.deepEqual(input.lazyRules,configuredRuleControls[publisher].lazyRules);
 const prepared=compilationInput3413(input);
 assert.equal(prepared.mode.projection,'gam-only');
 const parent=compileRuntime3412(prepared.inherited),current=compileRuntime3413(input);
 assert.equal(current.adsJs,reprofileRuntime3413(parent.adsJs));
 const body=parse(current.adsJs,{ecmaVersion:2015}).body.find(node=>node.expression?.callee?.type==='FunctionExpression').expression.callee.body.body;
 const functions=body.filter(node=>node.type==='FunctionDeclaration').map(node=>node.id.name);
 assert(functions.includes('adWireConfiguredLazy'));
 assert(!functions.includes('wireLazyBtf'));
 assert(!functions.includes('createGamAutomaticLazy3413'));
});
