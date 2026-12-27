import test from 'node:test';
import assert from 'node:assert/strict';
import {packageFileName} from '../../shared/integration-kit/path.mjs';
import {expectedIntegrationKitFiles} from '../../shared/integration-kit/build.mjs';

test('file routes allow each exact integration file as raw path or one encoded parameter',()=>{
 for(const name of expectedIntegrationKitFiles('both'))for(const testOnly of [true,false]){
  assert.equal(packageFileName(name,{testOnly}),name);
  assert.equal(packageFileName(encodeURIComponent(name),{testOnly}),name);
  assert.equal(packageFileName(encodeURIComponent(name).replaceAll('%2F','%2f'),{testOnly}),name);
 }
});
test('file routes preserve legacy flat name rules and reject unknown, traversal, double encoding and malformed escapes',()=>{
 assert.equal(packageFileName('README.txt'),'README.txt');
 assert.equal(packageFileName('ads.min.js'),'ads.min.js');
 assert.equal(packageFileName('123.txt'),null);
 assert.equal(packageFileName('123.txt',{testOnly:true}),'123.txt');
 for(const value of ['integration/unknown.js','../README.txt','integration/../README.txt','integration%2F..%2FREADME.txt','integration%252Fshared%252Fad-runtime-loader.js','integration%5cshared%5cad-runtime-loader.js','integration/shared/ad-runtime-loader.js%00','integration/shared/ad-runtime-loader.js?x=1','integration%ZZshared','integration/shared/ad-runtime-loader.js/extra','a'.repeat(513),null,{}]){
  assert.equal(packageFileName(value),null,String(value));assert.equal(packageFileName(value,{testOnly:true}),null,String(value));
 }
});
