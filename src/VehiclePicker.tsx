import {useLayoutEffect,useRef} from 'react';
import {t} from './i18n';
import {paintModel,chooseVehicle,color,kinds,paints,vehicle,type Kind,type Paint} from './map/vehicle';

export function VehicleIcon({kind}:{kind:Kind}){
  const ref=useRef<HTMLCanvasElement>(null);
  const tint=color(vehicle.paint);
  useLayoutEffect(()=>paintModel(ref.current!,kind,tint,kind==='arrow'?0:31,kind==='arrow'?0:55),[kind,tint]);
  return <canvas ref={ref} aria-hidden="true"/>;
}

export function VehiclePicker({refresh}:{refresh:()=>void}){
  return <section id="vehicles">
    <fieldset>
      <legend>{t('markerStyle')} · <strong>{t(vehicle.kind)}</strong></legend>
      <div className="marker-options">{kinds.map(kind=>
        <button key={kind} aria-label={t(kind)} title={t(kind)} aria-pressed={vehicle.kind===kind}
          onClick={()=>{chooseVehicle({...vehicle,kind});refresh();}}>
          <VehicleIcon kind={kind}/>
        </button>
      )}</div>
    </fieldset>
    <fieldset>
      <legend>{t('markerPaint')} · <strong>{t(vehicle.paint)}</strong></legend>
      <div className="marker-options swatches">{(Object.keys(paints) as Paint[]).map(paint=>
        <button key={paint} aria-pressed={vehicle.paint===paint} aria-label={t(paint)} title={t(paint)}
          onClick={()=>{chooseVehicle({...vehicle,paint});refresh();}}>
          <span style={{background:paints[paint]||'linear-gradient(125deg,#237bff 50%,#00815d 50%)'}}/>
        </button>
      )}</div>
    </fieldset>
  </section>;
}
