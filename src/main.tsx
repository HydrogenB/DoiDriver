import {resume as resumeObd} from './obd/session';
import { Capacitor } from '@capacitor/core';
import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Map } from 'maplibre-gl';
import {applyTheme} from './theme';
import {Welcome,needsWelcome} from './Welcome';
import {updateLanguage} from './i18n';
import { Drive, type Snapshot } from './Drive';
import { actions, start } from '../public/app.js';

const root = createRoot(document.getElementById('root')!);
const map = createRef<Map>();
function enter(position?:GeolocationCoordinates){
  resumeObd();
  start(map, (snapshot: Snapshot) => {
    root.render(<Drive snapshot={snapshot} actions={actions}/>);
  }, {native: Capacitor.isNativePlatform(), initialLocation: position});
}
updateLanguage();
applyTheme();
if(needsWelcome()) root.render(<Welcome finish={enter}/>);
else enter();
