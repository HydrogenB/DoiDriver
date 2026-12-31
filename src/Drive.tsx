import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { answer, gradeLabel, integer, kilometers, meters, percent } from './assistant';

export type Snapshot = Readonly<{
  altitude: number | null;
  gpsAltitude: number | null;
  grade: number | null;
  speed: string;
  heading: number | null;
  distance: number;
  count: number;
  low: number | null;
  high: number | null;
  datum: string;
  source: string;
  gps: string;
  good: boolean;
  recording: boolean;
  demo: boolean;
  online: boolean;
  offlineReady?: boolean;
  mapVisible: boolean;
  canFollow: boolean;
  retry: boolean;
  notice: string;
  busy: boolean;
  tip: boolean;
  selected: string;
  history: {id:string; label:string}[];
  interrupted: boolean;
}>;

export type DriveProps = {
  snapshot: Snapshot;
  actions: {
    record(): void;
    follow(): void;
    demo(): void;
    reset(): void;
    select(id:string): void;
    resume(): void;
    finish(): void;
    retry(): void;
    paint(): void;
    profile(): void;
  };
};

const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const thaiDirections = ['เหนือ', 'ตะวันออกเฉียงเหนือ', 'ตะวันออก', 'ตะวันออกเฉียงใต้',
  'ใต้', 'ตะวันตกเฉียงใต้', 'ตะวันตก', 'ตะวันตกเฉียงเหนือ'];

function Compass({ heading, good }: Pick<Snapshot, 'heading' | 'good'>) {
  const ready = heading !== null;
  const continuous = heading ?? 0;
  const degrees = ((Math.round(continuous) % 360) + 360) % 360;
  const index = Math.round(degrees / 45) % 8;
  return <div className="compass" aria-label="ทิศทางการเดินทาง" role="group">
    <div id="scale" aria-hidden="true">
      {Array.from({ length: 41 }, (_, i) => {
        const tick = (Math.floor(continuous / 5) + i - 20) * 5;
        const delta = tick - continuous;
        const angle = ((tick % 360) + 360) % 360;
        const major = angle % 45 === 0;
        const size = major ? 'major' : angle % 15 === 0 ? 'mid' : '';
        return <span key={tick} className={size + (ready && angle === 0 ? ' north' : '')}
          style={{ left: 'calc(50% + ' + delta + ' * min(4px, 100% / 150))' }}>
          {ready && major && directions[angle / 45]}
        </span>;
      })}
    </div>
    <div id="heading" className={ready ? '' : 'waiting'}>{ready
      ? directions[index] + ' · ' + thaiDirections[index] + '  ' + String(degrees).padStart(3, '0') + '°'
      : good ? 'รอทิศทางขณะรถเคลื่อนที่' : 'รอทิศทางจาก GPS'}</div>
  </div>;
}

export function Drive({ snapshot: s, actions }: DriveProps): ReactElement {
  const details = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<string[]>([]);
  function ask(text: string) {
    const question = text.trim();
    if (!question) return;
    const reply = (s.demo ? 'ทริปจำลอง · ' : '') + answer(s, question);
    setMessages(previous => [...previous.slice(-38), question, reply]);
  }
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  useLayoutEffect(() => actions.paint(), [actions, s]);

  return <>
    <Compass heading={s.heading} good={s.good}/>
    <div id="drive">
      <div id="map" hidden={!s.mapVisible}/>
      <div id="trace" hidden={s.mapVisible}><canvas id="trace-canvas"/><p id="trace-text">เริ่มบันทึกเพื่อวาดเส้นทางจาก GPS</p></div>
      <div id="alerts">
        <span id="mode" hidden={!s.demo}>ทริปจำลอง</span>
        <span id="network" hidden={s.online}>ออฟไลน์</span>
        <span id="notice" role="status" hidden={!s.notice}>{s.notice}</span>
        <button id="map-retry" hidden={!s.retry} onClick={actions.retry}>โหลดแผนที่อีกครั้ง</button>
      </div>
    </div>
    {s.tip && !s.notice && <small role="status" style={{position:'fixed',bottom:'4.5rem',left:'50%',
      transform:'translateX(-50%)',whiteSpace:'nowrap',background:'#14352e',color:'white',padding:'4px 8px',zIndex:5}}>
      บันทึกขาดช่วง? ลองแอป iOS หรือ Android</small>}
    <div id="hud">
      <div><b id="altitude">{s.altitude == null ? '—' : integer.format(s.altitude)}</b><span>ความสูง (เมตร)</span></div>
      <div><b id="grade">{s.grade === null ? '—' : percent.format(Math.round(s.grade))}</b>
        <span id="grade-label">{s.grade === null ? 'ความชัน' : gradeLabel(s.grade)} (%)</span></div>
      <div><b id="speed">{s.speed}</b><span>km/h</span></div>
    </div>
    <canvas id="mini" aria-label="กราฟความสูงตามระยะทาง"/>
    <div id="bar">
      <button id="record" disabled={s.busy} onClick={actions.record}>{s.recording ? 'หยุด' : 'เริ่ม'}</button>
      <button id="follow" hidden={!s.mapVisible} disabled={!s.canFollow} onClick={actions.follow}>ตามรถ</button>
      <span id="gps" role="status" className={s.good ? 'good' : ''}>{s.gps}</span>
      <button id="more" aria-label="รายละเอียดทริปและแชท" onClick={() => {
        details.current?.showModal();
        actions.profile();
      }}>•••</button>
    </div>
    <dialog id="details" ref={details} aria-label="รายละเอียดทริป">
      <div className="panel-head"><h2>DoiDriver-ขับดอย</h2><button id="close" className="button secondary" onClick={() => details.current?.close()}>ปิด</button></div>
      <p><span id="datum">{s.datum}</span> <span id="source">{s.source}</span></p>
      <p>ระยะทาง <strong id="distance">{kilometers(s.distance)}</strong> กม. · <span id="map-subtitle">
        {s.mapVisible ? 'แผนที่ภูมิประเทศ 3D' : 'แสดงเฉพาะเส้นทาง GPS · แผนที่พื้นหลังใช้งานไม่ได้'}</span></p>
      <p id="cache-status">{s.offlineReady ? 'เปิดแอปออฟไลน์ได้' : 'ยังไม่ยืนยันความพร้อมออฟไลน์'} · เก็บเฉพาะภูมิประเทศที่เปิดดูในไทยตามพื้นที่ว่าง ถนนใช้เน็ต การเปิดแผนที่ออนไลน์จะแชร์บริเวณที่ดูกับผู้ให้บริการ</p>
      {!s.demo && !s.recording && s.history.length > 0 && <section>
        <label>ทริปในเครื่อง <select id="history" disabled={s.busy} value={s.selected}
          style={{maxWidth:'100%',fontSize:'1rem'}} onChange={e => actions.select(e.target.value)}>
          {s.history.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        {s.interrupted && <div className="actions">
          <button className="button primary" disabled={s.busy} onClick={() => {
            details.current?.close();
            actions.resume();
          }}>บันทึกต่อ</button>
          <button className="button secondary" disabled={s.busy} onClick={actions.finish}>ปิดที่จุดสุดท้าย</button>
        </div>}
      </section>}
      <div className="actions">
        <button id="demo" disabled={s.busy} className="button secondary" hidden={s.recording} onClick={() => {
          details.current?.close();
          actions.demo();
        }}>{s.demo ? 'ออกจากทริปจำลอง' : 'ลองทริปจำลอง'}</button>
        <button id="reset" disabled={s.busy} className="button secondary" hidden={s.recording || s.demo || !s.count} onClick={actions.reset}>ลบทริปนี้</button>
      </div>
      <section id="profile" className="panel" aria-label="กราฟความสูง">
        <div className="panel-head"><div><h2>ขึ้นลงตลอดทริป</h2><p>ความสูงตามระยะทางที่บันทึก</p></div></div>
        <div className="chart-wrap"><canvas id="chart" role="img" aria-label="กราฟความสูงตามระยะทาง"/><p id="chart-empty">ต้องมีจุดที่วัดความสูงได้อย่างน้อย 2 จุด</p></div>
        <div className="summary"><div>ต่ำสุด <strong id="low">{meters(s.low)}</strong></div><div>สูงสุด <strong id="high">{meters(s.high)}</strong></div></div>
      </section>
      <section id="chat" className="panel" aria-label="แชทถามทริป">
        <div className="panel-head"><div><h2>ถามข้อมูลทริป</h2><p>ผู้ช่วยในเครื่อง · ใช้ได้ตอนออฟไลน์</p></div></div>
        <div id="messages" ref={log} className="messages" role="log" aria-label="ข้อความ">
          <p className="bubble">ถามได้ว่าตอนนี้สูงเท่าไร กำลังขึ้นหรือลง หรือวันนี้ขึ้นไปสูงสุดเท่าไร</p>
          {messages.map((message, i) => <p key={i} className={i % 2 ? 'bubble' : 'bubble mine'}>{message}</p>)}
        </div>
        <div className="suggestions">
          {['ตอนนี้สูงเท่าไร', 'กำลังขึ้นหรือลง', 'สรุปทริป'].map(q =>
            <button key={q} type="button" onClick={() => ask(q)}>{q}</button>)}
        </div>
        <form id="chat-form" onSubmit={event => {
          event.preventDefault();
          ask(event.currentTarget.question.value);
          event.currentTarget.reset();
        }}>
          <label className="sr" htmlFor="question">คำถามเกี่ยวกับทริป</label>
          <input id="question" name="question" required maxLength={160} placeholder="ถามเกี่ยวกับทริปนี้…" autoComplete="off"/>
          <button className="button primary" type="submit">ส่ง</button>
        </form>
      </section>
      <footer>เริ่มบันทึกก่อนออกเดินทาง ให้ผู้โดยสารช่วยดูหน้าจอระหว่างขับ</footer>
    </dialog>
  </>;
}
