import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { filterDuplicateDeals } from '../scripts/offer-deduplication.mjs';

test('real child processes receive exclusive turns and refresh the catalogue', async () => {
  const moduleUrl = new URL('../scripts/store-queue.mjs', import.meta.url).href;
  const childCode = `
    import { publicationTurn } from '${moduleUrl}';
    const offers = [];
    await publicationTurn('data/offers.json', offers);
    if (!offers.length) process.exitCode = 1;
  `;
  const failures = await runStores(['one','two'], () => spawn(process.execPath,
    ['--input-type=module','-e',childCode], {
      env: { ...process.env, STORE_QUEUE_WORKER:'1' }, stdio:['ignore','ignore','inherit','ipc'],
    }));
  assert.deepEqual(failures, []);
});

test('same deal from two stores is not sent twice after refresh', () => {
  const candidate = { title:'Auriculares Sony WH-1000XM5 negros', price:'180,00 €', store:'Amazon' };
  assert.deepEqual(filterDuplicateDeals([candidate],[{...candidate,store:'Miravia'}]),[]);
});
import { runStores, amazonSearch } from '../scripts/store-queue.mjs';

test('slow discovery does not block faster shops, publishing is exclusive even after failure', async () => {
  const jobs = {}, sent = [];
  const result = runStores(['ali','amazon','miravia'], name => {
    const child = jobs[name] = new EventEmitter();
    child.send = () => sent.push(name);
    return child;
  });
  jobs.amazon.emit('message','ready');
  jobs.miravia.emit('message','ready');
  jobs.ali.emit('message','ready');
  assert.deepEqual(sent,['amazon']);
  jobs.amazon.emit('close',1);
  assert.deepEqual(sent,['amazon','miravia']);
  jobs.miravia.emit('close',0);
  jobs.ali.emit('close',0);
  assert.deepEqual(sent,['amazon','miravia','ali']);
  assert.deepEqual(await result,['amazon']);
});

test('Amazon spaces calls and retries throttling only once', async () => {
  const waits = [];
  const run = amazonSearch(async ms => waits.push(ms));
  let calls = 0;
  await run(async () => ++calls);
  await assert.rejects(run(async () => { calls++; throw Error('Request rate limit exceeded'); }));
  assert.equal(calls,3);
  assert.deepEqual(waits,[1500,5000]);
});
