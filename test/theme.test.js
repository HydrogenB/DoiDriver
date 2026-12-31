import test from 'node:test';
import assert from 'node:assert/strict';
import {isNight} from '../src/theme.ts';
import {newestPreview} from '../src/Updates.tsx';

test('solar theme follows local position at the same UTC instant',()=>{
  const chiangMai={lat:18.79,lon:98.98};
  assert.equal(isNight(chiangMai,Date.parse('2027-01-01T06:30:00+07:00')),true);
  assert.equal(isNight(chiangMai,Date.parse('2027-01-01T07:15:00+07:00')),false);
  assert.equal(isNight(chiangMai,Date.parse('2027-01-01T18:30:00+07:00')),true);
  assert.equal(isNight(chiangMai,Date.parse('2027-06-01T18:30:00+07:00')),false);
});
test('only published Android preview artifacts are offered',()=>{
  const build=n=>({tag_name:'v1.0.0-alpha.'+n,assets:[{name:'DoiDriver-Preview.apk',state:'uploaded'}]});
  assert.equal(newestPreview([build(7),build(10),{...build(11),draft:true},{...build(15),assets:[]}]),10);
  assert.throws(()=>newestPreview([]));
});
