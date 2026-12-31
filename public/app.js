import {Capacitor} from "@capacitor/core";
import {applyTheme,chooseTheme,setCarMode} from '../src/theme.ts';
const night=()=>document.documentElement.dataset.theme==='dark';
import { t, locale, chooseLanguage, updateLanguage, countryAt } from '../src/i18n.ts';
import {currentPark} from '../src/core/parks.ts';
import {showMarkers} from '../src/map/markers.ts';
import {installBundledAreas,installedAreas,areaSlots,pinAreas} from '../src/areas/install.ts';
import {prepareCache, terrainAttribution} from '../src/map/cache.ts';
import {terrainRequest} from '../src/map/terrain.ts';
import { demoTrip, emptyTrip, recentGrade, routeSegments, drawingPoints } from './trip.js';
import { integer, meters, kilometers } from '../src/format.ts';

const byId = id => document.getElementById(id);
import { openStore } from '../src/storage/web.ts';
import { migrate, legacyKey } from '../src/storage/legacy.ts';
import { initialState, reduceFix } from '../src/core/fixes.ts';
import { forgetTrip, saveTrip } from '../src/history/library.ts';
import { WebRecorder, fresh, gapTip } from '../src/recorder/web.ts';

import { createNativeRecorder,plugin } from '../src/recorder/native.ts';
let db, recorder, nativeMode = false;
let busy = true;
let history = [];
let selected = '';
let trip = emptyTrip();
let tip = false;
let pendingGap = 0;
let tipTimer;
let hiddenAt = null;
let recovery = null;
let loadVersion = 0;
let demo = null;
let position = null;
let live = initialState();
let screenLock = null;
let following = true;
let locating = false;
let locationDot;

let gpsState = 'idle';
let notice = '';
/** @type {(snapshot: import('../src/Drive').Snapshot) => void} */
let publish;
let mapRef;
let marker;
let mapFailed = false;
let offlineReady = false;
let tileFailures = 0;
let mapTimer;
let connectionLost = false;
let lastFixAt = null;
let parkFixes = [];
let areas = [];
let areaTrip;
let areaRevision = 0;
let activePin = null;
let removePins = [];
let drawnAreas, drawnMap, drawnLanguage;

function refreshAreas() {
  const revision = ++areaRevision;
  areaTrip = recorder?.recording || '';
  activePin = null;
  areas = [];
  installedAreas(areaTrip).then(packs => {
    if (revision !== areaRevision) return;
    areas = packs;
    render();
  }).catch(() => {
    if (revision === areaRevision) { notice ||= 'areaFailed'; render(); }
  });
}

function drawPins(map) {
  if (drawnAreas === areas && drawnMap === map && drawnLanguage === locale) return;
  removePins.forEach(remove => remove());
  drawnMap = map;
  drawnAreas = areas;
  drawnLanguage = locale;
  removePins = areas.map(area => showMarkers(map,area,(area,pin,choices) => {
    activePin = {area,pin,choices};
    render();
  }));
}

const currentTrip = () => demo ?? trip;
const currentPoint = () => demo ? demo.points.at(-1) : position ?? trip.points.at(-1);
const mapAvailable = () => !mapFailed;
const goodFix = () => recorder?.recording && position && fresh(lastFixAt, performance.now());
const gradeValue = () => demo ? recentGrade(demo) : goodFix() ? live.metrics.grade : null;
function setNotice(message) {
  notice = message;
  render();
}
function render() {
  const map = mapRef.current;
  if (!busy && areaTrip !== (recorder?.recording || '')) refreshAreas();
  const bounds = map?.getBounds();
  const active = currentTrip();
  const point = currentPoint();
  const good = Boolean(demo || goodFix());
  const ground = point?.altitude == null && goodFix() && mapAvailable() && map?.isSourceLoaded('dem')
    ? map.queryTerrainElevation([point.lon, point.lat]) : null;
  // MapLibre can also return zero with no DEM tile at the location.
  const terrain = Number.isFinite(ground) && ground !== 0;
  const gpsSource = point?.altitudeRef === 'MSL' ? 'GPS / MSL' : 'GPS / EGM96';
  const source = point?.altitude != null
    ? (demo ? t('sample') : !good ? t('last') + ' · ' + gpsSource
      : point.verticalAccuracy == null ? gpsSource : t('vertical') + ' ±' + meters(point.verticalAccuracy))
    : terrain ? t('model') : point ? t('unavailable') : '';
  const gpsLive = good && !demo && gpsState === 'accuracy';
  applyTheme(gpsLive ? position : undefined);
  publish({
    park: gpsLive ? currentPark(areas,parkFixes) : null,
    previewPins: !!bounds && areas.some(area => area.channel==='preview' &&
      area.pins.some(pin=>bounds.contains(pin.point))),
    activePin, location: gpsLive ? position : null, route: active.points, car: point ?? null,
    altitude: point?.altitude ?? (terrain ? ground / 1.5 : null),
    gpsAltitude: point?.altitude ?? null,
    heading: good && Number.isFinite(point?.heading) ? point.heading : null,
    offlineReady,
    grade: gradeValue(),
    speed: demo ? '36' : good && Number.isFinite(point?.speed) ? integer.format(point.speed * 3.6) : '—',
    distance: active.distance, count: active.points.length, low: active.low, high: active.high,
    datum: terrain ? t('ground') : t('sea'),
    source, notice: notice && t(notice), good,
    gps: demo ? t('demoGps') : gpsState === 'accuracy' ? 'GPS ±' + meters(position?.accuracy) : t(gpsState),
    busy: busy || Boolean(recovery), tip, selected,
    history: history.map(item=>({
      id:item.id, replayable:!item.legacy && !item.interrupted, label:item.legacy ? t('legacy') :
        new Date(item.started).toLocaleString(locale) + ' · ' + item.id.slice(0,6) + (item.interrupted ? ' · ' + t('gap') : '')
    })),
    interrupted: history.find(h => h.id === selected)?.interrupted ?? false,
    recording: Boolean(recorder?.recording), demo: Boolean(demo), online: navigator.onLine,
    mapVisible: mapAvailable(), canFollow: Boolean(mapAvailable() && map && !locating), following: following && good,
    retry: navigator.onLine && connectionLost
  });
}

function paint() {
  const active = currentTrip();
  drawMini(active);
  if (byId('details').open) drawProfile(active);
  if (!mapAvailable()) drawTrace(active);
  else if (!mapRef.current) initMap();
  else updateMap();
}

function initMap() {
  if (!globalThis.maplibregl) {
    mapFailed = true;
    render();
    return;
  }
  const point = currentPoint() ?? currentTrip().points.at(-1);
  try {
    maplibregl.addProtocol('doi', (request,controller) =>
      terrainRequest(request,controller,state => {
        if (mapRef.current === map) byId('map').dataset.terrain = state;
      }));
    const map = mapRef.current = new maplibregl.Map({
      container: 'map', attributionControl: false,
      center: point ? [point.lon, point.lat] : [98.487, 18.588],
      zoom: point ? 14 : 12, pitch: 65, maxPitch: 80,
      style: {
        version: 8,
        sources: {
          osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256,
            maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
          dem: { type: 'raster-dem', tiles: ['doi://{z}/{x}/{y}'],
            tileSize: 256, maxzoom: 14, encoding: 'terrarium', attribution: terrainAttribution +
              ' · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Sources</a>'  },
          trail: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
        },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': '#e5ece0' } },
          { id: 'osm', type: 'raster', source: 'osm', layout:{visibility:navigator.onLine?'visible':'none'} },
          { id: 'shade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.6 } },
          { id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#ff3b30', 'line-width': 5 } }
        ],
        terrain: { source: 'dem', exaggeration: 1.5 }, sky: {}
      }
    });
    const element = document.createElement('div');
    element.className = 'car';
    element.innerHTML='<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><path d="M24 9 37 36 24 30 11 36Z" fill="white" stroke="white" stroke-linejoin="round" stroke-width="1.4"/></svg>';
    marker = new maplibregl.Marker({ element, rotationAlignment: 'map', pitchAlignment: 'viewport' });

    const zoomPins = () => map.getContainer().classList.toggle('poi-names',map.getZoom()>=15);
    zoomPins();
    map.on('zoomend',zoomPins);
    drawPins(map);
    map.on('load',()=>{if(following&&currentPoint())centerMap(currentPoint(),0);render();});
    map.on('resize',()=>{if(following&&currentPoint())centerMap(currentPoint(),0);});
    map.on('moveend', render);
    map.on('movestart', event => { if (event.originalEvent) {following = false;render();} });
    map.on('idle', () => {
      if (!following || !mapAvailable()) return;
      const terrain = map.queryTerrainElevation(map.getCenter());
      if (Number.isFinite(terrain) && Math.abs(map.getCenterElevation() - terrain) > 2) {
        map.setCenterElevation(terrain);
      }
    });
    map.on('sourcedata', event => {
      if (event.sourceId === 'osm' && event.tile?.state === 'loaded') {
        tileFailures = 0;
        clearTimeout(mapTimer);
      }
      if (event.sourceId === 'dem' && event.isSourceLoaded && goodFix() && position.altitude === null) render();
    });
    map.on('error', event => {
      if (event.sourceId === 'osm' && ++tileFailures === 3) {
        clearTimeout(mapTimer);
        mapTimer = setTimeout(() => {
          connectionLost = tileFailures >= 3;
          render();
        }, 3500);
      }
    });
  } catch {
    mapFailed = true;
    render();
  }
}

function updateMap() {
  const map = mapRef.current;
  if (!map || !marker) return;
  drawPins(map);
  const points = currentTrip().points;
  const point = currentPoint() ?? points.at(-1);
  const lines = routeSegments(drawingPoints(points)).filter(segment => segment.length > 1)
    .map(segment => segment.map(sample => [sample.lon, sample.lat]));
  map.getSource('trail')?.setData({
    type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines }
  });
  if (point) {
    marker.setLngLat([point.lon, point.lat]).setRotation(point.heading ?? 0).addTo(map);
  } else {
    marker.remove();
  }
}
function centerMap(point, duration) {
  const map = mapRef.current;
  if (!mapAvailable() || !map || !point) return;
  // Anchor on the camera/follow row, leaving the attribution visible below.
  const height=map.getContainer().clientHeight;
  const top=Math.max(0,height-2*Math.min(78,Math.round(height*.28)));
  const camera = { padding:{top,bottom:0,left:0,right:0},center: [point.lon, point.lat], zoom: 15, pitch: 52, bearing: point.heading ?? map.getBearing() };
  if (!duration || !map.isStyleLoaded()) map.jumpTo(camera);
  else map.easeTo({ ...camera, duration });
}
function recoverMap() {
  const map = mapRef.current;
  if (!navigator.onLine) return;
  connectionLost = false;
  tileFailures = 0;
  clearTimeout(mapTimer);
  if (map) {
    removePins.forEach(remove => remove());
    removePins = [];
    marker?.remove();
    map.remove();
    mapRef.current = null;
  }
  render();
}

function surface(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return null;
  const scale = Math.min(devicePixelRatio || 1, 3);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return { ctx, width, height };
}
function drawTrace(active) {
  const points = active.points;
  byId('trace-text').hidden = points.length > 0;
  const canvas = byId('trace-canvas');
  const size = surface(canvas);
  if (!size || !points.length) return;
  const { ctx, width, height } = size;
  const lonScale = Math.cos(points[0].lat * Math.PI / 180);
  const xs = points.map(point => point.lon * lonScale);
  const ys = points.map(point => point.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min((width - 40) / Math.max(.0001, maxX - minX), (height - 40) / Math.max(.0001, maxY - minY));
  const x = point => width / 2 + (point.lon * lonScale - (minX + maxX) / 2) * scale;
  const y = point => height / 2 - (point.lat - (minY + maxY) / 2) * scale;
  ctx.strokeStyle = night() ? '#51deef' : '#08644f';
  ctx.lineWidth = 4;
  for (const segment of routeSegments(drawingPoints(points))) {
    ctx.beginPath();
    segment.forEach((point, i) => i ? ctx.lineTo(x(point), y(point)) : ctx.moveTo(x(point), y(point)));
    ctx.stroke();
  }
  const last = points.at(-1);
  ctx.beginPath();
  ctx.arc(x(last), y(last), 7, 0, Math.PI * 2);
  ctx.fillStyle = '#f5d780';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.stroke();
}
function drawMini(active) {
  const size = surface(byId('mini'));
  if (!size) return;
  const { ctx, width, height } = size;
  const points = active.points;
  const start = points[0]?.distance ?? 0;
  const length = active.distance - start || 1;
  const span = Math.max(active.high - active.low, 30);
  const x = point => (point.distance - start) / length * width;
  const y = point => height - 4 - (point.altitude - active.low) / span * (height - 18);
  ctx.fillStyle = night() ? '#508589' : '#3f8f6b';
  let previous;
  for (const point of points) {
    if (previous?.segment === point.segment && Number.isFinite(point.altitude)) {
      ctx.beginPath();
      ctx.moveTo(x(previous), height);
      ctx.lineTo(x(previous), y(previous));
      ctx.lineTo(x(point), y(point));
      ctx.lineTo(x(point), height);
      ctx.fill();
    }
    previous = Number.isFinite(point.altitude) ? point : null;
  }
  ctx.fillStyle = night() ? '#edf5f7' : '#38564c';
  ctx.font = '12px "Noto Sans","Noto Sans Thai",sans-serif';
  const range = active.low === null ? '' : `  ${t('low')} ${Math.round(active.low)}  ${t('high')} ${Math.round(active.high)} m`;
  ctx.fillText((active.distance / 1000).toFixed(1) + ' km' + range, 8, 12);
}

function drawProfile(active) {
  const data = active.points.filter(point => Number.isFinite(point.altitude));
  byId('chart-empty').hidden = data.length >= 2;
  const size = surface(byId('chart'));
  if (!size || data.length < 2) return;
  const { ctx, width, height } = size;
  const floor = Math.floor(Math.min(...data.map(point => point.altitude)) / 20) * 20;
  const ceiling = Math.max(floor + 40, Math.ceil(Math.max(...data.map(point => point.altitude)) / 20) * 20);
  const left = 55, right = width - 18, top = 19, bottom = height - 30;
  const start = active.points[0].distance;
  const span = Math.max(1, active.distance - start);
  const x = point => left + (point.distance - start) / span * (right - left);
  const y = point => bottom - (point.altitude - floor) / (ceiling - floor) * (bottom - top);
  ctx.font = '12px "Noto Sans","Noto Sans Thai",sans-serif';
  ctx.fillStyle = night() ? '#b6c9d5' : '#4c6259';
  ctx.strokeStyle = '#d7dfd4';
  for (let i = 0; i <= 4; i++) {
    const level = floor + (ceiling - floor) * i / 4;
    const row = y({ altitude: level });
    ctx.beginPath();
    ctx.moveTo(left, row);
    ctx.lineTo(right, row);
    ctx.stroke();
    ctx.fillText(meters(level), 0, row + 4);
  }
  ctx.fillText(kilometers(start) + ' ' + t('km'), left, height - 8);
  ctx.textAlign = 'right';
  ctx.fillText(kilometers(active.distance) + ' ' + t('km'), right, height - 8);
  ctx.lineWidth = 3;
  ctx.strokeStyle = night() ? '#51deef' : '#08644f';
  let previous = null;
  for (const point of active.points) {
    if (previous?.segment === point.segment && Number.isFinite(point.altitude)) {
      ctx.beginPath();
      ctx.moveTo(x(previous), y(previous));
      ctx.lineTo(x(point), y(point));
      ctx.stroke();
    }
    previous = Number.isFinite(point.altitude) ? point : null;
  }
}

async function keepScreenOn() {
  if (!recorder?.recording || document.hidden || !navigator.wakeLock || screenLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!recorder?.recording || screenLock) { await lock.release(); return; }
    screenLock = lock;
    lock.addEventListener('release', () => { if (screenLock === lock) screenLock = null; });
  } catch {}
}
function toggleDemo() {
  demo = demo ? null : demoTrip();
  if (demo) demo.points.at(-1).heading = 0;
  render();
  centerMap(currentPoint() ?? trip.points.at(-1), 0);
}
function follow() {
  following = true;
  if (demo || goodFix()) {
    centerMap(currentPoint(),400);
    render();
    return;
  }
  if (locating || !navigator.geolocation) return;
  // A manual location check never creates a trip or changes a recorded fix.
  locating = true;
  const map=mapRef.current;
  const finish=coords=>{
    locating=false;
    if(map===mapRef.current && !demo && following && !goodFix()){
      if(coords){
        const {latitude:lat,longitude:lon}=coords;
        locationDot?.remove();
        const dot=document.createElement('div');
        dot.className='location-dot';
        locationDot=new maplibregl.Marker({element:dot}).setLngLat([lon,lat]).addTo(map);
        const current=locationDot;
        setTimeout(()=>current.remove(),15000);
        applyTheme({lat,lon});
        centerMap({lat,lon},400);
        if(notice==='locateFailed')notice='';
      }else notice ||= 'locateFailed';
    }
    render();
  };
  render();
  navigator.geolocation.getCurrentPosition(p=>finish(p.coords),()=>finish(null),
    {enableHighAccuracy:true,timeout:10000,maximumAge:3000});
}

function project(state) {
  live = state;
  const fix = state.accepted;
  const m = state.metrics;
  if (!fix) return;
  locationDot?.remove();
  locationDot=undefined;
  position = {lat:fix.lat,lon:fix.lon,altitude:m.altitude,altitudeRef:fix.altitudeRef,verticalAccuracy:fix.verticalAccuracyM,
    heading:m.continuousHeading,speed:m.kmh === null ? null : m.kmh/3.6,accuracy:fix.accuracyM,
    segment:fix.segmentId,distance:m.distance};
  trip.points.push(position);
  Object.assign(trip,{distance:m.distance,low:m.low,high:m.high,segment:fix.segmentId});
}

function clearTrip() {
  trip = emptyTrip();
  live = initialState();
  position = null;
  lastFixAt = null;
  parkFixes = [];
  pendingGap = 0;
  clearTimeout(tipTimer);
  tip = false;
}

async function load(id) {
  const version = ++loadVersion;
  const data = id && await recorder.readTrip(id);
  if (version !== loadVersion || recorder.recording) return;
  clearTrip();
  selected = id;
  if (data?.legacy) {
    trip.points = data.legacy.points;
    trip.distance = trip.points.at(-1).distance;
    for (const {altitude} of trip.points) if (Number.isFinite(altitude)) {
      trip.low = Math.min(trip.low ?? altitude,altitude);
      trip.high = Math.max(trip.high ?? altitude,altitude);
    }
  } else if (data) {
    for (const fix of data.fixes) project(reduceFix(live,fix));
  }
  gpsState = !data ? 'idle' : data.trip.state === 'interrupted'
    ? 'interrupted' : 'saved';
  centerMap(currentPoint(),0);
}

let observing = false;
async function refresh(id) {
  const status = await recorder.status();
  observing = !nativeMode && Boolean(status.tripId);
  await loadHistory();
  await load(history.find(h => h.id === id)?.id ?? history[0]?.id ?? '');
  if (observing) gpsState = 'otherTab';
}

async function loadHistory() {
  history = (await recorder.list()).filter(t => t.state !== 'recording' && t.source !== 'demo').map(item => ({
    id:item.id, interrupted:item.state === 'interrupted', legacy:item.source === 'legacy', started:item.startedUTC
  }));
}

async function control(work) {
  if (recovery) await recovery;
  if (busy) return;
  busy = true;
  notice = '';
  render();
  try { await work(); }
  catch (error) {
    notice = nativeMode ? (error.message === 'permission' ? 'precise' : 'nativeError') :
      error.message === 'legacyCleanup' ? 'legacyCleanup' :
      error.message === 'active' ? 'active' :
      'webError';
  } finally { busy = false; render(); }
}

function onEvent({state,received,error,more,attached}) {
  if (attached) {
    ++loadVersion;
    clearTrip();
    demo = null;
    selected = attached;
    notice = '';
    gpsState = 'searching';
    following = true;
    keepScreenOn();
  } else if (state) {
    if (state.accepted) parkFixes = [...parkFixes.slice(-1),state.accepted];
    project(state);
    if (more) return;
    if (!nativeMode && hiddenAt !== null) pendingGap = Math.max(pendingGap, received - (lastFixAt ?? hiddenAt));
    lastFixAt = received;
    if (fresh(received,performance.now())) updateLanguage(countryAt(position.lat,position.lon));
    gpsState = 'accuracy';
    if (following) centerMap(position,600);
  } else if (error === 'signal') {
    parkFixes = [];
    gpsState = 'retryGps';
  } else {
    screenLock?.release().catch(() => {});
    const message = nativeMode && error === 'permission' ? 'appPermission' :
      error === 'interrupted' ? 'recordingGap' :
      error === 'permission' ? 'sitePermission'
      : error === 'lost' ? 'lost' : 'noSpace';
    // Block retry until the failed writer's history has finished loading.
    recovery = refresh(selected).catch(() => { notice = message; }).finally(() => {
      recovery = null;
      render();
    });
    setNotice(message);
  }
  render();
}

function record(resume = false) {
  return control(async () => {
    if (recorder?.recording) {
      const id = recorder.recording;
      await recorder.stop(id);
      screenLock?.release().catch(() => {});
      if (!recovery) await refresh(id);
      return;
    }
    if (!nativeMode && (!navigator.geolocation || !isSecureContext)) {
      notice = 'https';
      return;
    }
    ++loadVersion;
    // Snapshot before requesting GPS. Optional coverage must never prevent recording.
    const versions = resume ? undefined : await areaSlots().then(rows=>rows.map(s=>s.current)).catch(()=>[]);
    const id = resume ? await recorder.resume(selected) : await recorder.start(crypto.randomUUID(),undefined,versions);
    demo = null;
    if (!resume || nativeMode) clearTrip();
    selected = id;
    gpsState = 'searching';
    following = true;
    keepScreenOn();
    if (!resume) await pinAreas(id,versions).catch(()=>{notice='areaFailed';});
  });
}

function reset() {
  if (!confirm(t('confirmDelete'))) return;
  return control(async () => {
    const id = selected;
    await recorder.remove(id,true);
    await forgetTrip(id).catch(()=>{ notice='libraryError'; });
    await refresh();
  });
}

export const actions = {
  choosePin: pin => { activePin = {...activePin,pin}; render(); },
  dismissPin: () => { activePin = null; render(); },
  theme: value => { chooseTheme(value); render(); },
  language: value => { chooseLanguage(value); render(); },
  record: () => record(), resume: () => record(true),
  readTrip: id => recorder.readTrip(id),
  saveTrip: async data => {
    if (busy || recovery || recorder.recording) throw Error('active');
    busy = true;
    render();
    try {
      await saveTrip(recorder,data);
      await refresh(data.trip.id);
    } finally { busy = false; render(); }
  },
  select: id => control(() => load(id)),
  finish: () => control(async () => { await recorder.closeInterrupted(selected); await refresh(selected); }),
  demo: toggleDemo, reset, follow, retry: recoverMap, paint,
  profile: () => drawProfile(currentTrip())
};

export function start(ref, onSnapshot, {appsPublished = false, native = false} = {}) {
  updateLanguage();
  const refreshTheme=()=>{if(!document.hidden && applyTheme())render();};
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',refreshTheme);
  setInterval(refreshTheme,60000);
  window.addEventListener('languagechange', () => { updateLanguage(); render(); });
  nativeMode = native;
  mapRef = ref;
  publish = onSnapshot;
  if(Capacitor.getPlatform()==='android'){
    const syncCar=async()=>{
      const state=await plugin.execute({op:'carTheme'}).catch(()=>null);
      setCarMode(state?.mode??'auto');
      refreshTheme();
    };
    window.addEventListener('carThemeChanged',syncCar);
    document.addEventListener('visibilitychange',syncCar);
    syncCar();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = performance.now(); return; }
    if (native) syncNative();
    else if (hiddenAt !== null && recorder?.recording) {
      pendingGap = Math.max(pendingGap, performance.now() - (lastFixAt ?? hiddenAt));
      showTip();
    }
    hiddenAt = null;
    keepScreenOn();
    render();
  });
  async function showTip() {
    if (!pendingGap || notice || !recorder?.recording || document.hidden) return;
    const id = recorder.recording;
    const gap = pendingGap;
    pendingGap = 0;
    const duration = await gapTip(db,id,gap,appsPublished,Boolean(notice)).catch(() => 0);
    if (duration && recorder.recording === id) {
      tip = true;
      render();
      tipTimer = setTimeout(() => { tip = false; render(); }, duration);
    }
  }
  window.addEventListener('areas-changed', () => {
    if (!recorder?.recording) refreshAreas();
  });
  window.addEventListener('online', recoverMap);
  window.addEventListener('offline', () => {
    mapRef.current?.setLayoutProperty('osm','visibility','none');
    render();
  });
  window.addEventListener('resize', render);
  function syncNative() {
    if (!busy && recorder?.needsSync && !document.hidden) {
      recorder.heartbeat().catch(() => setNotice('readError'));
    }
  }
  setInterval(() => {
    if (native) syncNative();
    else showTip();
    if (recorder?.recording && lastFixAt !== null && !goodFix() && gpsState !== 'gpsLost') {
      parkFixes = [];
      gpsState = 'gpsLost';
      render();
    }
  }, 1000);
  if (!native) setInterval(async () => {
    if (recorder?.recording) await recorder.heartbeat();
    else if (observing && !busy && !recovery && !(await recorder.status()).tripId && !recorder.recording)
      await control(() => refresh());
  },10000);
  prepareCache().then(status=>{
    offlineReady = status.shell;
    render();
  });
  render();
  async function initialize() {
    if (native) {
      recorder = createNativeRecorder(undefined,onEvent);
      gpsState = 'searching';
      await recorder.attach();
      if (recorder.recording) {
        selected = recorder.recording;
        await loadHistory();
        const {areas} = await recorder.status();
        if (areas) await pinAreas(selected,areas).catch(()=>{notice='areaFailed';});
        keepScreenOn();
      } else await refresh();
      return;
    }
    db = await openStore();
    recorder = new WebRecorder(db,navigator.geolocation,onEvent);
    try { await migrate(db,localStorage.getItem(legacyKey)); }
    catch { notice = 'migration'; }
    await refresh();
  }
  // Do not gate GPS on a network request. Seed both local packs before the
  // first Start can snapshot versions, in parallel with recorder recovery.
  const seed = installBundledAreas(__AREA_BUNDLE__).catch(() => { notice ||= 'areaFailed'; });
  Promise.all([seed, initialize().catch(() => { notice = native ? 'nativeStorage' : 'webStorage'; })])
    .finally(() => { busy = false; render(); });
}
