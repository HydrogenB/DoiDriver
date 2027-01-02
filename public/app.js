import {drawVehicle,vehicle,color,arrowPath} from '../src/map/vehicle.ts';
import {vehicleLayer} from '../src/map/vehicle-layer.ts';
import {Capacitor} from "@capacitor/core";
import {applyTheme,chooseTheme,setCarMode} from '../src/theme.ts';
const night=()=>document.documentElement.dataset.theme==='dark';
const hillshadeStrength=()=>night()?0.24:0.6;
import { t, locale, chooseLanguage, updateLanguage, countryAt } from '../src/i18n.ts';
import {placeAt} from '../src/map/current-place.ts';
import {currentPark, parkForPosition} from '../src/core/parks.ts';
import {readPinVisibility,savePinVisibility,showMarkers} from '../src/map/markers.ts';
import {recentRouteBounds} from '../src/map/overview.ts';
import {drawProfileAnnotations,drawSpeedKey,speedColor,speedKnown,speedRange} from '../src/map/profile-annotations.ts';
import {profileAxisCandidates, profileLandmarks} from '../src/map/profile-places.ts';
import {installBundledAreas,installedAreas,areaSlots,pinAreas} from '../src/areas/install.ts';
import {prepareCache, terrainAttribution} from '../src/map/cache.ts';
import {terrainRequest} from '../src/map/terrain.ts';
import {retryTile,roadTileRequest,waitForTileView} from '../src/map/tile-retry.ts';
import { demoTrip, emptyTrip, recentGrade, routeSegments, drawingPoints, distanceBetween, travelHeading } from './trip.js';
import { integer, meters, kilometers } from '../src/format.ts';

const byId = id => document.getElementById(id);
import { openStore } from '../src/storage/web.ts';
import { migrate, legacyKey } from '../src/storage/legacy.ts';
import { initialState, reduceFix } from '../src/core/fixes.ts';
import {recording as obdRecording} from '../src/obd/session.ts';
import {append,enrich} from '../src/obd/store.ts';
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
const mapViews = {
  perspective:{pitch:65,zoom:15},
  north:{pitch:0,zoom:15},
  overview:{pitch:65,zoom:12.5}
};
const mapViewOrder = ['perspective','north','overview'];
let mapView = 'perspective';
let idleHeadingEnabled = false;
let headingWatch = null;
let headingWatchEpoch = 0;
let deviceFixTime = 0;
let locating = false;
let devicePosition = null;
let thaiPlaces, placesRequest, placesRetryAt = 0;
let namedPosition, namedLocale, placeLabel;
const profileAreaNames = new WeakMap();
const placeRefreshMs = 15000;

function freshPlaceFix() {
  return !demo && devicePosition && Date.now() - deviceFixTime <= 2 * placeRefreshMs
    ? devicePosition : null;
}

function livePlace(fix) {
  if (!thaiPlaces || !fix || !(fix.accuracy > 0 && fix.accuracy <= 150)) return null;
  if (namedPosition?.lat !== fix.lat || namedPosition?.lon !== fix.lon || namedLocale !== locale) {
    namedPosition = fix;
    namedLocale = locale;
    placeLabel = placeAt(thaiPlaces,fix.lon,fix.lat);
  }
  return placeLabel;
}

function loadPlaces() {
  if (thaiPlaces || placesRequest || Date.now() < placesRetryAt) return;
  placesRequest = fetch('/places/th.json').then(response => {
    if (!response.ok) throw Error('Place data unavailable');
    return response.json();
  }).then(data => {
    thaiPlaces = data;
    render();
  }).catch(() => { placesRetryAt = Date.now() + placeRefreshMs; })
    .finally(() => { placesRequest = null; });
}
let profilePoint = null;

let gpsState = 'idle';
let notice = '';
/** @type {(snapshot: import('../src/Drive').Snapshot) => void} */
let publish;
let mapRef;
let marker,boundary;
let drawnTrail, drawnVehicle;
const lastMapKey = 'doidriver-last-map-fix';
const savedMapLifetime = 7 * 86400000;
let savedMapAt = 0;

function readMapFix() {
  try {
    const fix = JSON.parse(localStorage.getItem(lastMapKey) ?? 'null');
    const age = Date.now() - fix?.savedAt;
    if (age >= 0 && age < savedMapLifetime && Number.isFinite(fix.lat) && Math.abs(fix.lat) <= 85 &&
        Number.isFinite(fix.lon) && Math.abs(fix.lon) <= 180) return fix;
  } catch { /* Storage can be unavailable. */ }
  return null;
}

const startupMapFix = readMapFix();
function rememberMapFix(fix) {
  const now=Date.now();
  if (!(fix.accuracy > 0 && fix.accuracy <= 50) || now-savedMapAt < 5000) return;
  savedMapAt=now;
  try {
    localStorage.setItem(lastMapKey,JSON.stringify({
      lat:Math.round(fix.lat*100000)/100000,lon:Math.round(fix.lon*100000)/100000,
      heading:fix.heading,savedAt:now
    }));
  } catch { /* Map navigation still works without storage. */ }
}
let mapFailed = false;
let offlineReady = false;
let lastFixAt = null;
let parkFixes = [];
let areas = [];
let areaTrip;
let areaRevision = 0;
let activePin = null;
let removePins = [];
let drawnRegion, drawnAreas, drawnMap, drawnLanguage, drawnPinVisibility;
let pinVisibility=readPinVisibility();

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

function parkBorders(){
  return {type:'FeatureCollection',features:areas.flatMap(area=>area.parks.map(park=>({
    type:'Feature',properties:park.name,geometry:{type:'MultiLineString',coordinates:park.polygon}
  })))};
}

function syncLocalRoads(map){
  const source=map.getSource('local-roads');
  if(!source)return;
  const bounds=map.getBounds();
  const coordinates=navigator.onLine?[]:areas.filter(({bounds:[w,s,e,n]})=>
    bounds.getWest()<=e && bounds.getEast()>=w && bounds.getSouth()<=n && bounds.getNorth()>=s)
    .flatMap(area=>area.edges.map(edge=>edge.path));
  source.setData({type:'FeatureCollection',features:coordinates.length?[
    {type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates}}
  ]:[]});
}

function drawPins(map) {
  const bounds=map.getBounds();
  const nearby=areas.filter(({bounds:[w,s,e,n]})=>
    bounds.getWest()<=e && bounds.getEast()>=w && bounds.getSouth()<=n && bounds.getNorth()>=s);
  const region=nearby.map(pack=>pack.id).join(',');
  if (drawnRegion === region && drawnAreas === areas && drawnMap === map && drawnLanguage === locale &&
      drawnPinVisibility === pinVisibility) return;
  removePins.forEach(remove => remove());
  if (drawnAreas !== areas || drawnMap !== map) map.getSource('boundaries')?.setData(parkBorders());
  if(!navigator.onLine)syncLocalRoads(map);
  drawnPinVisibility=pinVisibility;
  drawnMap = map;
  drawnAreas = areas;
  drawnLanguage = locale;
  drawnRegion=region;
  removePins = nearby.map(area => showMarkers(map,area,pinVisibility,(area,pin,choices) => {
    boundary=null;
    activePin = {area,pin,choices};
    render();
  }));
}

const currentTrip = () => demo ?? trip;
const mapPoint = () => profilePoint ?? (demo || recorder?.recording ? currentPoint() : devicePosition ?? currentPoint());
const vehiclePoint = () => profilePoint ?? (demo || recorder?.recording ? currentPoint() : devicePosition);
const currentPoint = () => demo ? demo.points.at(-1) : position ?? trip.points.at(-1);
const mapAvailable = () => !mapFailed;
const goodFix = () => recorder?.recording && position && fresh(lastFixAt, performance.now());
const gradeValue = () => demo ? recentGrade(demo) : goodFix() ? live.metrics.grade : null;
function setNotice(message) {
  notice = message;
  render();
}
function render() {
  void obdRecording(recorder?.recording||'');
  const map = mapRef.current;
  if (!busy && areaTrip !== (recorder?.recording || '')) refreshAreas();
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
  const placeFix = freshPlaceFix();
  const idleParkName = !recorder?.recording && placeFix
    ? parkForPosition(areas,{lat:placeFix.lat,lon:placeFix.lon,accuracyM:placeFix.accuracy})?.name
    : null;
  applyTheme(gpsLive ? position : undefined);
  publish({
    park: gpsLive ? currentPark(areas,parkFixes) : null,
    idleParkName:idleParkName??null,
    currentPlace:livePlace(placeFix),
    boundaryName:boundary??null,
    activePin, location: gpsLive ? position : null, route: active.points, car: point ?? null,
    altitude: point?.altitude ?? (terrain ? ground / 1.5 : null),
    gpsAltitude: point?.altitude ?? null,
    heading: good && Number.isFinite(point?.heading) ? point.heading :
      !recorder?.recording ? devicePosition?.heading ?? null : null,
    mapBearing:map?.getBearing()??0,
    mapView, pinVisibility,
    offlineReady,
    profilePoint,
    profileSeekable:hasProfile(active.points),
    grade: gradeValue(),
    speed: demo ? '36' : good && Number.isFinite(point?.speed) ? integer.format(point.speed * 3.6) : '—',
    distance: active.distance, count: active.points.length, low: active.low, high: active.high,
    datum: terrain ? t('ground') : t('sea'),
    source, notice: notice && t(notice), good,
    gps: demo ? t('demoGps') : gpsState === 'accuracy' ? 'GPS ±' + meters(position?.accuracy) : t(gpsState),
    busy: busy || Boolean(recovery), tip, selected,
    history: history.map(item=>({
      id:item.id, started:item.started, interrupted:item.interrupted, replayable:!item.legacy && !item.interrupted, label:item.legacy ? t('legacy') :
        new Date(item.started).toLocaleString(locale) + ' · ' + item.id.slice(0,6) + (item.interrupted ? ' · ' + t('gap') : '')
    })),
    interrupted: history.find(h => h.id === selected)?.interrupted ?? false,
    recording: Boolean(recorder?.recording), demo: Boolean(demo), online: navigator.onLine,
    mapVisible: mapAvailable(), canFollow: Boolean(mapAvailable() && map && !locating), following: following && good
  });
}

function paint() {
  const active = currentTrip();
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
  const point = devicePosition ?? startupMapFix ?? mapPoint();
  try {
    const visible = () => !document.hidden && byId('details')?.dataset.page === 'map';
    maplibregl.addProtocol('doi', (request,controller) => retryTile(
      () => terrainRequest(request,controller,state => {
        if (mapRef.current === map) byId('map').dataset.terrain = state;
      },()=>waitForTileView(controller.signal,visible)), controller.signal, visible));
    maplibregl.addProtocol('doi-road',(request,controller)=>roadTileRequest(request,controller,visible));
    const map = mapRef.current = new maplibregl.Map({
      container: 'map', attributionControl: false,
      center: point ? [point.lon, point.lat] : [98.487, 18.588],
      zoom: point ? mapViews[mapView].zoom : 12, pitch: mapViews[mapView].pitch, maxPitch: 80,
      bearing: mapView==='perspective' && Number.isFinite(point?.heading) ? point.heading : 0,
      style: {
        version: 8,
        sources: {
          osm: { type: 'raster', tiles: ['doi-road://{z}/{x}/{y}'], tileSize: 256,
            maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
          dem: { type: 'raster-dem', tiles: ['doi://{z}/{x}/{y}'],
            tileSize: 256, maxzoom: 14, encoding: 'terrarium', attribution: terrainAttribution +
              ' · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Sources</a>'  },
          'local-roads':{type:'geojson',data:{type:'FeatureCollection',features:[]}},
          boundaries:{type:'geojson',data:parkBorders()},
          trail: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
        },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': '#e5ece0' } },
          { id: 'osm', type: 'raster', source: 'osm', layout:{visibility:navigator.onLine?'visible':'none'} },
          { id: 'shade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': hillshadeStrength() } },
          {id:'local-casing',type:'line',source:'local-roads',minzoom:10,paint:{'line-color':'#687d72','line-width':['interpolate',['linear'],['zoom'],10,1,16,7]}},
          {id:'local-street',type:'line',source:'local-roads',minzoom:10,paint:{'line-color':'#fffdf1','line-width':['interpolate',['linear'],['zoom'],10,.5,16,5]}},
          {id:'boundary-base',type:'line',source:'boundaries',paint:{'line-width':5,'line-color':'#eaffdc','line-opacity':.88}},
          {id:'boundary',type:'line',source:'boundaries',paint:{'line-width':3,'line-color':'#076441','line-dasharray':[4,2]}},
          { id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#ff3b30', 'line-width': 5 } }
        ],
        terrain: { source: 'dem', exaggeration: 1.5 }, sky: {}
      }
    });
    if (point) map.jumpTo({padding:mapPadding(map)});
    const drive = byId('drive');
    // The camera bearing is screen-up; its inverse points to true north.
    // Update only the needle, with no app render on intermediate camera frames.
    const syncNorth = () => drive.style.setProperty('--map-north-angle',(-map.getBearing())+'deg');
    map.on('rotate',syncNorth);
    syncNorth();
    lockMapRotation(map);
    const element = document.createElement('div');
    element.className = 'car';
    element.setAttribute('role','img');
    const namespace = 'http://www.w3.org/2000/svg';
    const arrow = document.createElementNS(namespace,'svg');
    arrow.setAttribute('viewBox','0 0 32 32');
    arrow.setAttribute('aria-hidden','true');
    const head = document.createElementNS(namespace,'path');
    head.setAttribute('d',arrowPath);
    arrow.append(head);
    element.append(arrow);
    marker = new maplibregl.Marker({element,rotationAlignment:'map',pitchAlignment:'viewport'});
    map.on('style.load',()=>map.addLayer(vehicleLayer(vehiclePoint,maplibregl.MercatorCoordinate)));

    const zoomPins = () => {
      const visible=map.getZoom()>=14.5;
      map.getContainer().classList.toggle('poi-visible',visible);
      map.getContainer().classList.toggle('poi-names',map.getZoom()>=15);
      if (!visible && activePin) { activePin=null; render(); }
    };
    zoomPins();
    map.on('zoom',zoomPins);
    drawPins(map);
    map.on('click',event=>{
      if(event.originalEvent.target.closest?.('.poi'))return;
      const {x,y}=event.point;
      const hit=map.queryRenderedFeatures([[x-12,y-12],[x+12,y+12]],{layers:['boundary-base']})[0];
      boundary=hit?.properties;
      activePin=null;
      render();
    });
    map.on('load',()=>{
      if(!navigator.onLine)syncLocalRoads(map);
      map.setLayoutProperty('osm','visibility',navigator.onLine?'visible':'none');
      map.getSource('boundaries')?.setData(parkBorders());
      if (following && (devicePosition || !startupMapFix)) centerMap(mapPoint(),0);
      render();
    });
    map.on('resize',()=>{if(following&&mapPoint())centerMap(mapPoint(),0);});
    map.on('moveend', render);
    map.on('movestart', event => { if (event.originalEvent) {following = false;syncHeadingWatch();render();} });
    map.on('idle', () => {
      if (!following || !mapAvailable()) return;
      const terrain = map.queryTerrainElevation(map.getCenter());
      if (Number.isFinite(terrain) && Math.abs(map.getCenterElevation() - terrain) > 2) {
        map.setCenterElevation(terrain);
      }
    });
    map.on('sourcedata', event => {
      if (event.sourceId === 'dem' && event.isSourceLoaded && goodFix() && position.altitude === null) render();
    });
  } catch {
    mapFailed = true;
    render();
  }
}

function updateMap() {
  const map = mapRef.current;
  if (!map || !marker) return;
  const shade=hillshadeStrength();
  if(map.getLayer('shade') && map.getPaintProperty('shade','hillshade-exaggeration')!==shade)
    map.setPaintProperty('shade','hillshade-exaggeration',shade);
  drawPins(map);
  const points = currentTrip().points;
  const point = vehiclePoint();
  const source = map.getSource('trail');
  if (source && (drawnTrail?.source !== source || drawnTrail.points !== points || drawnTrail.count !== points.length)) {
    const lines = routeSegments(drawingPoints(points)).filter(segment => segment.length > 1)
      .map(segment => segment.map(sample => [sample.lon, sample.lat]));
    source.setData({type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates:lines}});
    drawnTrail = {source, points, count:points.length};
  }
  if (point) {
    const element = marker.getElement();
    const fill = color(vehicle.paint);
    const label = t(profilePoint?'profileInspect':'currentPosition');
    if (drawnVehicle?.marker !== marker || drawnVehicle.point !== point || drawnVehicle.kind !== vehicle.kind ||
        drawnVehicle.fill !== fill || drawnVehicle.label !== label) {
      element.setAttribute('aria-label',label);
      element.dataset.kind=vehicle.kind;
      element.style.color=fill;
      marker.setLngLat([point.lon,point.lat]).setRotation(point.heading??0);
      drawnVehicle={marker,point,kind:vehicle.kind,fill,label};
    }
    if (!element.isConnected) marker.addTo(map);
  } else if (drawnVehicle) {
    marker.remove();
    drawnVehicle = null;
  }
}

function mapPadding(map) {
  return {top: Math.round(map.getContainer().clientHeight * .28),bottom:0,left:0,right:0};
}
function cameraForPoint(map,point) {
  const center=[point.lon,point.lat];
  const padding=mapPadding(map);
  if (mapView==='overview') {
    const points=currentTrip().points;
    const last=points.at(-1);
    if (last && (demo || recorder?.recording || distanceBetween(last,point)<=750)) {
      const minZoom=11.25;
      let windowMeters=18000;
      for (let attempt=0; attempt<3; attempt++) {
        const bounds=recentRouteBounds(points,point,windowMeters);
        const fit=bounds && map.cameraForBounds(bounds,{
          bearing:0,maxZoom:mapViews.overview.zoom,
          padding:{top:65,bottom:48,left:34,right:44}
        });
        if (!fit) break;
        if (fit.zoom>=minZoom || attempt===2) {
          return {...fit,padding,zoom:Math.max(minZoom,fit.zoom),pitch:mapViews.overview.pitch};
        }
        // Tighten the length of history instead of zooming out past road detail.
        windowMeters*=Math.min(.85,2**(fit.zoom-minZoom));
      }
    }
  }
  return {center,padding,...mapViews[mapView],bearing:mapView==='perspective'?point.heading??map.getBearing():0};
}
let pendingCenter = false;
function centerMap(point, duration) {
  const map = mapRef.current;
  if (!mapAvailable() || !map || !point) return;
  const panel = byId('details');
  pendingCenter = panel?.dataset.page !== 'map' || panel.dataset.level === '2';
  if (pendingCenter) return;
  const camera = profilePoint === point ? {center:[point.lon,point.lat],padding:mapPadding(map)} :
    cameraForPoint(map,point);
  if (!duration || !map.isStyleLoaded()) map.jumpTo(camera);
  else map.easeTo({ ...camera, duration });
}
let pendingMapRecovery=false;
function recoverMap() {
  const map=mapRef.current;
  if (map && (document.hidden || byId('details')?.dataset.page!=='map')) {
    pendingMapRecovery=true;
    render();
    return;
  }
  pendingMapRecovery=false;
  if (map?.getLayer('osm') && map.getLayoutProperty('osm','visibility')==='none') {
    syncLocalRoads(map);
    map.setLayoutProperty('osm','visibility','visible');
  }
  if (map?.getSource('dem')) map.refreshTiles('dem');
  if (!map) mapFailed=false;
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
  ctx.strokeStyle = night() ? '#82e3ad' : '#08644f';
  ctx.lineWidth = 4;
  for (const segment of routeSegments(drawingPoints(points))) {
    ctx.beginPath();
    segment.forEach((point, i) => i ? ctx.lineTo(x(point), y(point)) : ctx.moveTo(x(point), y(point)));
    ctx.stroke();
  }
  const last = points.at(-1);
  drawVehicle(ctx,x(last),y(last),38,last.heading??0);
}
function hasProfile(points) {
  let found = 0;
  return points.some(point=>Number.isFinite(point.altitude) && ++found === 2);
}

function inspectProfile(fraction) {
  const {points,distance} = currentTrip();
  if (!points.length) return;
  const target = points[0].distance + Math.max(0,Math.min(1,fraction)) *
    Math.max(1,distance-points[0].distance);
  let nearest = null;
  for (const point of points) {
    if (!Number.isFinite(point.altitude)) continue;
    if (!nearest || Math.abs(point.distance-target) <= Math.abs(nearest.distance-target)) nearest = point;
  }
  if (!nearest || nearest === profilePoint) return;
  profilePoint = nearest;
  centerMap(profilePoint,0);
  render();
}

function inspectTripSample(point) {
  profilePoint = point ? {
    lat:point.lat,lon:point.lon,altitude:point.altitude,utcMs:point.utcMs,
    distance:point.distance,grade:point.grade,speed:point.kmh === null ? null : point.kmh/3.6
  } : null;
  render();
}

function clearProfile() {
  if (!profilePoint) return;
  profilePoint = null;
  if (following) centerMap(mapPoint(),0);
  render();
}

function profileAreaName(point) {
  if (!thaiPlaces) return null;
  const known = profileAreaNames.get(point);
  if (known?.locale === locale) return known.name;
  const name = placeAt(thaiPlaces,point.lon,point.lat)?.title ?? null;
  profileAreaNames.set(point,{locale,name});
  return name;
}

function drawProfile(active) {
  const canvas = byId('chart'), empty = byId('chart-empty');
  if (!canvas || !empty) return;
  const points = active.points;
  const data = points.filter(point=>Number.isFinite(point.altitude));
  empty.hidden = data.length >= 2;
  canvas.setAttribute('aria-label',t('profile'));
  const size = surface(canvas);
  if (!size || data.length < 2) return;
  loadPlaces();
  const {ctx,width,height} = size;
  const peak = data.reduce((a,b)=>a.altitude>=b.altitude?a:b);
  const low = data.reduce((a,b)=>a.altitude<=b.altitude?a:b);
  const floor = Math.floor(low.altitude/20)*20;
  const ceiling = Math.max(floor+40,Math.ceil(peak.altitude/20)*20);
  const range = speedRange(points);
  const left = 54, right = width-14, top = range?24:13, bottom = height-24;
  const bounds = {left,right,top,bottom};
  if (right<=left || bottom<=top) return;
  const start = points[0].distance;
  const span = Math.max(1,active.distance-start);
  const x = point=>left+(point.distance-start)/span*(right-left);
  const y = point=>bottom-(point.altitude-floor)/(ceiling-floor)*(bottom-top);
  const dark = night();
  const noSpeed = dark?'#a4beb2':'#57746b';
  ctx.font = '11px "Noto Sans Thai","Noto Sans",sans-serif';
  ctx.strokeStyle = dark?'#bad4c222':'#102c271e';
  ctx.fillStyle = dark?'#b5cec0':'#415d52';
  for (let i=0;i<=2;i++) {
    const altitude = floor+(ceiling-floor)*i/2;
    const row = y({altitude});
    ctx.beginPath();ctx.moveTo(left,row);ctx.lineTo(right,row);ctx.stroke();
    ctx.fillText(meters(altitude),0,row+4,left-5);
  }
  if (range) {
    drawSpeedKey(ctx,bounds,dark,range);
    ctx.fillStyle = dark?'#b5cec0':'#415d52';
  }
  const labels = profileAxisCandidates(points,profileLandmarks(points,areas,locale),profileAreaName);
  const labelWidth = Math.min(110,(right-left)*.45);
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(locale) : null;
  const drawn = [];
  ctx.textAlign = 'center';
  for (const {name,point} of labels) {
    if (drawn.length >= (width<420 ? 3 : 5)) break;
    if (drawn.some(label=>label.name===name)) continue;
    const tick = x(point);
    const graphemes = segmenter ? Array.from(segmenter.segment(name),part=>part.segment) : Array.from(name);
    let visible = name;
    while (graphemes.length && ctx.measureText(visible).width > labelWidth) {
      graphemes.pop();
      visible = graphemes.join('')+'…';
    }
    const half = ctx.measureText(visible).width/2;
    const mid = Math.max(left+half,Math.min(right-half,tick));
    if (drawn.some(label=>Math.abs(label.mid-mid)<label.half+half+12 || Math.abs(label.tick-tick)<24)) continue;
    ctx.beginPath();ctx.moveTo(tick,bottom);ctx.lineTo(tick,bottom+4);ctx.stroke();
    ctx.fillText(visible,mid,bottom+18);
    drawn.push({name,mid,half,tick});
  }
  if (!drawn.length) {
    ctx.textAlign = 'left';
    ctx.fillText(kilometers(start)+' '+t('km'),left,bottom+18);
    ctx.textAlign = 'right';
    ctx.fillText(kilometers(active.distance)+' '+t('km'),right,bottom+18);
  }

  const fill = ctx.createLinearGradient(0,top,0,bottom);
  fill.addColorStop(0,dark?'#65bc8159':'#38a37460');
  fill.addColorStop(1,dark?'#65bc8109':'#38a37408');
  const runs = [];
  let run = [];
  for (const point of points) {
    if (!Number.isFinite(point.altitude) || (run.length && run.at(-1).segment !== point.segment)) {
      if (run.length) runs.push(run);
      run = [];
    }
    if (Number.isFinite(point.altitude)) run.push(point);
  }
  if (run.length) runs.push(run);
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (const samples of runs) {
    if (samples.length<2) continue;
    ctx.fillStyle=fill;
    ctx.beginPath();
    ctx.moveTo(x(samples[0]),bottom);
    for (const point of samples) ctx.lineTo(x(point),y(point));
    ctx.lineTo(x(samples.at(-1)),bottom);
    ctx.closePath();ctx.fill();
    for (let i=1;i<samples.length;i++) {
      const a=samples[i-1], b=samples[i];
      ctx.strokeStyle = range && speedKnown(a) && speedKnown(b)
        ? speedColor((a.speed+b.speed)*1.8,dark,range) : noSpeed;
      ctx.beginPath();ctx.moveTo(x(a),y(a));ctx.lineTo(x(b),y(b));ctx.stroke();
    }
  }
  ctx.fillStyle=noSpeed;
  for (const endpoint of [data[0],data.at(-1)]) {
    ctx.beginPath();ctx.arc(x(endpoint),y(endpoint),3,0,Math.PI*2);ctx.fill();
  }
  const point=profilePoint??data.at(-1);
  if (profilePoint) {
    ctx.strokeStyle=dark?'#f1fff4':'#183a30';
    ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(x(point),top);ctx.lineTo(x(point),bottom);ctx.stroke();
  }
  ctx.fillStyle=dark?'#f1fff4':'#183a30';
  ctx.beginPath();ctx.arc(x(point),y(point),5,0,Math.PI*2);ctx.fill();
  ctx.fillStyle=dark?'#19372c':'#f5fff8';
  ctx.beginPath();ctx.arc(x(point),y(point),2.5,0,Math.PI*2);ctx.fill();
  const extrema = drawProfileAnnotations(ctx,bounds,data,range,x,y,dark);
  const names = drawn.sort((a,b)=>a.tick-b.tick).map(label=>label.name);
  canvas.setAttribute('aria-label',[t('profile'),...names,...extrema].join(' · '));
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
  profilePoint = null;
  demo = demo ? null : demoTrip();
  if (demo) demo.points.at(-1).heading = 0;
  render();
  centerMap(currentPoint() ?? trip.points.at(-1), 0);
}
function lockMapRotation(map) {
  if (mapView !== 'perspective') {
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
  } else {
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
    map.keyboard.enableRotation();
  }
  if (mapView === 'north') map.touchPitch.disable();
  else map.touchPitch.enable();
}

function setMapDirection() {
  mapView = mapViewOrder[(mapViewOrder.indexOf(mapView)+1)%mapViewOrder.length];
  idleHeadingEnabled = mapView === 'perspective';
  const map = mapRef.current;
  const point = demo || recorder?.recording ? currentPoint() : devicePosition;
  if (map) {
    lockMapRotation(map);
    const camera=following && point ? cameraForPoint(map,point) : {
      ...mapViews[mapView],bearing:mapView==='perspective'?point?.heading??map.getBearing():0
    };
    map.easeTo({...camera,duration:matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 230});
  }
  if (mapView !== 'perspective') syncHeadingWatch();
  else void locateOnOpen(nativeMode, true);
  render();
}

function syncHeadingWatch() {
  const enabled = idleHeadingEnabled && mapView === 'perspective' && following && !document.hidden && !demo &&
    !busy && !recorder?.recording && navigator.geolocation?.watchPosition;
  if (!enabled) {
    if (headingWatch !== null) {
      ++headingWatchEpoch;
      navigator.geolocation.clearWatch(headingWatch);
      headingWatch = null;
    }
    return;
  }
  if (headingWatch !== null) return;
  const epoch = ++headingWatchEpoch;
  headingWatch = navigator.geolocation.watchPosition(fix=>{
    if (epoch !== headingWatchEpoch || recorder?.recording || document.hidden || !following) return;
    useDeviceLocation(fix.coords,360,fix.timestamp);
    render();
  },()=>{}, {enableHighAccuracy:true,timeout:10000,maximumAge:1000});
}

function follow() {
  following = true;
  profilePoint = null;
  if (demo || goodFix()) {
    centerMap(currentPoint(),400);
    render();
    return;
  }
  locate();
  void locateOnOpen(nativeMode, true);
}

function useDeviceLocation(coords, duration, timestamp = Date.now()) {
  if (!Number.isFinite(coords?.latitude) || !Number.isFinite(coords?.longitude)) return;
  if (timestamp < deviceFixTime) return;
  deviceFixTime = timestamp;
  const accuracy = Number.isFinite(coords.accuracy) ? coords.accuracy : Infinity;
  const heading = travelHeading({latitude:coords.latitude, longitude:coords.longitude,
    speed:coords.speed, heading:coords.heading, accuracy},devicePosition);
  devicePosition = {lat:coords.latitude,lon:coords.longitude,accuracy,heading:heading ?? devicePosition?.heading ?? null};
  rememberMapFix(devicePosition);
  loadPlaces();
  applyTheme(devicePosition);
  if (following && !demo && !profilePoint && !recorder?.recording) centerMap(devicePosition,duration);
  if (notice === 'locateFailed') notice = '';
}

function locate(automatic = false) {
  if (locating || !navigator.geolocation || (automatic && (recorder?.recording || demo))) return;
  // A one-shot location read never activates the recorder.
  locating = true;
  const finish = (coords,timestamp) => {
    locating = false;
    if (!demo && !recorder?.recording) {
      if (coords) useDeviceLocation(coords,automatic ? 0 : 400,timestamp);
      else if (!automatic && following) notice ||= 'locateFailed';
    }
    render();
  };
  render();
  navigator.geolocation.getCurrentPosition(p=>finish(p.coords,p.timestamp),()=>finish(null),
    {enableHighAccuracy:true,timeout:10000,maximumAge:3000});
}

async function locateOnOpen(native, watchOnly = false) {
  try {
    const allowed = native
      ? (await plugin.execute({op:'locationPermission'}))?.granted
      : (await navigator.permissions?.query({name:'geolocation'}))?.state === 'granted';
    if (allowed && !document.hidden) {
      if (!watchOnly) locate(true);
      syncHeadingWatch();
    }
  } catch { /* The follow button remains available when permission can't be queried. */ }
}

function project(state) {
  live = state;
  const fix = state.accepted;
  const m = state.metrics;
  if (!fix) return;
  position = {lat:fix.lat,lon:fix.lon,altitude:m.altitude,altitudeRef:fix.altitudeRef,verticalAccuracy:fix.verticalAccuracyM,
    heading:m.continuousHeading,speed:m.kmh === null ? null : m.kmh/3.6,accuracy:fix.accuracyM,
    segment:fix.segmentId,distance:m.distance,utcMs:fix.utcMs,grade:m.grade};
  trip.points.push(position);
  Object.assign(trip,{distance:m.distance,low:m.low,high:m.high,segment:fix.segmentId});
}

function clearTrip() {
  profilePoint = null;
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
  if (following && (devicePosition || !startupMapFix)) centerMap(mapPoint(),0);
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
  } finally { busy = false; syncHeadingWatch(); render(); }
}

function onEvent({state,received,error,more,attached}) {
  if (attached) {
    syncHeadingWatch();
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
    if (state.accepted) {
      devicePosition = position;
      deviceFixTime = state.accepted.utcMs;
      if (fresh(received,performance.now())) rememberMapFix(position);
      loadPlaces();
    }
    if (more) return;
    if (!nativeMode && hiddenAt !== null) pendingGap = Math.max(pendingGap, received - (lastFixAt ?? hiddenAt));
    lastFixAt = received;
    if (fresh(received,performance.now())) updateLanguage(countryAt(position.lat,position.lon));
    gpsState = 'accuracy';
    if (following && !profilePoint) centerMap(position,600);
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
      await obdRecording('');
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
    await append(id,[],true).catch(()=>{notice="libraryError";});
    await forgetTrip(id).catch(()=>{ notice='libraryError'; });
    await refresh();
  });
}

export const actions = {
  setPinVisibility: (category,visible) => {
    pinVisibility={...pinVisibility,[category]:visible};
    savePinVisibility(pinVisibility);
    activePin=null;
    render();
  },
  choosePin: pin => { activePin = {...activePin,pin}; render(); },
  dismissPin: () => { activePin = null; render(); },
  resizeMap:()=>{
    document.dispatchEvent(new Event('doidriver:map-view'));
    mapRef.current?.resize();
    if (pendingMapRecovery && navigator.onLine) recoverMap();
  },
  settleMap:()=>{if (pendingCenter && following) centerMap(mapPoint(),0);},
  refreshVehicle: render,
  theme: value => { chooseTheme(value); render(); },
  language: value => { chooseLanguage(value); render(); },
  record: () => record(), resume: () => record(true),
  readTrip: async id => {
    const data=await recorder.readTrip(id);
    try{return await enrich(data);}catch{setNotice('readError');return data;}
  },
  saveTrip: async data => {
    if (busy || recovery || recorder.recording) throw Error('active');
    busy = true;
    render();
    try {
      await saveTrip(recorder,data);
      await refresh(data.trip.id);
    } finally { busy = false; syncHeadingWatch(); render(); }
  },
  select: id => control(() => load(id)),
  finish: () => control(async () => { await recorder.closeInterrupted(selected); await refresh(selected); }),
  reset, follow, setMapDirection, paint,
  inspectProfile, inspectTripSample, clearProfile,
  profile: () => drawProfile(currentTrip())
};

/** @param {{appsPublished?:boolean,native?:boolean,initialLocation?:GeolocationCoordinates|null}} [options] */
export function start(ref, onSnapshot, options = {}) {
  const {appsPublished = false, native = false, initialLocation = null} = options;
  updateLanguage();
  const refreshTheme=()=>{if(!document.hidden && applyTheme())render();};
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',refreshTheme);
  setInterval(refreshTheme,60000);
  window.addEventListener('languagechange', () => { updateLanguage(); render(); });
  nativeMode = native;
  mapRef = ref;
  publish = onSnapshot;
  if(navigator.webdriver)window.addEventListener('doidriver:test-demo',toggleDemo);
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
    if (document.hidden) {
      hiddenAt = performance.now();
      syncHeadingWatch();
      return;
    }
    if (pendingMapRecovery && navigator.onLine) recoverMap();
    if (hiddenAt !== null) {
      following = true;
      profilePoint = null;
      if (recorder?.recording) centerMap(currentPoint(),0);
      else void locateOnOpen(native);
    }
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
    const map = mapRef.current;
    if (map?.getLayer('osm')) {
      map.setLayoutProperty('osm','visibility','none');
      syncLocalRoads(map);
    }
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
    if (!document.hidden && devicePosition && Date.now() - deviceFixTime > 2 * placeRefreshMs &&
        Date.now() - deviceFixTime <= 2 * placeRefreshMs + 1200) render();
  }, 1000);
  setInterval(() => {
    if (!document.hidden && !busy && !recorder?.recording && !demo && headingWatch === null)
      void locateOnOpen(native);
  }, placeRefreshMs);
  if (!native) setInterval(async () => {
    if (recorder?.recording) await recorder.heartbeat();
    else if (observing && !busy && !recovery && !(await recorder.status()).tripId && !recorder.recording)
      await control(() => refresh());
  },10000);
  if (initialLocation) useDeviceLocation(initialLocation,0);
  else void locateOnOpen(native);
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
