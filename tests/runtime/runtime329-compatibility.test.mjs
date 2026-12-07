import test from 'node:test';
import assert from 'node:assert/strict';
import {requireConsistentTidVersion} from '../../worker/runtime-329/compatibility.mjs';
for(const version of ['10.14.0','v10.14.0','11.11.0','11.34.0','12.0.0'])test('native consistentTIDs supports checked '+version,()=>assert.doesNotThrow(()=>requireConsistentTidVersion(version)));
for(const version of ['10.13.9','10.0.0','9.99.99',undefined,null,'11','11.34','unknown','11.34.0junk','11.34.0-beta'])test('unknown or unsupported checked artifact version fails honestly '+version,()=>assert.throws(()=>requireConsistentTidVersion(version),/checked Prebid.js 10\.14\.0/));
