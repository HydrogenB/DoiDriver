import { demoTrip, elevation, emptyTrip, recentGrade, recordPoint, routeSegments, travelHeading } from './trip.js';

const byId = id => document.getElementById(id);
const key = 'doi-trip-v1';
const integer = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const meters = value => Number.isFinite(value) ? integer.format(value) + ' ม.' : '—';
const kilometers = meters => (meters / 1000).toFixed(2);
let trip = emptyTrip();
try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (saved?.version === 1 && Array.isArray(saved.points)) trip = saved;
} catch {}
let demo = null;
let position = null;
let watch = null;
let screenLock = null;
let following = true;

let gpsState = trip.points.length ? 'ทริปที่บันทึกไว้' : 'ยังไม่เปิด GPS';
let map;
let marker;
let mapFailed = false;
let tileFailures = 0;
let mapTimer;
let connectionLost = false;
let lastFixAt = 0;
let lastAcceptedAt = 0;
let recentFixes = [];

const currentTrip = () => demo ?? trip;
const currentPoint = () => demo ? demo.points.at(-1) : position ?? trip.points.at(-1);
const onlineMap = () => navigator.onLine && !mapFailed && !connectionLost;
const goodFix = () => watch !== null && position && Date.now() - lastFixAt < 16000 && position.accuracy <= 50;
const gradeValue = () => demo || goodFix() ? recentGrade(currentTrip()) : null;
function gradeLabel(value) {
  if (!Number.isFinite(value)) return 'รอระยะทางประมาณ 100 ม.';
  if (value >= 2) return 'ขึ้นเขา';
  if (value <= -2) return 'ลงเขา';
  return 'ค่อนข้างราบ';
}

function setNotice(message) {
  byId('notice').textContent = message;
  byId('notice').hidden = !message;
}
function saveTrip() {
  try {
    localStorage.setItem(key, JSON.stringify(trip));
  } catch {
    setNotice('บันทึกลงเครื่องไม่ได้ ข้อมูลทริปจะอยู่จนกว่าจะปิดหน้านี้');
  }
}
const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const thaiDirections = ['เหนือ', 'ตะวันออกเฉียงเหนือ', 'ตะวันออก', 'ตะวันออกเฉียงใต้',
  'ใต้', 'ตะวันตกเฉียงใต้', 'ตะวันตก', 'ตะวันตกเฉียงเหนือ'];
const ticks = Array.from({ length: 41 }, () => {
  const tick = document.createElement('span');
  byId('scale').append(tick);
  return tick;
});

function renderCompass(point) {
  const heading = demo || goodFix() ? point?.heading : null;
  const ready = Number.isFinite(heading);
  const degrees = ready ? Math.round(heading) % 360 : 0;
  const index = Math.round(degrees / 45) % 8;
  byId('heading').classList.toggle('waiting', !ready);
  byId('heading').textContent = ready
    ? `${directions[index]} · ${thaiDirections[index]}  ${String(degrees).padStart(3, '0')}°`
    : goodFix() ? 'รอทิศทางขณะรถเคลื่อนที่' : 'รอทิศทางจาก GPS';
  const spacing = Math.min(4, byId('scale').clientWidth / 150);
  ticks.forEach((tick, i) => {
    const delta = (i - 20) * 5 - degrees % 5;
    const angle = (degrees + delta + 360) % 360;
    const major = angle % 45 === 0;
    tick.style.left = `calc(50% + ${delta * spacing}px)`;
    tick.className = major ? 'major' : angle % 15 === 0 ? 'mid' : '';
    if (ready && angle === 0) tick.classList.add('north');
    tick.textContent = ready && major ? directions[angle / 45] : '';
  });
}

function render() {
  const active = currentTrip();
  const point = currentPoint();
  renderCompass(point);
  const ground = point?.altitude == null && goodFix() && onlineMap() && map?.isSourceLoaded('dem')
    ? (map.queryTerrainElevation([point.lon, point.lat]) ?? NaN) / 1.5 : null;
  const altitude = point?.altitude ?? ground;
  const grade = gradeValue();
  const stale = !demo && point && !goodFix();
  byId('mode').hidden = !demo;
  byId('network').textContent = navigator.onLine ? 'ออนไลน์' : 'ออฟไลน์';
  byId('network').hidden = navigator.onLine;
  byId('altitude').textContent = Number.isFinite(altitude) ? integer.format(altitude) : '—';
  byId('datum').textContent = Number.isFinite(ground) ? 'ความสูงพื้นดินเหนือระดับน้ำทะเลโดยประมาณ' : 'เหนือระดับน้ำทะเลโดยประมาณ';
  byId('source').textContent = point?.altitude != null
    ? (demo ? 'ข้อมูลจำลอง' : stale ? 'ค่าล่าสุดที่วัดได้ · GPS / EGM96'
      : point.verticalAccuracy == null ? 'GPS / EGM96' : 'แนวดิ่ง ±' + meters(point.verticalAccuracy))
    : Number.isFinite(ground) ? 'จากแบบจำลองภูมิประเทศ' : point ? 'อุปกรณ์ยังไม่มีค่าความสูง' : '';
  byId('gps').textContent = demo ? 'GPS จำลอง' : gpsState;
  byId('gps').classList.toggle('good', Boolean(demo || goodFix()));
  byId('grade').textContent = grade === null ? '—' : percent.format(Math.round(grade));
  byId('grade-label').textContent = (grade === null ? 'ความชัน' : gradeLabel(grade)) + ' (%)';
  byId('speed').textContent = demo ? '36' : goodFix() && Number.isFinite(point?.speed) ? integer.format(point.speed * 3.6) : '—';
  byId('distance').textContent = kilometers(active.distance);
  byId('low').textContent = meters(active.low);
  byId('high').textContent = meters(active.high);
  byId('record').textContent = watch !== null ? 'หยุด' : 'เริ่ม';
  byId('demo').textContent = demo ? 'ออกจากทริปจำลอง' : 'ลองทริปจำลอง';
  byId('demo').hidden = watch !== null;
  byId('reset').hidden = watch !== null || !!demo || !trip.points.length;
  byId('follow').disabled = !onlineMap() || !(point ?? active.points.at(-1)) || !map;
  drawMini(active);
  if (byId('details').open) drawProfile(active);
  updateRoute();
}

function updateRoute() {
  byId('map-retry').hidden = !navigator.onLine || !connectionLost;
  byId('follow').hidden = !onlineMap();
  byId('map').hidden = !onlineMap();
  byId('trace').hidden = onlineMap();
  byId('map-subtitle').textContent = onlineMap()
    ? 'แผนที่ภูมิประเทศ 3D'
    : 'แสดงเฉพาะเส้นทาง GPS · แผนที่พื้นหลังใช้งานไม่ได้';
  if (onlineMap()) {
    if (!map) initMap();
    else updateMap();
  } else {
    drawTrace(currentTrip());
  }
}

function initMap() {
  if (!globalThis.maplibregl) {
    mapFailed = true;
    updateRoute();
    return;
  }
  const point = currentPoint() ?? currentTrip().points.at(-1);
  try {
    map = new maplibregl.Map({
      container: 'map', attributionControl: { compact: true },
      center: point ? [point.lon, point.lat] : [98.487, 18.588],
      zoom: point ? 14 : 12, pitch: 65, maxPitch: 80,
      style: {
        version: 8,
        sources: {
          osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256,
            maxzoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
          dem: { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
            tileSize: 256, maxzoom: 14, encoding: 'terrarium', attribution: 'ภูมิประเทศ · Mapzen / AWS Open Data' },
          trail: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
        },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': '#e5ece0' } },
          { id: 'osm', type: 'raster', source: 'osm' },
          { id: 'shade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.6 } },
          { id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': '#ff3b30', 'line-width': 5 } }
        ],
        terrain: { source: 'dem', exaggeration: 1.5 }, sky: {}
      }
    });
    const element = document.createElement('div');
    element.className = 'car';
    marker = new maplibregl.Marker({ element, rotationAlignment: 'map', pitchAlignment: 'map' });

    map.on('load', () => { byId('follow').disabled = !currentPoint() && !currentTrip().points.length; updateMap(); });
    map.on('movestart', event => { if (event.originalEvent) following = false; });
    map.on('idle', () => {
      if (!following || !onlineMap()) return;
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
    updateRoute();
  }
}

function updateMap() {
  if (!map || !marker) return;
  const points = currentTrip().points;
  const point = currentPoint() ?? points.at(-1);
  const lines = routeSegments(points).filter(segment => segment.length > 1)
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
  if (!onlineMap() || !map || !point) return;
  const camera = { center: [point.lon, point.lat], zoom: 15, pitch: 65, bearing: point.heading ?? map.getBearing() };
  if (!duration || !map.isStyleLoaded()) map.jumpTo(camera);
  else map.easeTo({ ...camera, duration });
}
function recoverMap() {
  if (!navigator.onLine) return;
  connectionLost = false;
  tileFailures = 0;
  clearTimeout(mapTimer);
  if (map) {
    marker?.remove();
    map.remove();
    map = null;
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
  ctx.strokeStyle = '#08644f';
  ctx.lineWidth = 4;
  for (const segment of routeSegments(points)) {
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
  ctx.fillStyle = '#3f8f6b';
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
  ctx.fillStyle = '#fff';
  ctx.font = '12px sans-serif';
  const range = active.low === null ? '' : `  ต่ำสุด ${Math.round(active.low)}  สูงสุด ${Math.round(active.high)} m`;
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
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#4c6259';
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
  ctx.fillText(kilometers(start) + ' กม.', left, height - 8);
  ctx.textAlign = 'right';
  ctx.fillText(kilometers(active.distance) + ' กม.', right, height - 8);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#08644f';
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
  if (watch === null || document.hidden || !navigator.wakeLock || screenLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (watch === null || screenLock) { await lock.release(); return; }
    screenLock = lock;
    lock.addEventListener('release', () => { if (screenLock === lock) screenLock = null; });
  } catch {}
}
function stopRecording(status) {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  screenLock?.release().catch(() => {});
  gpsState = status;
  render();
}
function onFix({ coords, timestamp }) {
  if (watch === null) return;
  if (!Number.isFinite(coords.accuracy) || coords.accuracy > 50) {
    gpsState = 'GPS ยังไม่นิ่ง';
    lastFixAt = 0;
    render();
    return;
  }
  const previous = trip.points.at(-1);
  if (previous?.segment === trip.segment && lastAcceptedAt && timestamp - lastAcceptedAt > 30000) trip.segment++;
  lastAcceptedAt = timestamp;
  lastFixAt = timestamp;
  recentFixes = recentFixes.filter(fix => timestamp - fix.time <= 15000);
  let heading = travelHeading(coords);
  if (heading === null && coords.speed !== 0) {
    for (const fix of recentFixes) {
      heading = travelHeading(coords, fix);
      if (heading !== null) break;
    }
  }
  position = {
    lat: coords.latitude, lon: coords.longitude,
    accuracy: coords.accuracy, verticalAccuracy: coords.altitudeAccuracy,
    altitude: elevation(coords.latitude, coords.longitude, coords.altitude),
    heading,
    speed: coords.speed
  };
  if (coords.speed === 0) recentFixes = [];
  recentFixes.unshift({ ...position, time: timestamp });
  if (recordPoint(trip, position)) saveTrip();
  gpsState = 'GPS ±' + meters(coords.accuracy);
  render();
  if (following) centerMap(position, 600);
}
function onGpsError(error) {
  lastFixAt = 0;
  if (error.code === 1) {
    stopRecording('GPS ถูกปิดกั้น');
    setNotice('อนุญาตตำแหน่งที่การตั้งค่าเว็บไซต์ แล้วกดเริ่มอีกครั้ง');
    return;
  }
  gpsState = 'กำลังหา GPS อีกครั้ง';
  render();
}

function answer(question) {
  const active = currentTrip();
  const point = currentPoint();
  const grade = gradeValue();
  const number = Number.isFinite(point?.altitude)
    ? (demo || goodFix() ? 'ขณะนี้ ' : 'ค่าที่วัดได้ล่าสุด ') + meters(point.altitude) + ' เหนือระดับน้ำทะเลโดยประมาณ'
    : 'ยังไม่มีค่าความสูง GPS สำหรับตำแหน่งปัจจุบัน';
  const status = grade === null ? 'ยังไม่มีช่วงที่ยาวพอและมีค่าความสูงให้คำนวณความชัน' : gradeLabel(grade) + ' ' + percent.format(grade) + '%';
  if (/สรุป|ทั้งหมด|summary|trip/.test(question)) return active.points.length
    ? 'เดินทาง ' + kilometers(active.distance) + ' กม. · ต่ำสุด ' + meters(active.low) + ' · สูงสุด ' + meters(active.high)
    : 'เริ่มบันทึกทริปเพื่อดูสรุป';
  if (/สูงสุด|ต่ำสุด|highest|lowest/.test(question)) return 'ต่ำสุด ' + meters(active.low) + ' · สูงสุด ' + meters(active.high);
  if (/ชัน|ขึ้นหรือลง|ขึ้นเขา|ลงเขา|slope|grade/.test(question)) return status;
  if (/สูงเท่าไหร่|สูงเท่าไร|ความสูง|ระดับน้ำทะเล|altitude|elevation/.test(question)) return number;
  if (/เร็ว|speed/.test(question)) return 'ความเร็ว ' + byId('speed').textContent + ' กม./ชม.';
  if (/ไกล|กี่กิโล|ระยะทาง|distance/.test(question)) return 'ระยะทางที่บันทึก ' + kilometers(active.distance) + ' กม.';
  if (/เน็ต|offline|ออฟไลน์/.test(question)) return navigator.onLine ? 'อุปกรณ์รายงานว่าออนไลน์' : 'ตอนนี้ออฟไลน์ ข้อมูลทริปและแชทยังใช้ได้';
  return 'ลองถามเรื่องความสูง ความชัน ความเร็ว ระยะทาง หรือสรุปทริป';
}
function addMessage(message, mine = false) {
  const bubble = document.createElement('p');
  bubble.className = mine ? 'bubble mine' : 'bubble';
  bubble.textContent = message;
  const log = byId('messages');
  log.append(bubble);
  while (log.children.length > 41) log.children[1].remove();
  log.scrollTop = log.scrollHeight;
}
function ask(question) {
  addMessage(question, true);
  addMessage((demo ? 'ทริปจำลอง · ' : '') + answer(question.toLowerCase()));
}

byId('record').addEventListener('click', () => {
  if (watch !== null) { stopRecording('พักการบันทึก'); return; }
  if (!navigator.geolocation || !isSecureContext) {
    setNotice('เปิดเว็บด้วย HTTPS บนเบราว์เซอร์ที่รองรับ GPS');
    return;
  }
  demo = null;
  trip.segment++;
  gpsState = 'กำลังหา GPS…';
  following = true;
  lastFixAt = 0;
  lastAcceptedAt = 0;
  recentFixes = [];
  setNotice('');
  watch = navigator.geolocation.watchPosition(onFix, onGpsError, {
    enableHighAccuracy: true, maximumAge: 0, timeout: 18000
  });
  keepScreenOn();
  render();
});
byId('demo').addEventListener('click', () => {
  demo = demo ? null : demoTrip();
  if (demo) demo.points.at(-1).heading = 0;
  byId('details').close();
  render();
  centerMap(currentPoint() ?? trip.points.at(-1), 0);
});
byId('reset').addEventListener('click', () => {
  if (!confirm('เริ่มทริปใหม่และล้างเส้นทางที่บันทึกในเครื่องนี้?')) return;
  trip = emptyTrip();
  position = null;
  gpsState = 'ยังไม่เปิด GPS';
  saveTrip();
  render();
});
byId('follow').addEventListener('click', () => {
  following = true;
  centerMap(currentPoint() ?? currentTrip().points.at(-1), 400);
});
byId('more').addEventListener('click', () => {
  byId('details').showModal();
  drawProfile(currentTrip());
});
byId('close').addEventListener('click', () => byId('details').close());
byId('chat-form').addEventListener('submit', event => {
  event.preventDefault();
  const field = byId('question');
  const question = field.value.trim();
  if (question) ask(question);
  field.value = '';
});
document.querySelectorAll('.suggestions button').forEach(button => button.addEventListener('click', () => ask(button.textContent)));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { keepScreenOn(); render(); }
});
byId('map-retry').addEventListener('click', recoverMap);
window.addEventListener('online', recoverMap);
window.addEventListener('offline', render);
window.addEventListener('resize', render);
setInterval(() => {
  if (watch !== null && lastFixAt && Date.now() - lastFixAt >= 16000) {
    lastFixAt = 0;
    gpsState = 'สัญญาณ GPS ขาดช่วง';
    render();
  }
}, 3000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
render();
