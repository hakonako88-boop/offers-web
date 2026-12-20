import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

test('preserves old Telegram links only for the correct exported offer', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chollos-export-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'dist', 'client'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'dist', 'server'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(dir, 'dist', 'server', 'index.js'), `
    export default { async fetch(request) {
      const p = new URL(request.url).pathname;
      if (p === '/sitemap.xml') return new Response('<loc>https://chollosaldia.com/oferta/active/</loc><loc>https://chollosaldia.com/chollos/nueva-categoria/</loc>');
      if (p === '/productos-manifest.json') return Response.json({products: []});
      if (p === '/oferta/missing') return new Response('Not found', {status: 404});
      if (p === '/oferta/active' && process.env.TEST_ACTIVE_COLLISION === 'true') return new Response('<article data-offer-id="different-product">Wrong product</article>');
      if (p === '/oferta/collision') return new Response('<article data-offer-id="different-product">Wrong product</article>');
      const id = p.startsWith('/oferta/') ? p.slice('/oferta/'.length) : '';
      return new Response('<html><body><article data-offer-id="' + id + '">Real page: ' + p + '</article></body></html>');
    }};
  `);
  fs.writeFileSync(path.join(dir, 'data', 'offers.json'), JSON.stringify([
    {message_id: 4473, source_product_id: 'aliexpress:3256812511037916'},
    {message_id: 4000, source_product_id: 'active'},
    {message_id: 4001, source_product_id: 'missing'},
    {message_id: 600, source_product_id: 'active'},
    {message_id: 602, source_product_id: '600'},
    {message_id: 700, source_product_id: 'active'},
    {message_id: 700, source_product_id: 'aliexpress:3256812511037916'},
    {message_id: 800, source_product_id: 'collision'},
  ]));
  execFileSync(process.execPath, [path.resolve('scripts/export-github.mjs')], { cwd: dir, stdio: 'pipe' });
  assert.ok(fs.existsSync(path.join(dir,'out-github','chollos','nueva-categoria','index.html')), 'Categoría del sitemap sin exportar');
  const read = (id) => fs.readFileSync(path.join(dir, 'out-github', 'oferta', id, 'index.html'), 'utf8');
  assert.equal(fs.existsSync(path.join(dir, 'out-github', 'oferta', '4473', 'index.html')), true, 'the historical Telegram URL must be exported');
  assert.match(read('4473'), /url=\/oferta\/aliexpress-3256812511037916\//);
  assert.match(read('4000'), /url=\/oferta\/active\//);
  assert.equal(fs.existsSync(path.join(dir, 'out-github', 'oferta', '4001', 'index.html')), false);
  assert.match(read('600'), /Real page: \/oferta\/600/);
  assert.equal(fs.existsSync(path.join(dir, 'out-github', 'oferta', '700', 'index.html')), false);
  assert.equal(fs.existsSync(path.join(dir, 'out-github', 'oferta', '800', 'index.html')), false, 'a page for another product must not become a redirect target');
  execFileSync(process.execPath, [path.resolve('scripts/export-github.mjs')], {
    cwd: dir, stdio: 'pipe', env: { ...process.env, EXPORT_HISTORICAL_TELEGRAM_REDIRECTS: 'false' },
  });
  assert.equal(fs.existsSync(path.join(dir, 'out-github', 'oferta', '4473', 'index.html')), false);
  assert.match(read('4000'), /url=\/oferta\/active\//);
  assert.throws(() => execFileSync(process.execPath, [path.resolve('scripts/export-github.mjs')], {
    cwd: dir, stdio: 'pipe', env: { ...process.env, TEST_ACTIVE_COLLISION: 'true' },
  }), (error) => /La ficha exportada no coincide/.test(String(error.stderr)));
});
