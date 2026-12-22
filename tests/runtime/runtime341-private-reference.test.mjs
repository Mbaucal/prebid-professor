import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadRuntime341PrivateReference} from '../../scripts/prepare-runtime341-qa.mjs';

test('retained source is an explicit mutually exclusive alternative',async()=>{
  await assert.rejects(loadRuntime341PrivateReference(),/exactly one/);
  await assert.rejects(loadRuntime341PrivateReference({privateReferenceZip:'old.zip',privateReferenceLibraryZip:'new.zip'}),/exactly one/);
});

test('neither original source silently adopts different archive bytes',async()=>{
  const root=await mkdtemp(join(tmpdir(),'runtime341-private-source-'));
  try{
    const path=join(root,'controlled.zip');await writeFile(path,'unknown-original');
    await assert.rejects(loadRuntime341PrivateReference({privateReferenceZip:path}),/Private original ZIP differs/);
    await assert.rejects(loadRuntime341PrivateReference({privateReferenceLibraryZip:path}),/Retained Library outer ZIP differs/);
  }finally{await rm(root,{recursive:true,force:true});}
});
