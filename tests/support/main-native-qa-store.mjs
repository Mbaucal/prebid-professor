import assert from 'node:assert/strict';
import { workspaceStore } from './test-workspace-store.mjs';
import { sha256 } from '../../worker/runtime/prebid-artifact-check.mjs';

export const NATIVE_QA_SECRET='Synthetic-existing-native-QA-transfer-only-key-927!';
export function mainNativeQaStore(){
  const f=workspaceStore(),base=f.env.BUILDS,objects=new Map(),puts=[];
  const owns=key=>key.startsWith('test-native-qa/v1/')||key.startsWith('main-native-qa/v1/');
  f.env.BUILDS={
    async get(key){
      if(!owns(key))return base.get(key);
      const item=objects.get(key);if(!item)return null;
      const bytes=item.bytes.slice();return {size:bytes.length,httpEtag:item.etag,async arrayBuffer(){return bytes.buffer;}};
    },
    async put(key,value,options){
      assert(owns(key),'Native QA writes only its own namespace');
      assert.match(key,/^(?:test|main)-native-qa\/v1\/(state\.json|(?:inputs|manifests|proofs)\/[a-f0-9]{64})$/);
      assert.equal(options.httpMetadata.cacheControl,'private, no-store');
      assert(options.onlyIf instanceof Headers);
      const bytes=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value).slice();
      const hash=await sha256(bytes);if(options.sha256)assert.equal(hash,options.sha256);
      const prior=objects.get(key),match=options.onlyIf.get('If-Match'),absent=options.onlyIf.get('If-None-Match');
      assert(match||absent==='*');
      if((match&&prior?.etag!==match)||(absent==='*'&&prior))return null;
      const etag='"'+hash+'"';objects.set(key,{bytes,etag});puts.push(key);return {httpEtag:etag};
    },
    delete(){assert.fail('Native QA never deletes originals or prior evidence');},
    list(){assert.fail('Native QA has no bucket-wide access');},
  };
  f.env.TEST_DEPLOY_SECRET=NATIVE_QA_SECRET;
  // MAIN must not depend on or transmit the expired historical TEST PAT.
  delete f.env.TEST_GITHUB_ACTIONS_TOKEN;
  return {...f,qaObjects:objects,qaPuts:puts};
}
