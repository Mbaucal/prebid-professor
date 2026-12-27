import test from 'node:test';
import assert from 'node:assert/strict';
import {installUnavailablePreviewCookies341,readHtml341PreviewCapabilities} from '../../worker/site-runtime/test-page-client.mjs';

const enabled={html341:true,nativeBootstrap:{},inactive:false};
function fixture({origin='null',cookieRead=()=>{throw Object.assign(Error('Sandboxed'),{name:'SecurityError'});},own=false}={}) {
  const prototype={},nativeGet=cookieRead,nativeSet=()=>{throw Error('Native write must remain unused');};
  Object.defineProperty(prototype,'cookie',{get:nativeGet,set:nativeSet,enumerable:true,configurable:true});
  const doc=Object.create(prototype),win={origin,document:doc};doc.nodeType=9;doc.defaultView=win;
  if(own)Object.defineProperty(doc,'cookie',{value:'foreign',configurable:true});
  const parentDoc=Object.create(prototype),storage=Object.freeze({persistent:false});
  win.parent={document:parentDoc};win.navigator={storage};
  return {win,doc,prototype,parentDoc,storage,descriptor:Object.getOwnPropertyDescriptor(prototype,'cookie')};
}

test('only the verified active native opaque Preview simulates a natively denied cookie surface',()=>{
  const f=fixture(),lease={owns:()=>false},before=Reflect.ownKeys(f.prototype);
  assert.equal(installUnavailablePreviewCookies341(f.win,enabled),true);
  const descriptor=Object.getOwnPropertyDescriptor(f.doc,'cookie');assert.equal(descriptor.configurable,false);assert.equal(descriptor.enumerable,false);
  assert.equal(f.doc.cookie,'');f.doc.cookie='never retained';assert.equal(f.doc.cookie,'');
  assert.deepEqual(Reflect.ownKeys(f.prototype),before);assert.deepEqual(Object.getOwnPropertyDescriptor(f.prototype,'cookie'),f.descriptor);
  assert.throws(()=>f.parentDoc.cookie,{name:'SecurityError'});assert.equal(Object.hasOwn(f.parentDoc,'cookie'),false);
  assert.equal(f.win.navigator.storage,f.storage);assert.deepEqual(f.storage,{persistent:false});
  assert.equal(readHtml341PreviewCapabilities(f.win,lease).storageSimulation,'unavailable-cookie');
  assert.equal(installUnavailablePreviewCookies341(f.win,enabled),false);
});

test('working, foreign, normal-origin, inactive and non-native contexts retain their original cookie surface',()=>{
  const rows=[
    [fixture({origin:'https://publisher.invalid'}),enabled],
    [fixture({cookieRead:()=>''}),enabled],
    [fixture({cookieRead:()=> 'existing=publisher'}),enabled],
    [fixture({own:true}),enabled],
    [fixture({cookieRead:()=>{throw new TypeError('Different failure');}}),enabled],
    [fixture(),{...enabled,nativeBootstrap:null}],
    [fixture(),{...enabled,html341:false}],
    [fixture(),{...enabled,inactive:true}],
  ];
  for(const [f,model]of rows){const before=Object.getOwnPropertyDescriptor(f.doc,'cookie');
    assert.equal(installUnavailablePreviewCookies341(f.win,model),false);
    assert.deepEqual(Object.getOwnPropertyDescriptor(f.doc,'cookie'),before);
    assert.deepEqual(Object.getOwnPropertyDescriptor(f.prototype,'cookie'),f.descriptor);
    assert.equal(readHtml341PreviewCapabilities(f.win,{owns:()=>false}).storageSimulation,'none');
  }
  const f=fixture();f.doc.defaultView={};assert.equal(installUnavailablePreviewCookies341(f.win,enabled),false);
  f.doc.defaultView=f.win;f.doc.nodeType=1;assert.equal(installUnavailablePreviewCookies341(f.win,enabled),false);
  assert.equal(Object.hasOwn(f.doc,'cookie'),false);
});
