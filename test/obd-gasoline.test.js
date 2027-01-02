import assert from 'node:assert/strict';
import test from 'node:test';
import {insights,decode,pollPlan,fuelForDisplay,filteredLevel,fuelDay,gasolineRate} from '../src/obd/protocol.ts';

const point=(utcMs,key,value)=>({utcMs,key,value});
const sample=utcMs=>[point(utcMs,'speed',90),point(utcMs,'maf',14.7*7.45)];
test('MAF is gasoline only, direct consumption is never double-counted',()=>{
 const rows=[...sample(0),...sample(4000)];
 const est=insights(rows);
 assert.equal(fuelForDisplay(est,false).litres,null);
 assert.ok(Math.abs(fuelForDisplay(est,true).litres-.04)<1e-9);
 assert.equal(est.pairedKm,.1);
 const petrol=decode('fuelType','7E8 03 41 51 01');
 assert.equal(petrol,1);
 assert.equal(fuelForDisplay(insights([...rows,point(5000,'fuelType',petrol)]),false).coverage,4000);
 assert.equal(fuelForDisplay(insights([...rows,point(5000,'fuelType',4)]),true).litres,null);
 const direct=insights([...rows,point(5000,'fuelRate',9),...sample(6000),point(9000,'fuelRate',9)]);
 assert.equal(direct.source,'direct');
 assert.equal(direct.litres,.01);
 assert.equal(insights([...sample(0),...sample(9000)]).litres,null);
 assert.ok(Math.abs(gasolineRate(14.7*7.45)-36)<1e-9);
});
test('split consumption across Thai midnight and isolate periods and gaps',()=>{
 const midnight=Date.parse('2027-01-02T17:00:00Z');
 const rows=[point(midnight-2000,'fuelRate',0),point(midnight+2000,'fuelRate',36)];
 const total=insights(rows);
 assert.equal(total.days[fuelDay(midnight)-1],.005);
 assert.equal(total.days[fuelDay(midnight)],.015);
 assert.equal(insights(rows,[midnight,Infinity]).litres,.015);
 assert.equal(insights(rows,[-Infinity,midnight]).litres,.005);
});
test('fuel gauge filters spikes without changing raw samples',()=>{
 const rows=[point(0,'fuel',80),point(2000,'fuel',60),point(3000,'fuel',20),point(4000,'fuel',60)];
 assert.equal(filteredLevel(rows),60);
 assert.equal(rows[2].value,20);
 assert.equal(filteredLevel([...rows,point(35000,'fuel',40)]),40);
});
test('recording verifies missing fuel and oil PIDs even after a long connected idle',()=>{
 const plan=pollPlan(['rpm','speed','maf']);
 const seen=[];
 for(let i=0;i<50;i++){
  const list=plan.cycle(i*1500,i>=20);
  assert.ok(list.indexOf('speed')<list.indexOf('maf'));
  if(i>=20)seen.push(...list);
  for(const key of list)plan.read(key,({rpm:'410C1111',speed:'410D12',maf:'41100100'})[key]??'NO DATA',i*1500);
 }
 for(const key of ['fuelRate','oil'])assert.equal(seen.filter(k=>k===key).length,1);
 assert.ok(!seen.includes('atf'));
});
