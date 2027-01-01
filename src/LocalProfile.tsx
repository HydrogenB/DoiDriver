import {About} from './About';
import {Icon} from './Icon';
import {Updates} from './Updates';
import {VehicleIcon,VehiclePicker} from './VehiclePicker';
import type {DriveProps} from './Drive';
import {choice,t,type Choice} from './i18n';
import {theme,type Theme} from './theme';
import {vehicle} from './map/vehicle';

type ProfileProps = {
  visible: boolean;
  editMarker: boolean;
  recording: boolean;
  openMarker: () => void;
  actions: Pick<DriveProps['actions'], 'language'|'theme'|'refreshVehicle'>;
};

export function LocalProfile({visible,editMarker,recording,openMarker,actions}:ProfileProps){
  return <div className="local-profile" hidden={!visible}>
    {visible&&editMarker&&<VehiclePicker refresh={actions.refreshVehicle}/>}
    <div className="local-profile-home" hidden={editMarker}>
      <div className="profile-identity">
        <img src="/brand-192.png" width="64" height="64" alt=""/>
        <div><h3>{t('profileName')}</h3><p>{t('localProfileNote')}</p></div>
      </div>
      <section className="profile-section" aria-labelledby="settings">
        <h3 id="settings">{t('settings')}</h3>
        <label className="profile-row">
          <span>{t('language')}</span>
          <select id="language" value={choice} onChange={event=>actions.language(event.target.value as Choice)}>
            <option value="auto">{t('auto')}</option><option lang="th" value="th">ไทย</option>
            <option lang="en" value="en">English</option>
          </select>
        </label>
        <label className="profile-row">
          <span>{t('theme')}</span>
          <select id="theme" value={theme} onChange={event=>actions.theme(event.target.value as Theme)}>
            {(['auto','light','dark'] as const).map(mode=><option key={mode} value={mode}>{t(mode)}</option>)}
          </select>
        </label>
        <button id="marker-settings" className="profile-row" type="button" onClick={openMarker}>
          <span className="marker-preview"><VehicleIcon kind={vehicle.kind}/></span>
          <span className="profile-row-copy">{t('markerStyle')}<small>{t(vehicle.kind)} · {t(vehicle.paint)}</small></span>
          <Icon name="chevron"/>
        </button>
      </section>
      <Updates recording={recording} visible={visible&&!editMarker}/>
      <About/>
    </div>
  </div>;
}
