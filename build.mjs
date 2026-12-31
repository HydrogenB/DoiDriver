import { buildAreas } from './scripts/build-areas.mjs';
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
// Embed the verified pilot files in the versioned shell. Preserve their exact
// JSON bytes for digest checks without a second request or a GPS dependency.
await buildAreas();
const catalog = JSON.parse(await readFile('dist/areas/manifest.json','utf8'));
const pilots = await Promise.all(catalog.map(async version => ({
  version, json:await readFile('dist'+version.path,'utf8')
})));
const android = await readFile('android/app/build.gradle','utf8');
const preview = android.match(/versionNameSuffix "-alpha\.(\d+)"/)[1];
await build({
  define: { __PREVIEW__: preview, __AREA_BUNDLE__: JSON.stringify(pilots) },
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
  if (path.startsWith('areas/') && path!=='areas/manifest.json') continue;
  if (path==='sw.js' || !(await stat('dist/'+path)).isFile()) continue;
  assets['/'+path] = digest(await readFile('dist/'+path));
}
// Fingerprint the unmarked shell first to avoid a self-referential hash.
const template = await readFile('dist/sw.js','utf8');
const version = digest(template + JSON.stringify(assets)).slice(0,16);
const integrity = path => 'sha256-' + Buffer.from(assets[path],'hex').toString('base64');
// Populate this document's module map before recording can start. Even an
// uncontrolled first visit must not import a new media module mid-trip.
const html = (await readFile('dist/index.html','utf8')).replace('<head>',
  '<head>\n<meta name="doi-release" content="doitrip-'+version+'">')
  .replace('<script type="module" src="/app.js"></script>',
    '<script type="module" src="/media.js" integrity="'+integrity('/media.js')+'"></script>\n'+
    '<script type="module" src="/app.js" integrity="'+integrity('/app.js')+'"></script>');
if (!html.includes('name="doi-release"') || !html.includes('src="/media.js" integrity=')) {
  throw Error('Missing release markers in the app shell');
}
await writeFile('dist/index.html',html);
assets['/index.html'] = digest(html);
const manifest = JSON.stringify(assets);
await writeFile('dist/assets.json',manifest);
assets['/assets.json'] = digest(manifest);
const worker = template.replace('BUILD_ASSETS',JSON.stringify(assets));
await writeFile('dist/sw.js',worker.replace('BUILD_VERSION',version));
