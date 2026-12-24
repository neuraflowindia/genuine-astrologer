/** The second notice in the page (browser/booking/format-3-notice.mjs): the cases the database runs too, the read's bands
 * checked and copied, a start's website time, and why a start is not free. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync,cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {noticeBand,noticeBands,startNotice,startWait,websiteTime} from '../browser/booking/format-3-notice.mjs';
import {Format3Error} from '../browser/booking/format-3.mjs';

const {cases}=JSON.parse(readFileSync(new URL('./fixtures/ways-to-talk/start-notices.json',import.meta.url),'utf8'));
const NIGHT={start:'22:00',end:'06:00',notice_minutes:1440},KOLKATA='Asia/Kolkata';
const timing=(...bands)=>({notice_minutes:90,horizon_days:21,...(bands.length?{notice_bands:bands}:{})});
const refuses=(action,code,fields=[])=>assert.throws(action,error=>error instanceof Format3Error && error.code===code
 && error.fields.join()===fields.join());

test('every shared case',()=>{
 assert.ok(cases.length>=21);
 for(const item of cases)assert.equal(startNotice(item.timing,item.start),item.notice_minutes,item.name);
});

test('the bands of the read: copied, frozen, none when it carries none',()=>{
 const given=timing(NIGHT),bands=noticeBands(given);
 assert.deepEqual(bands,[NIGHT]);
 assert.ok(Object.isFrozen(bands) && Object.isFrozen(bands[0]) && bands[0]!==given.notice_bands[0]);
 assert.deepEqual(noticeBands(timing()),[]);
 assert.equal(noticeBand(given,'2027-01-15T21:59:59'),null);
 assert.deepEqual(noticeBand(given,'2027-01-15T22:00'),NIGHT);
 assert.deepEqual(noticeBand(given,'2027-01-15 05:59:59'),NIGHT);
});

test('a read that says something else is refused, never guessed at',()=>{
 for(const value of [null,undefined,[],{},{notice_minutes:-1},{notice_minutes:10081},{notice_minutes:'90'},
  ...[null,{},'22:00',[NIGHT,NIGHT,NIGHT,NIGHT],[null],[{...NIGHT,weekday:0}],[{start:'22:00',end:'06:00'}],[{...NIGHT,start:'24:00'}],
   [{...NIGHT,end:'24:00'}],[{...NIGHT,end:'6:00'}],[{...NIGHT,start:1320}],[{...NIGHT,end:'22:00'}],[{...NIGHT,notice_minutes:1.5}],
   [{...NIGHT,notice_minutes:10081}],[{...NIGHT,notice_minutes:-1}]].map(notice_bands=>({notice_minutes:90,notice_bands}))])
  refuses(()=>noticeBands(value),'invalid_response');
 for(const start of [null,undefined,'','22:00','2027-01-15','2027-01-15T24:00:00','2027-01-15T22:60:00','2027-01-15T22:00:00Z',5])
  refuses(()=>startNotice(timing(NIGHT),start),'invalid_request',['starts_at']);
});

test('a start in the website\'s time, whatever the visitor\'s',()=>{
 assert.equal(websiteTime('2027-01-15T16:30:00+00:00',KOLKATA),'2027-01-15T22:00:00');
 assert.equal(websiteTime('2027-01-15T18:30:00Z',KOLKATA),'2027-01-16T00:00:00');
 assert.equal(websiteTime('2027-01-15T22:00:00.000000+05:30',KOLKATA),'2027-01-15T22:00:00');
 // The hour New York has twice reads the same both times; the one it skips never comes out.
 assert.equal(websiteTime('2027-11-07T05:30:00Z','America/New_York'),'2027-11-07T01:30:00');
 assert.equal(websiteTime('2027-11-07T06:30:00Z','America/New_York'),'2027-11-07T01:30:00');
 assert.equal(websiteTime('2027-03-14T07:00:00Z','America/New_York'),'2027-03-14T03:00:00');
 for(const value of [null,'2027-01-15T22:00:00','tonight'])refuses(()=>websiteTime(value,KOLKATA),'invalid_request',['starts_at']);
});

test('why a start is not free yet, to the minute',()=>{
 const starts={'21:30':90,'22:00':1440,'23:30':1440,'00:00':1440,'05:30':1440,'06:00':90};
 for(const [local,notice_minutes] of Object.entries(starts)){
  const starts_at='2027-01-12T'+local+':00+05:30',band=notice_minutes===1440?NIGHT:null;
  const ask=(minutes,seconds=0)=>startWait(timing(NIGHT),{starts_at,timezone:KOLKATA,
   now:new Date(Date.parse(starts_at)-minutes*60000+seconds*1000).toISOString()});
  assert.equal(ask(notice_minutes),null,local);
  assert.deepEqual(ask(notice_minutes-1),{reason:band?'band':'notice',notice_minutes,band},local);
  assert.deepEqual(ask(notice_minutes,1),{reason:band?'band':'notice',notice_minutes,band},local);
  assert.deepEqual(ask(90),band?{reason:'band',notice_minutes,band}:null,local);
  assert.deepEqual(ask(0),{reason:band?'band':'notice',notice_minutes,band},local);
  assert.deepEqual(ask(-1),{reason:'passed',notice_minutes,band},local);
  assert.ok(Object.isFrozen(ask(-1)));
 }
});

test('a band may be the shorter one, down to none',()=>{
 const noon={start:'12:00',end:'13:00',notice_minutes:0},starts_at='2027-01-12T12:30:00+05:30';
 assert.equal(startWait(timing(noon),{starts_at,now:starts_at,timezone:KOLKATA}),null);
 assert.equal(startWait(timing(noon),{starts_at,now:'2027-01-12T12:30:01+05:30',timezone:KOLKATA}).reason,'passed');
 refuses(()=>startWait(timing(noon),{starts_at,now:'now',timezone:KOLKATA}),'invalid_request',['now']);
});

test('format-3.mjs may hand these on: the two import each other, whichever a page asks for first',()=>{
 const folder=mkdtempSync(join(tmpdir(),'notice-'));
 try{
  cpSync(new URL('../browser',import.meta.url),folder,{recursive:true});
  const main=join(folder,'booking/format-3.mjs'),line="export {noticeBands,noticeBand,startNotice,startWait,websiteTime} from './format-3-notice.mjs';";
  if(!readFileSync(main,'utf8').includes('./format-3-notice.mjs'))appendFileSync(main,'\n'+line+'\n');
  for(const order of [['format-3','format-3-notice'],['format-3-notice','format-3']]){
   const code=order.map((name,index)=>'const m'+index+"=await import('./booking/"+name+".mjs');").join('')
    +"for(const m of [m0,m1])console.log(m.startNotice({notice_minutes:90,notice_bands:[{start:'22:00',end:'06:00',notice_minutes:1440}]},'2027-01-15T23:00:00'));";
   assert.equal(execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:folder,encoding:'utf8'}),'1440\n1440\n',order.join());
  }
 }finally{rmSync(folder,{recursive:true,force:true});}
});
