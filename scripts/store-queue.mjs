import { setTimeout as sleep } from 'node:timers/promises';
import { readFileSync } from 'node:fs';

export function amazonSearch(wait = sleep) {
  let started = false;
  return async request => {
    if (started) await wait(1500);
    started = true;
    try { return await request(); }
    catch (error) {
      if (!/rate limit|429|TooManyRequests/i.test(error.message)) throw error;
      await wait(5000);
      return request();
    }
  };
}

// Each worker has its own discovery files. Only the owner may send and
// rewrite offers.json; the OS exit event releases ownership, even on failure.
export function runStores(names, launch) {
  const queue = [], failed = [];
  let owner;
  function advance() {
    if (owner || !queue.length) return;
    owner = queue.shift();
    owner.send('publish');
  }
  return Promise.all(names.map(name => new Promise(resolve => {
    const child = launch(name);
    child.once('message', message => {
      if (message !== 'ready') return;
      queue.push(child);
      advance();
    });
    child.once('close', code => {
      if (code !== 0) failed.push(name);
      const pos = queue.indexOf(child);
      if (pos >= 0) queue.splice(pos, 1);
      if (owner === child) owner = undefined;
      advance();
      resolve();
    });
  }))).then(() => failed);
}

export async function publicationTurn(file, offers) {
  if (process.env.STORE_QUEUE_WORKER !== '1') return;
  await new Promise((resolve, reject) => {
    process.once('disconnect', () => reject(Error('Cola de publicación desconectada')));
    process.once('message', msg => msg === 'publish' ? resolve() : reject(Error('Turno incorrecto')));
    process.send('ready');
  });
  // Fail closed on missing/corrupt state instead of treating it as empty.
  const current = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(current)) throw Error('Catálogo no válido');
  offers.length = 0;
  for (const offer of current) offers.push(offer);
  process.disconnect();
}
