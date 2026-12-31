import {useEffect,useRef,useState,type FormEvent} from 'react';
import {locale,t} from './i18n';
import {installedAreas,type AreaPack,type Pin} from './areas/install';
import {categories,issueUrl} from './areas/issue';

export type ReportSelection={area:AreaPack;pin:Pin};
const label=(th:string,en:string)=>locale==='th'?th:en;
const selectStyle={width:'100%',minHeight:44,borderRadius:8};

function Proposal({selected,online,cancel}:{selected?:ReportSelection;online:boolean;cancel:()=>void}) {
  const [preview,setPreview]=useState<URL>();
  const [closing,setClosing]=useState(false);
  const [error,setError]=useState(false);
  const pin=selected?.pin;
  const entrance=pin?.access?.point;
  const old=pin && {
    name:pin.name[locale],category:pin.category,lat:pin.point[1],lng:pin.point[0],source:pin.source,
    details:[entrance && label('ทางเข้า','Entrance')+' '+entrance[1]+', '+entrance[0],
      pin.hours,pin.fee].filter(Boolean).join(' · '),
    id:pin.id,closed:pin.closed
  };
  function review(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const value=(key:string)=>String(data.get(key)??'').trim();
    const proposed={
      name:value('name'),category:value('category') as Pin['category'],
      lat:parseFloat(value('lat')),lng:parseFloat(value('lng')),source:value('source'),details:value('details')
    };
    try {
      setPreview(issueUrl(selected && old ? {
        action:closing?'close':'edit',previous:{...old,area:selected.area.id,version:selected.area.version},proposed
      } : {action:'add',proposed}));
      setError(false);
    } catch {setError(true);}
  }
  return <>
    <form onSubmit={review} hidden={!!preview} autoComplete="off">
      {old && <>
        <p>{label('ค่าเดิม','Current')} · {old.name} · {t(old.category)} · {old.lat}, {old.lng}
          {' · '}{old.source} {old.details} {old.closed && label('ปิดแล้ว','Closed')}</p>
        <label>{label('คำขอ','Change')}
          <select name="action" style={selectStyle} onChange={e=>setClosing(e.target.value==='close')}>
            <option value="edit">{label('แก้ไข','Edit')}</option>
            <option value="close">{label('แจ้งปิดจุด','Report closed')}</option>
          </select>
        </label>
      </>}
      <label>{label('ชื่อจุด','Point name')}<input name="name" required maxLength={100} defaultValue={old?.name}/></label>
      <label>{label('หมวด','Category')}
        <select name="category" required defaultValue={old?.category??''} style={selectStyle}>
          <option value="" disabled>—</option>
          {categories.map(c=><option key={c} value={c}>{t(c)}</option>)}
        </select>
      </label>
      <label>{label('ละติจูด','Latitude')}<input name="lat" type="number" step="any" required min={-90} max={90} defaultValue={old?.lat}/></label>
      <label>{label('ลองจิจูด','Longitude')}<input name="lng" type="number" step="any" required min={-180} max={180} defaultValue={old?.lng}/></label>
      <label>{label('รายละเอียด เช่น ทางเข้า เวลา ค่าเข้า','Details such as entrance, hours, fee')}
        <input name="details" maxLength={180} defaultValue={old?.details}/></label>
      <label>{label('ที่มาของข้อมูลใหม่','Source of new information')}<input name="source" required maxLength={250}/></label>
      {error && <p role="alert">{label('ตรวจชื่อ พิกัด และที่มา','Check the name, coordinates and source.')}</p>}
      <button className="button primary" type="submit">{label('ดูตัวอย่าง','Preview')}</button>
    </form>
    {preview && <div>
      <p><strong>{preview.searchParams.get('title')}</strong></p>
      <p style={{whiteSpace:'pre-wrap'}}>{preview.searchParams.get('proposal')}</p>
      <p>{label('ยืนยันส่งบน GitHub แล้วติดตามด้วยเลข Issue ที่ได้รับ หมุดยังไม่เปลี่ยนระหว่างตรวจสอบ',
        'Submit on GitHub and track the issue number there. Pins stay unchanged during review.')}</p>
      {online ? <a href={preview.href} target="_blank" rel="noopener noreferrer"
        onClick={e=>{if(!navigator.onLine)e.preventDefault();}}>{label('เปิดแบบฟอร์ม GitHub','Open GitHub form')}</a>
        : <p role="status">{t('offline')} · {label('ยังไม่ได้ส่ง','Not submitted')}</p>}
      <button className="button secondary" onClick={()=>setPreview(undefined)}>{label('กลับไปแก้','Back')}</button>
    </div>}
    <button className="button secondary" onClick={cancel}>{label('ยกเลิก','Cancel')}</button>
  </>;
}

export function Report({online,selected}:{online:boolean;selected?:ReportSelection}) {
  const panel=useRef<HTMLDetailsElement>(null);
  const [open,setOpen]=useState(!!selected);
  const [pins,setPins]=useState<ReportSelection[]>([]);
  const [choice,setChoice]=useState('');
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if (!open || selected) return;
    let revision=0;
    function refresh(){
      const current=++revision;
      setChoice('');
      setPins([]);
      installedAreas().then(areas=>{
        if(current!==revision)return;
        setPins(areas.flatMap(area=>area.pins.map(pin=>({area,pin}))));
        setFailed(false);
      }).catch(()=>{if(current===revision)setFailed(true);});
    }
    refresh();
    window.addEventListener('areas-changed',refresh);
    return ()=>{revision++;window.removeEventListener('areas-changed',refresh);};
  },[open,selected]);
  const target=selected??(choice?pins[Number(choice)]:undefined);
  return <details id="report" ref={panel} className="panel" style={{padding:14,marginTop:12,overflowWrap:'anywhere'}}
    open={open} onToggle={event=>{setOpen(event.currentTarget.open);if(!event.currentTarget.open)setChoice('');}}>
    <summary style={{cursor:'pointer'}}>{label('เสนอหรือแก้ไขหมุด','Suggest or correct a pin')}</summary>
    {open && <>
      <p>{label('ข้อมูลเป็นสาธารณะ ต้องมีบัญชี GitHub ไม่แนบประวัติทริป ระบุเฉพาะจุดสาธารณะ',
        'Suggestions are public and require a GitHub account. No trip history is attached. Use public locations only.')}</p>
      {!selected && <label>{label('เลือกหมุด','Choose pin')}
        <select name="pin" style={selectStyle} value={choice} onChange={e=>setChoice(e.target.value)}>
          <option value="">{label('เพิ่มจุดใหม่','Add new point')}</option>
          {pins.map(({area,pin},index)=><option key={area.id+'/'+pin.id} value={index}>
            {area.name[locale]} · {pin.name[locale]} · {pin.id}
          </option>)}
        </select>
      </label>}
      {!selected && !pins.length && <p>{failed?t('areaFailed'):label('โหลดพื้นที่ด้านบนเพื่อแก้หมุดเดิม','Download an area above to edit existing pins.')}</p>}
      <Proposal key={target?target.area.id+'/'+target.area.version+'/'+target.pin.id:'new'}
        selected={target} online={online} cancel={()=>{if(panel.current)panel.current.open=false;}}/>
    </>}
  </details>;
}
