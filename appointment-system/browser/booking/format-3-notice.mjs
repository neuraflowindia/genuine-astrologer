/** Settings format 3: the notice that counts for one start (docs/format-3-booking.md, "A second notice for some hours").
 * Pure functions of the public read's `providers[].timing` and the server's clock: nothing is sent, nothing is stored.
 * The engine judges every start again with the same rule (start_notice, 086); the shared cases are
 * tests/fixtures/ways-to-talk/start-notices.json. Imported by format-3.mjs too, so its names are used only inside functions. */
import {Format3Error,exactly,frozen,instant,integer,need,plain} from './format-3.mjs';

const CLOCK=/^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const LOCAL=/^\d{4}-\d\d-\d\d[T ]([01][0-9]|2[0-3]):([0-5][0-9])(?::[0-5][0-9])?$/;
const minutes=(value,pattern)=>{const found=typeof value==='string'?pattern.exec(value):null;return found?found[1]*60+Number(found[2]):null;};

/** A person's `timing.notice_bands` (none to three {start, end, notice_minutes}, website time), checked and copied; []
 * when the read carries none. Throws `invalid_response` on anything else. */
export function noticeBands(timing){
 need(plain(timing) && integer(timing.notice_minutes,0,10080));
 const list=timing.notice_bands===undefined?[]:timing.notice_bands;
 need(Array.isArray(list) && list.length<=3 && list.every(band=>exactly(band,['start','end','notice_minutes'])
  && minutes(band.start,CLOCK)!==null && minutes(band.end,CLOCK)!==null && band.start!==band.end && integer(band.notice_minutes,0,10080)));
 return frozen(list.map(({start,end,notice_minutes})=>({start,end,notice_minutes})));
}

/** The band a start lies in, or null. `localStart`: the start's website time, `2027-01-15T22:00:00`. A band holds its
 * `start` and not its `end`; one whose `end` is the smaller runs across midnight. */
export function noticeBand(timing,localStart){
 const bands=noticeBands(timing),at=minutes(localStart,LOCAL);
 if(at===null)throw new Format3Error('invalid_request',{fields:['starts_at']});
 return bands.find(band=>{
  const opens=minutes(band.start,CLOCK),closes=minutes(band.end,CLOCK);
  return opens<closes?at>=opens && at<closes:at>=opens || at<closes;
 }) || null;
}

/** The notice in minutes that counts for a start: its band's own, which replaces the ordinary one (longer or shorter). */
export function startNotice(timing,localStart){
 return (noticeBand(timing,localStart) || timing).notice_minutes;
}

/** An instant's website time, in the form the two functions above take. */
export function websiteTime(starts_at,timezone){
 if(!instant(starts_at))throw new Format3Error('invalid_request',{fields:['starts_at']});
 const part=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,hourCycle:'h23',year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(starts_at)).map(({type,value})=>[type,value]));
 return part.year+'-'+part.month+'-'+part.day+'T'+part.hour+':'+part.minute+':'+part.second;
}

/** Why a start is not free by the clock: null when its notice allows it, else {reason, notice_minutes, band}. `reason`:
 * `passed` (it has begun), `band` (inside its band's own notice; `band` names it) or `notice` (inside the ordinary one).
 * `now`: the answer's `server_now`, never the visitor's clock. It says nothing of bookings, hours or days off. */
export function startWait(timing,{starts_at,now,timezone}){
 const band=noticeBand(timing,websiteTime(starts_at,timezone)),notice_minutes=(band || timing).notice_minutes;
 if(!instant(now))throw new Format3Error('invalid_request',{fields:['now']});
 const ahead=Date.parse(starts_at)-Date.parse(now);
 if(ahead>=notice_minutes*60000)return null;
 return frozen({reason:ahead<0?'passed':band?'band':'notice',notice_minutes,band});
}
