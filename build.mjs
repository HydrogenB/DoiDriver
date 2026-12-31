import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

await rm('dist', { recursive: true, force: true });
await cp('public', 'dist', { recursive: true });
await mkdir('dist/vendor');
for (const file of ['maplibre-gl.js', 'maplibre-gl.css']) {
  await cp(`node_modules/maplibre-gl/dist/${file}`, `dist/vendor/${file}`);
}
await cp('node_modules/maplibre-gl/LICENSE.txt', 'dist/vendor/maplibre-LICENSE.txt');
await build({
  entryPoints: ['src/main.tsx'], bundle: true, minify: true, format: 'esm',
  target: 'es2022', outfile: 'dist/app.js'
});
await import('./scripts/bundle-core.mjs');
const hash = createHash('sha256');
for (const file of (await readdir('dist', { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).sort((a,b) => a.name.localeCompare(b.name))) {
  hash.update(await readFile(`${file.parentPath}/${file.name}`));
}
const worker = await readFile('dist/sw.js', 'utf8');
await writeFile('dist/sw.js', worker.replace('BUILD_VERSION', hash.digest('hex').slice(0, 16)));
