import { Capacitor } from '@capacitor/core';
import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Map } from 'maplibre-gl';
import { Drive, type Snapshot } from './Drive';
import { actions, start } from '../public/app.js';

const root = createRoot(document.getElementById('root')!);
const map = createRef<Map>();
start(map, (snapshot: Snapshot) => {
  root.render(<Drive snapshot={snapshot} actions={actions}/>);
}, {native: Capacitor.isNativePlatform()});
