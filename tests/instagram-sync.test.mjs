import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Sin permisos de red: incluso si se rompe la simulación no puede publicar.
function simulate(t, mode) {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), 'ig-offer-'));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  fs.mkdirSync(path.join(cwd, 'data'));
  const history = path.join(cwd, 'data/instagram-publications.json');
  if (mode === 'corrupt') fs.writeFileSync(history, '{');
  const offers = [{
    message_id: 42, title: 'Pizarra de madera', price: '12,99 €', image: '/tg/42.jpg',
    date: Math.floor(Date.now() / 1000) - 60,
  }];
  const summary = path.join(cwd, 'data/summary.md');
  if (mode.startsWith('first-')) {
    offers.push({ ...offers[0], message_id: 43, title: 'Philips Lumea Serie 7000 BRI920/00',
      price: '219,00 €', image: '/tg/43.jpg', date: offers[0].date - 1 });
    if (mode === 'first-published') fs.writeFileSync(history, JSON.stringify({published:[{offerId:'21'}]}));
  }
  if (mode.startsWith('next-')) offers.push({
    ...offers[0], message_id: 43, title: 'Caja de herramientas', image: '/tg/43.jpg', date: offers[0].date - 1,
  });
  fs.writeFileSync(path.join(cwd, 'data/offers.json'), JSON.stringify(offers));
  const entry = new URL('../scripts/sync-instagram.mjs', import.meta.url);
  const run = spawnSync(process.execPath, ['--permission', '--allow-fs-read=*', '--allow-fs-write=./data', '--input-type=module', '-e', `
    globalThis.fetch = async (url, opts) => {
      const {pathname, hostname} = new URL(url);
      console.log(opts.method || 'GET', hostname, pathname);
      if (hostname === 'chollosaldia.com') {
        if (pathname === '/oferta/43/') return new Response('<title>Philips Lumea por 219,00 € | Chollos al Día</title>pdt.tradedoubler.com');
        if (opts.headers?.authorization) throw Error('Se envió autorización a la web');
        if (pathname === '/tg/42.jpg') {
          if (process.env.CASE === 'next-404') return new Response('', {status:404});
          if (process.env.CASE === 'next-timeout') throw Error('timeout');
          if (process.env.CASE === 'next-type') return new Response('png',{headers:{'content-type':'image/png'}});
        }
        return new Response('foto', {headers:{'content-type':'image/jpeg'}});
      }
      if (process.env.CASE === 'expired') return Response.json({error:{code:190,message:'no-revelar'}},{status:401});
      if (pathname.endsWith('/42')) return Response.json({username:process.env.CASE === 'wrong'?'otra':'chollosaldia.esp'});
      if (pathname.endsWith('/media') && opts.method === 'GET') return Response.json({data:['duplicate','next-duplicate'].includes(process.env.CASE)?[{caption:'https://chollosaldia.com/oferta/42/'}]:[]});
      if (pathname.endsWith('/media')) return Response.json({id:'55'});
      if (pathname.endsWith('/55')) return Response.json({status_code:process.env.CASE === 'failed'?'ERROR':'FINISHED'});
      if (pathname.endsWith('/media_publish')) return Response.json({id:'99'});
      throw Error('Petición inesperada');
    };
    await import('${entry.href}');
  `], { cwd, encoding:'utf8', env: {
    SystemRoot:process.env.SystemRoot, CASE:mode, INSTAGRAM_USER_ID:'42',
    GITHUB_STEP_SUMMARY:summary,
    INSTAGRAM_ACCESS_TOKEN:mode === 'missing' ? '' : 'no-revelar', INSTAGRAM_FORCE:'true',
    INSTAGRAM_CHECK_ONLY:String(mode === 'check'),
    INSTAGRAM_FIRST_OFFER: mode.startsWith('first-') ? '43' : '',
    INSTAGRAM_FIRST_PRICE: mode === 'first-price' ? '190,00€' : '219,00€',
  }});
  const log = run.stdout + run.stderr + (fs.existsSync(summary) ? fs.readFileSync(summary,'utf8') : '');
  assert.doesNotMatch(log, /no-revelar/);
  return { log, status:run.status, history:fs.existsSync(history) ? fs.readFileSync(history,'utf8') : null };
}

test('la prueba manual lee perfil e historial sin publicar ni con publicación forzada', t => {
  const r = simulate(t, 'check');
  assert.equal(r.status, 0, r.log);
  assert.match(r.log, /GET graph.facebook.com .*\/42/);
  assert.match(r.log, /GET graph.facebook.com .*\/42\/media/);
  assert.doesNotMatch(r.log, /POST/);
  assert.equal(r.history, null);
});
test('el estreno respeta la selección expresa y no sustituye la ficha', t => {
  const r = simulate(t, 'first-ok');
  assert.equal(r.status, 0, r.log);
  assert.deepEqual(JSON.parse(r.history).published.map(p => p.offerId), ['43']);
  assert.equal((r.log.match(/POST .*\/media_publish/gu) || []).length, 1);
});
for (const mode of ['first-price', 'first-published']) {
  test('no envía el estreno si hay historial o cambia el precio: ' + mode, t => {
    const r = simulate(t, mode);
    assert.equal(r.status, mode === 'first-price' ? 1 : 0, r.log);
    assert.doesNotMatch(r.log, /POST/);
  });
}
test('sin acceso queda constancia en el resumen y no hay llamadas de red', t => {
  const r = simulate(t, 'missing');
  assert.equal(r.status, 1, r.log);
  assert.match(r.log, /### Instagram .*@chollosaldia\.esp/u);
  assert.match(r.log, /INSTAGRAM_ACCESS_TOKEN/);
  assert.doesNotMatch(r.log, /POST|GET|INSTAGRAM_USER_ID/);
  assert.equal(r.history, null);
});
for (const mode of ['next-404', 'next-timeout', 'next-type', 'next-duplicate']) {
  test('pasa a la segunda oferta sin repetir ningún envío: ' + mode, t => {
    const r = simulate(t, mode);
    assert.equal(r.status, 0, r.log);
    assert.deepEqual(JSON.parse(r.history).published.map(p => p.offerId), ['43']);
    assert.equal((r.log.match(/POST .*\/media_publish/gu) || []).length, 1);
    assert.match(r.log, /GET chollosaldia.com \/tg\/43.jpg/);
  });
}
for (const mode of ['wrong', 'expired', 'duplicate', 'corrupt', 'failed']) {
  test('Instagram no publica ante ' + mode, t => {
    const r = simulate(t, mode);
    assert.equal(r.status, mode === 'duplicate' ? 0 : 1, r.log);
    assert.doesNotMatch(r.log, /media_publish/);
    if (mode !== 'failed') assert.doesNotMatch(r.log, /POST/);
    assert.equal(r.history, mode === 'corrupt' ? '{' : null);
    if (mode === 'expired') assert.match(r.log,/190/);
  });
}
test('solo guarda el envío confirmado después de comprobar la foto', t => {
  const r = simulate(t, 'ok');
  assert.equal(r.status, 0, r.log);
  assert.match(r.log,/POST .*\/media\r?\nGET .*\/55\r?\nPOST .*\/media_publish/);
  assert.equal(JSON.parse(r.history).published[0].mediaId,'99');
});
