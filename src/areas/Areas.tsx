import { Icon } from '../Icon';
import {useEffect,useState} from 'react';
import {locale,t} from '../i18n';
import {areaSlots,download,rollback,type AreaVersion} from './install';

export function Areas({locked}:{locked:boolean}) {
  const [catalog,setCatalog]=useState<AreaVersion[]>([]);
  const [slots,setSlots]=useState<Awaited<ReturnType<typeof areaSlots>>>([]);
  const [busy,setBusy]=useState('');
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const refresh=()=>areaSlots().then(setSlots).catch(()=>setFailed(true));
    void refresh();
    window.addEventListener('areas-changed',refresh);
    fetch('/areas/manifest.json',{redirect:'error'}).then(async response=>{
      if (!response.ok) throw Error('Manifest');
      const list=await response.json();
      if (!Array.isArray(list) || list.some(v=>!v.name?.en || !v.name.th || !v.bytes)) throw Error('Catalog');
      setCatalog(list);
    }).catch(()=>setFailed(true));
    return ()=>window.removeEventListener('areas-changed',refresh);
  },[]);
  async function change(item:AreaVersion,revert=false) {
    setBusy(item.id);
    setFailed(false);
    try {await (revert ? rollback(item.id) : download(item));}
    catch {setFailed(true);}
    finally {setBusy('');}
  }
  const list=[...catalog,...slots.map(s=>s.current).filter(v=>!catalog.some(c=>c.id===v.id))];
  return <section id="areas" tabIndex={-1} className="panel">
    <h2><Icon name="download"/>{t('areaHeading')}</h2>
    <p>{t('areaContents')}</p>
    <small>{t('areaLimit')}</small>
    {list.map(item=>{
      const slot=slots.find(s=>s.current.id===item.id);
      const current=slot?.current;
      const installed=current?.sha256===item.sha256;
      return <div className="pack" key={item.id}>
        <h3><Icon name="mountain"/>{item.name[locale]}</h3><p>{item.version} · {Math.ceil(item.bytes/1000)} KB
          <br/>{item.source} · {item.license}
          {item.channel==='preview' && <><br/>{t('areaPreview')}</>}</p>
        {current && <p data-installed>{t('areaInstalled')} · {current.version}
          {current.channel==='preview' && ' · '+t('areaPreview')}</p>}
        <div className="actions">
          {!installed && <button className="button primary" disabled={locked || !!busy}
            onClick={()=>change(item)}><Icon name="download"/>{busy===item.id ? t('areaLoading') : t('areaDownload')}</button>}
          {slot?.previous && <button className="button secondary" disabled={locked || !!busy}
            onClick={()=>change(item,true)}>{t('areaRestore')} · {slot.previous.version}</button>}
        </div>
      </div>;
    })}
    {failed && <p role="alert">{t('areaFailed')}</p>}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
  </section>;
}
