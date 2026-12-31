import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

await rm('dist', { recursive: true, force: true });
await cp('public', 'dist', { recursive: true });
await mkdir('dist/vendor');
for (const file of ['maplibre-gl.js', 'maplibre-gl.css']) {
  await cp(`node_modules/maplibre-gl/dist/${file}`, `dist/vendor/${file}`);
}
await cp('node_modules/maplibre-gl/LICENSE.txt', 'dist/vendor/maplibre-LICENSE.txt');
await build({
  entryPoints: {app:'src/main.tsx', media:'src/media/offline.ts'}, bundle: true, minify: true, format: 'esm',
  target: 'es2022', outdir: 'dist'
});
await import('./scripts/bundle-core.mjs');
for (const [family,subset] of [['noto-sans','latin'],['noto-sans-thai','thai']]) {
  const dir = 'node_modules/@fontsource-variable/' + family;
  await cp(dir+'/files/'+family+'-'+subset+'-wght-normal.woff2','dist/vendor/'+family+'.woff2');
  await cp(dir+'/LICENSE','dist/vendor/'+family+'-LICENSE.txt');
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const paths = (await readdir('dist',{recursive:true})).map(path=>path.replaceAll('\\','/')).sort();
const assets = {};
for (const path of paths) {
  if (path==='sw.js' || !(await stat('dist/'+path)).isFile()) continue;
  assets['/'+path] = digest(await readFile('dist/'+path));
}
const manifest = JSON.stringify(assets);
await writeFile('dist/assets.json',manifest);
assets['/assets.json'] = digest(manifest);
const worker = (await readFile('dist/sw.js','utf8')).replace('BUILD_ASSETS',JSON.stringify(assets));
await writeFile('dist/sw.js',worker.replace('BUILD_VERSION',digest(worker).slice(0,16)));
