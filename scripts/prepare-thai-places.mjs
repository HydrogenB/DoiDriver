import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Input directory contains provinces.geojson, districts.geojson, subdistricts.geojson and NOTICE
// from https://github.com/GeoThai/boundaries/tree/v2026.12.7.
const source = process.argv[2];
if (!source) throw new Error('Pass the directory containing the pinned GeoThai files');
const read = async file => JSON.parse(await readFile(join(source, file), 'utf8'));
const names = ({name_th, name_en}) => [name_th, name_en];
const quantize = degree => Math.round(degree * 100000);

function encodeDelta(delta) {
  let number = delta < 0 ? -delta * 2 - 1 : delta * 2;
  let text = '';
  while (number >= 32) {
    text += String.fromCharCode((number % 32) + 95);
    number = Math.floor(number / 32);
  }
  return text + String.fromCharCode(number + 63);
}

function shape({geometry, properties}) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const rings = polygons.map(polygon => polygon.map(ring => {
    let lastX = 0, lastY = 0, text = '';
    for (const [longitude, latitude] of ring) {
      const x = quantize(longitude), y = quantize(latitude);
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
      text += encodeDelta(x - lastX) + encodeDelta(y - lastY);
      lastX = x;
      lastY = y;
    }
    return text;
  }));
  return [names(properties), bounds, rings];
}

const provinces = Object.fromEntries((await read('provinces.geojson')).features
  .map(feature => [feature.properties.code, shape(feature)]));
const districts = Object.fromEntries((await read('districts.geojson')).features
  .map(feature => [feature.properties.code, [feature.properties.province_code, shape(feature), []]]));
for (const feature of (await read('subdistricts.geojson')).features) {
  const {code, district_code} = feature.properties;
  // GeoThai leaves merged, ambiguous polygons without one subdistrict code.
  if (code && districts[district_code]) districts[district_code][2].push(shape(feature));
}
await mkdir('public/places', {recursive: true});
await writeFile('public/places/th.json', JSON.stringify({provinces, districts}));
await writeFile('public/places/NOTICE.txt', (await readFile(join(source, 'NOTICE'), 'utf8')) + `
DoiDriver repacks this dataset for offline lookup, quantizes coordinates to 0.00001
degrees and omits subdistrict names for ambiguous merged polygons.
Original data: https://github.com/GeoThai/boundaries/tree/v2026.12.7
Boundary license: https://creativecommons.org/licenses/by/3.0/igo/
Names license: https://creativecommons.org/licenses/by/4.0/
`);
