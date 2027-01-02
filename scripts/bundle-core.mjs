import {build} from 'esbuild';

await build({
  entryPoints:['src/recorder/embedded.ts'],
  bundle:true, format:'iife', globalName:'Recorder', target:'es2015',
  outfile:'dist/recorder-core.js'
});
await build({
  entryPoints:['src/obd/embedded.ts'],
  bundle:true, format:'iife', globalName:'Obd', target:'es2015',
  outfile:'dist/obd-core.js'
});
