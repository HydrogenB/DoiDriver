import type { Snapshot } from './Drive';

export const integer = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
export const percent = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
export const meters = (value: number | null) => value != null && Number.isFinite(value) ? integer.format(value) + ' ม.' : '—';
export const kilometers = (meters: number) => (meters / 1000).toFixed(2);
export function gradeLabel(value: number) {
  if (!Number.isFinite(value)) return 'รอระยะทางประมาณ 100 ม.';
  if (value >= 2) return 'ขึ้นเขา';
  if (value <= -2) return 'ลงเขา';
  return 'ค่อนข้างราบ';
}

export function answer(snapshot: Snapshot, question: string): string {
  question = question.toLowerCase();
  const { grade, gpsAltitude, good, low, high, distance, count, online, speed } = snapshot;
  const number = Number.isFinite(gpsAltitude)
    ? (good ? 'ขณะนี้ ' : 'ค่าที่วัดได้ล่าสุด ') + meters(gpsAltitude) + ' เหนือระดับน้ำทะเลโดยประมาณ'
    : 'ยังไม่มีค่าความสูง GPS สำหรับตำแหน่งปัจจุบัน';
  const status = grade === null ? 'ยังไม่มีช่วงที่ยาวพอและมีค่าความสูงให้คำนวณความชัน' : gradeLabel(grade) + ' ' + percent.format(grade) + '%';
  if (/สรุป|ทั้งหมด|summary|trip/.test(question)) return count
    ? 'เดินทาง ' + kilometers(distance) + ' กม. · ต่ำสุด ' + meters(low) + ' · สูงสุด ' + meters(high)
    : 'เริ่มบันทึกทริปเพื่อดูสรุป';
  if (/สูงสุด|ต่ำสุด|highest|lowest/.test(question)) return 'ต่ำสุด ' + meters(low) + ' · สูงสุด ' + meters(high);
  if (/ชัน|ขึ้นหรือลง|ขึ้นเขา|ลงเขา|slope|grade/.test(question)) return status;
  if (/สูงเท่าไหร่|สูงเท่าไร|ความสูง|ระดับน้ำทะเล|altitude|elevation/.test(question)) return number;
  if (/เร็ว|speed/.test(question)) return 'ความเร็ว ' + speed + ' กม./ชม.';
  if (/ไกล|กี่กิโล|ระยะทาง|distance/.test(question)) return 'ระยะทางที่บันทึก ' + kilometers(distance) + ' กม.';
  if (/เน็ต|offline|ออฟไลน์/.test(question)) return online ? 'อุปกรณ์รายงานว่าออนไลน์' : 'ตอนนี้ออฟไลน์ ข้อมูลทริปและแชทยังใช้ได้';
  return 'ลองถามเรื่องความสูง ความชัน ความเร็ว ระยะทาง หรือสรุปทริป';
}
