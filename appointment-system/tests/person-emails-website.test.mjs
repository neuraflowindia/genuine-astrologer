/** A person's address never reaches a file of the built website (2.0.0-rc.3): the project file marks her with the word
 * BOOKING_PERSON_EMAILS, the build has the protected value in its environment, as a hosting's build has, and every file it
 * leaves (the pages, the scripts, the lists, the installed copy) is searched for the address. All invented. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lstatSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {buildProofWebsite} from './fixtures/proof-website/build.mjs';

// Made for this run, so the installed copy's own test files cannot hold it.
const ADDRESS='asha.'+randomUUID().slice(0,8)+'@example.test',WORD='BOOKING_PERSON_EMAILS';
const available=Boolean(process.env.BOOKING_BROWSER_NODE_MODULES);
const files=folder=>readdirSync(folder).flatMap(name=>{
 const path=join(folder,name),state=lstatSync(path);
 return state.isSymbolicLink()?[]:state.isDirectory()?files(path):[path];
});

test('the built website holds the word and never the address',
 {skip:!available && 'The pinned browser packages are required (BOOKING_BROWSER_NODE_MODULES)',timeout:180000},async()=>{
 const out=mkdtempSync(join(tmpdir(),'appointment-person-emails-')),before=process.env[WORD];
 const marked={resource_notifications:{asha:WORD},resource_calendars:{asha:WORD}};
 const build=folder=>buildProofWebsite({out:resolve(out,folder),layout:'single-form',setting:'one-provider',installation:marked});
 try{
  delete process.env[WORD];
  await assert.rejects(build('without'),error=>error.message.includes(WORD) && !error.message.includes('@'));
  process.env[WORD]=JSON.stringify({asha:ADDRESS});
  const made=await build('with'),found=files(made.BOOKING_WEBSITE_PROOF_PROJECT);
  assert(found.some(path=>path.includes('/website/dist/')) && found.some(path=>path.endsWith('/appointment-settings/project.json')));
  assert.deepEqual(found.filter(path=>readFileSync(path).includes(ADDRESS)),[]);
  assert.deepEqual(JSON.parse(readFileSync(resolve(made.BOOKING_WEBSITE_PROOF_PROJECT,'appointment-settings/project.json'))).resource_calendars,{asha:WORD});
 }finally{
  if(before===undefined)delete process.env[WORD];else process.env[WORD]=before;
  rmSync(out,{recursive:true,force:true});
 }
});
