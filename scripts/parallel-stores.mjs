import { fork } from 'node:child_process';
import { runStores } from './store-queue.mjs';

const stores = ['amazon-deals','aliexpress-deals','miravia-deals','awin-retailers','mediamarkt-deals'];
const failed = await runStores(stores.filter((_,i) => process.env['RUN_STORE_' + i] === 'true'), name => {
  const child = fork(new URL('./sync-' + name + '.mjs', import.meta.url), [], {
    env: { ...process.env, STORE_QUEUE_WORKER: '1' },
  });
  // Only time out discovery, never interrupt a Telegram send or catalogue write.
  const timer = setTimeout(() => child.kill(), 20 * 60 * 1000);
  child.once('message', () => clearTimeout(timer));
  child.once('close', () => clearTimeout(timer));
  child.on('error', () => console.warn('::warning::Error de proceso: ' + name));
  return child;
});
if (failed.length) {
  console.warn('::warning::Revisar tiendas: ' + failed.join(', '));
  process.exitCode = 1;
}
