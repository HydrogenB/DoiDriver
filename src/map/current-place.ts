import { locale } from '../i18n';

type Names = [string, string];
type Shape = [Names, [number, number, number, number], string[][]];
type District = [string, Shape, Shape[]];
export type ThaiPlaces = {
  provinces: Record<string, Shape>;
  districts: Record<string, District>;
};
export type PlaceLabel = {title: string; detail: string};

function ringContains(ring: string, longitude: number, latitude: number) {
  let index = 0;
  function delta() {
    let number = 0, scale = 1, chunk: number;
    do {
      chunk = ring.charCodeAt(index++) - 63;
      number += (chunk % 32) * scale;
      scale *= 32;
    } while (chunk >= 32);
    return number % 2 ? -(number + 1) / 2 : number / 2;
  }
  let x = delta(), y = delta(), inside = false;
  while (index < ring.length) {
    const nextX = x + delta(), nextY = y + delta();
    if ((y > latitude) !== (nextY > latitude) &&
        longitude < x + (nextX - x) * (latitude - y) / (nextY - y)) inside = !inside;
    x = nextX;
    y = nextY;
  }
  return inside;
}

export function placeAt(data: ThaiPlaces, longitude: number, latitude: number): PlaceLabel | null {
  const x = longitude * 100000, y = latitude * 100000;
  const contains = ([, [west, south, east, north], polygons]: Shape) =>
    x >= west && x <= east && y >= south && y <= north &&
    polygons.some(([outer, ...holes]) =>
      ringContains(outer, x, y) && !holes.some(hole => ringContains(hole, x, y)));
  const district = Object.values(data.districts).find(([, shape]) => contains(shape));
  const province = district ? data.provinces[district[0]] : Object.values(data.provinces).find(contains);
  const subdistrict = district?.[2].find(contains);
  const name = (names: Names) => names[locale === 'th' ? 0 : 1] || names[0] || names[1];
  if (locale === 'th') {
    const local = subdistrict && name(subdistrict[0]);
    const area = district && name(district[1][0]);
    const region = province && name(province[0]);
    const title = local || area || region;
    const bangkok = district?.[0] === '10';
    const detail = [
      local && area && (bangkok ? 'เขต' : 'อ.') + area,
      (local || area) && region && (bangkok ? region : 'จ.' + region),
    ].filter(Boolean).join(' ');
    return title ? {title, detail} : null;
  }
  const [title, ...context] = [...new Set([subdistrict, district?.[1], province]
    .flatMap(shape => shape ? [name(shape[0])] : []).filter(Boolean))];
  return title ? {title, detail: context.join(' · ')} : null;
}
