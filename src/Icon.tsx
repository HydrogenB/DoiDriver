const paths = {
  search:'M15.5 15.5 21 21M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  obd:'M4 5h16a2 2 0 0 1 2 2l-2 10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2L2 7a2 2 0 0 1 2-2ZM6 10h.3M10 10h.3M14 10h.3M18 10h.3M8 14h.3M12 14h.3M16 14h.3',
  apps:'M5 3h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM16 3h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2V5q0-2 2-2ZM5 14h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2v-3q0-2 2-2ZM17.5 14v7M14 17.5h7',
  person:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-1a8 8 0 0 1 16 0v1',
  chevron:'m9 5 7 7-7 7',
  star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9L6.4 20l1.1-6.2L3 9.6l6.2-.9L12 3Z',
  profile:'M3 19h18M3 15l5-6 4 4 6-9 3 5',
  map:'m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16m6-14v16',
  more:'M4 12a1 1 0 1 0 2 0 1 1 0 0 0-2 0m7 0a1 1 0 1 0 2 0 1 1 0 0 0-2 0m7 0a1 1 0 1 0 2 0 1 1 0 0 0-2 0',
  settings:'M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11M9 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  route:'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 6h8a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h8',
  mountain:'M2 19 9 5l5 9 3-6 5 11ZM7 9l2 2 2-2',
  layers:'m2 8 10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  open:'M3 7V5h7l2 2h8v4M3 7v12h16l3-8H6l-3 8',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  pin:'M19 10q0 5-7 12-7-7-7-12a7 7 0 0 1 14 0ZM9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  stats:'M5 20v-6m7 6V4m7 16V9',
  close:'m6 6 12 12M6 18 18 6',
  play:'M6 4v16l13-8Z',
  pause:'M8 5v14m8-14v14',
  target:'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0ZM12 2v5m0 10v5M2 12h5m10 0h5',
};

export function Icon({name}:{name:keyof typeof paths}) {
  return <svg className="icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <path d={paths[name]}/>
  </svg>;
}
