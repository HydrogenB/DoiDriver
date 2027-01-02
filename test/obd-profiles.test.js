import test from 'node:test';
import assert from 'node:assert/strict';
import {readTransmission,temperature,requestFor} from '../src/obd/transmission.ts';
import {fuelForDisplay,insights} from '../src/obd/protocol.ts';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const honda=['101E622201000000','2100000000000000','2200000000000000','2300000000000000','24000078'].map(x=>'18 DA F1 1D '+x).join('\r');
const cases=[
 ['mazda','7E1','221E1C','7E9 05 62 1E 1C 05 30',83],
 ['mazdaOil','7E0','221310','7E8 05 62 13 10 19 E4',26.28],
 ['toyota','701','221627','709 05 62 16 27 78 80',80.5],
 ['toyota700','700','221627','708 05 62 16 27 78 80',80.5],
 ['isuzu','7E2','221940','7EA 04 62 19 40 78',80],
 ['isuzu21','621','228042','6A1 04 62 80 42 78',80],
 ['nissan','7E1','22110C','7E9 04 62 11 0C 78',80],
 ['honda','DA1DF1','222201',honda,80]
];
for(const [id,header,cmd,reply,t] of cases)test('targeted read and header restore '+id,async()=>{
 const sent=[],extended=id==='honda';
 const send=command=>{sent.push(command);return command==='ATDPN'?(extended?'A7':'A6'):command===cmd?reply:'OK'};
 assert.equal(await readTransmission(send,false,id),t);
 assert.deepEqual(sent,['ATDPN','ATH1','ATSH'+header,cmd,extended?'ATSHDB33F1':'ATSH7DF','ATH0']);
 for(const raw of ['NO DATA',reply.slice(0,-2),reply.replace('62','7F'),'000 04 62 11 0C 78'])
  assert.equal(temperature(requestFor(id),raw),null);
 const ctx={wire:key=>key==='0100'?'410000100000':key==='010C'?'410C1200':key==='221E1C'&&id==='mazdaOil'?'NO DATA':send(key)};
 runInNewContext(readFileSync('dist/obd-core.js','utf8'),ctx);
 ctx.Obd.dispatch('begin');
 const rows=Array.from({length:8},()=>JSON.parse(ctx.Obd.dispatch(id==='mazdaOil'?'mazda':id)));
 assert.ok(rows.some(x=>x.key===(id==='mazdaOil'?'oil':'atf')&&x.value===t));
});
test('manual km/L covers an unrecognised fuel and clips at midnight',()=>{
 const now=Date.parse('2027-01-02T17:00:00Z');
 const total=insights([-2000,2000].map(t=>({utcMs:now+t,key:'speed',value:90})));
 const shown=fuelForDisplay(total,false,10);
 assert.equal(shown.litres,.01);
 assert.deepEqual(Object.values(shown.days),[.005,.005]);
 assert.equal(fuelForDisplay(total,false).litres,null);
});
