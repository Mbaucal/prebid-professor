import assert from 'node:assert/strict';
import test from 'node:test';
import {validateManagedDisplayConfig} from '../../worker/runtime-3341/configuration.mjs';
import {configurationErrorMessage,knownConfigurationError} from '../../worker/runtime/configuration-error.mjs';

test('actual corrected GAM pilot diagnostics survive public sanitization',()=>{
  for(const config of [{enablePrebid:true},{enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:'P1'}}},
    {enablePrebid:false,runtimeControls:{bidViewability:{enabled:true}}}]){
    let thrown;try{validateManagedDisplayConfig(config);}catch(error){thrown=error;}
    assert(thrown instanceof Error);assert.equal(configurationErrorMessage(thrown),thrown.message);
    assert.match(thrown.message,/^Managed display 3\.34\.1 /);
  }
});
test('managed diagnostics keep exact versions and do not reveal arbitrary or unsafe errors',()=>{
  const generic=configurationErrorMessage(Error('Unknown storage failure'));
  const supported='Managed display 3.34.1 supports GAM/AdX only. Turn Prebid off explicitly before generating.';
  for(const error of [supported.replace('3.34.1','3.34.2'),supported.replace('3.34.1','3.35.0'),supported+' private-value',
    supported+'\nprivate-value','Managed display 3.34.1 unexpected database value'])assert.equal(configurationErrorMessage(Error(error)),generic);
});


test('publisher integration exposes only its exact reviewed configuration diagnostics',()=>{
  const generic=configurationErrorMessage(Error('Unknown storage failure'));
  for(const version of ['3.37.0','3.37.1','3.37.2','3.37.3'])for(const template of [
    'Publisher integration 3.37.0 requires GAM / AdX only. Disable Prebid explicitly.',
    'Publisher integration 3.37.0 requires GAM / AdX only.',
    'Publisher integration 3.37.0 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.',
    'Saved publisher integration settings require script 3.37.0. Select it explicitly before generating; existing packages stay unchanged.',
    'Publisher integration requires script 3.37.0 in GAM / AdX only mode. Select it explicitly in Script setup, or turn off publisher compatibility. Your saved settings and previous packages are unchanged.',
  ]){
    const message=template.replace('3.37.0',version);
    assert.equal(configurationErrorMessage(Error(message)),message);
    assert.equal(knownConfigurationError(Error(message)),true);
    for(const altered of [message.replace(version,'3.37.4'),message+' private-value',message+'\nprivate-value',
      'Publisher integration 3.37.0 unexpected database value']){
      assert.equal(configurationErrorMessage(Error(altered)),generic,altered);
      assert.equal(knownConfigurationError(Error(altered)),false,altered);
    }
  }
});
