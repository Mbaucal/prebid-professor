// Compile the real TEST A/B panel with the checked-in tools lockfile's esbuild.
// This fixture has controlled API responses; it is not a Worker or hosted proof.
import {build,version as esbuildVersion} from '../tools/node_modules/esbuild/lib/main.js';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const out=join(root,'.generated/test-ab-packages-ui');
await mkdir(out,{recursive:true});
await build({
  stdin:{contents:`
    import {createRoot} from 'react-dom/client';
    import TestAbPackagesPanel from './src/site-workspace/TestAbPackagesPanel';
    import './src/site-workspace/runtime.css';
    createRoot(document.getElementById('root')).render(
      <main style={{maxWidth:1000,margin:'24px auto',padding:16}}><TestAbPackagesPanel/></main>
    );
  `,loader:'tsx',resolveDir:root,sourcefile:'test-ab-packages-ui-fixture.tsx'},
  outfile:join(out,'ui.js'),bundle:true,format:'iife',platform:'browser',jsx:'automatic',minify:true,
  define:{'process.env.NODE_ENV':'"production"'},
});
await writeFile(join(out,'index.html'),'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>body{margin:0;background:#edf0f5;font-family:system-ui,sans-serif}</style><link rel="stylesheet" href="/ui.css"><div id="root"></div><script src="/ui.js"></script>');
const hash=async path=>createHash('sha256').update(await readFile(join(root,path))).digest('hex');
const sources={};
for(const path of ['src/site-workspace/TestAbPackagesPanel.tsx','src/site-workspace/runtime.css','tools/package-lock.json'])sources[path]=await hash(path);
const assets={};
for(const name of ['index.html','ui.js','ui.css'])assets[name]=await hash('.generated/test-ab-packages-ui/'+name);
const manifest={scope:'Actual TEST React panel and existing CSS, compiled for a controlled local API UI check.',esbuildVersion,sources,assets};
await writeFile(join(out,'build.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({ready:true,output:'.generated/test-ab-packages-ui',esbuildVersion}));
