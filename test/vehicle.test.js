import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

test('all vehicle meshes respond to bearing, tilt and paint with transparent edges',async t=>{
  const result=await build({entryPoints:['src/map/vehicle.ts'],bundle:true,write:false,globalName:'models'});
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.addScriptTag({content:result.outputFiles[0].text});
  const checks=await page.evaluate(()=>{
    const {kinds,paintModel}=window.models;
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    return kinds.map(kind=>{
      function render(rotation,pitch,color='#ff7029'){
        paintModel(canvas,kind,color,rotation,pitch);
        const n=canvas.width,bytes=ctx.getImageData(0,0,n,n).data;
        let area=0;
        for(let i=0;i<n*n;i++){
          if(!bytes[4*i+3])continue;
          if(i<n||i>=n*n-n||i%n===0||i%n===n-1)throw Error('Clipped '+kind);
          area++;
        }
        if(area<n*n*.04)throw Error('Empty '+kind);
        return canvas.toDataURL();
      }
      return new Set([render(0,0),render(0,65),render(90,65),render(30,45),render(30,45,'#237bff')]).size;
    });
  });
  assert.deepEqual(checks,[5,5,5,5,5]);
});
