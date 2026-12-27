import test from 'node:test';
import assert from 'node:assert/strict';
import {configurationErrorMessage,knownConfigurationError} from '../../worker/runtime/configuration-error.mjs';

const messages=[
  'Dynamic floors require the explicitly selected 3.32.0 runtime.',
  'Dynamic floors require Prebid to be enabled.',
  'Enable and save manual floors before enabling the dynamic model. They provide its fallback.',
  'Dynamic floors require manual floor currency EUR or USD.',
];
test('known dynamic floor prerequisites cross the HTTP boundary without losing actionable version guidance',()=>{
  for(const message of messages){
    assert.equal(configurationErrorMessage(new Error(message)),message);
    assert.equal(knownConfigurationError(new Error(message)),true);
  }
});
test('similar untrusted errors and endpoint or storage details still receive the generic diagnostic',()=>{
  const generic=configurationErrorMessage(new Error('Untrusted storage failure'));
  for(const message of [...messages.map(row=>row+' private-token'),
    'Dynamic floors require https://secret.invalid/?credential=private-token.',
    'Dynamic floors require the explicitly selected 3.32.0 runtime.\nprivate-token']){
    assert.equal(configurationErrorMessage(new Error(message)),generic);
    assert.equal(knownConfigurationError(new Error(message)),false);
  }
});
