import { t } from './i18n';
import type { Snapshot } from './Drive';

export const integer = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
export const percent = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
export const meters = (value: number | null) => value != null && Number.isFinite(value) ? integer.format(value) + ' ' + t('m') : '—';
export const kilometers = (meters: number) => (meters / 1000).toFixed(2);
export function gradeLabel(value: number) {
  if (!Number.isFinite(value)) return t('waitGrade');
  if (value >= 2) return t('up');
  if (value <= -2) return t('down');
  return t('flat');
}

export function answer(snapshot: Snapshot, question: string): string {
  question = question.toLowerCase();
  const { grade, gpsAltitude, good, low, high, distance, count, online, speed } = snapshot;
  const altitude = Number.isFinite(gpsAltitude)
    ? t(good ? 'now' : 'previous') + ' ' + meters(gpsAltitude) + ' · ' + t('sea')
    : t('noAltitude');
  const status = grade === null ? t('noGrade') : gradeLabel(grade) + ' ' + percent.format(grade) + '%';
  const range = t('low') + ' ' + meters(low) + ' · ' + t('high') + ' ' + meters(high);
  const length = kilometers(distance) + ' ' + t('km');
  if (/สูงสุด|ต่ำสุด|highest|lowest/.test(question)) return range;
  if (/ชัน|ขึ้นหรือลง|ขึ้นเขา|ลงเขา|slope|grade|uphill|downhill/.test(question)) return status;
  if (/สูงเท่าไหร่|สูงเท่าไร|ความสูง|ระดับน้ำทะเล|altitude|elevation|how high/.test(question)) return altitude;
  if (/เร็ว|speed/.test(question)) return t('speed') + ' ' + speed + ' ' + t('kmh');
  if (/ไกล|กี่กิโล|ระยะทาง|distance|how far/.test(question)) return t('recordedDistance') + ' ' + length;
  if (/เน็ต|offline|ออฟไลน์/.test(question)) return t(online ? 'online' : 'offlineChat');
  if (/สรุป|ทั้งหมด|summary|trip/.test(question)) return count
    ? t('travel') + ' ' + length + ' · ' + range : t('noTrip');
  return t('help');
}
