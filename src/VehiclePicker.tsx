import {createPortal} from 'react-dom';
import {t} from './i18n';
import {artwork,chooseVehicle,color,kinds,paints,vehicle,type Kind,type Paint} from './map/vehicle';

function VehicleIcon({kind}:{kind:Kind}){
  return <svg viewBox="0 0 64 64" aria-hidden="true" data-kind={kind} strokeLinejoin="round" style={{color:color(vehicle.paint)}}>
    {artwork[kind].map(([fill,d,stroke,width],i)=>
      <path key={i} d={d} fill={fill} stroke={stroke} strokeWidth={width}/>)}
  </svg>;
}

export function MapVehicle({element}:{element?:HTMLElement}){
  return element?createPortal(<VehicleIcon kind={vehicle.kind}/>,element):null;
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
