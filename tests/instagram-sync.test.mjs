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
  fs.writeFileSync(path.join(cwd, 'data/offers.json'), JSON.stringify([{
    message_id: 42, title: 'Pizarra de madera', price: '12,99 €', image: '/tg/42.jpg',
    date: Math.floor(Date.now() / 1000) - 60,
  }]));
  const entry = new URL('../scripts/sync-instagram.mjs', import.meta.url);
  const run = spawnSync(process.execPath, ['--permission', '--allow-fs-read=*', '--allow-fs-write=./data', '--input-type=module', '-e', `
    globalThis.fetch = async (url, opts) => {
      const {pathname, hostname} = new URL(url);
      console.log(opts.method || 'GET', hostname, pathname);
      if (hostname === 'chollosaldia.com') {
        if (opts.headers?.authorization) throw Error('Se envió autorización a la web');
        return new Response('foto', {headers:{'content-type':'image/jpeg'}});
      }
      if (process.env.CASE === 'expired') return Response.json({error:{code:190,message:'no-revelar'}},{status:401});
      if (pathname.endsWith('/42')) return Response.json({username:process.env.CASE === 'wrong'?'otra':'chollosaldia.esp'});
      if (pathname.endsWith('/media') && opts.method === 'GET') return Response.json({data:process.env.CASE === 'duplicate'?[{caption:'https://chollosaldia.com/oferta/42/'}]:[]});
      if (pathname.endsWith('/media')) return Response.json({id:'55'});
      if (pathname.endsWith('/55')) return Response.json({status_code:process.env.CASE === 'failed'?'ERROR':'FINISHED'});
      if (pathname.endsWith('/media_publish')) return Response.json({id:'99'});
      throw Error('Petición inesperada');
    };
    await import('${entry.href}');
  `], { cwd, encoding:'utf8', env: {
    SystemRoot:process.env.SystemRoot, CASE:mode, INSTAGRAM_USER_ID:'42',
    INSTAGRAM_ACCESS_TOKEN:'no-revelar', INSTAGRAM_FORCE:'true',
    INSTAGRAM_CHECK_ONLY:String(mode === 'check'),
  }});
  const log = run.stdout + run.stderr;
  assert.doesNotMatch(log, /no-revelar/);
  return { log, status:run.status, history:fs.existsSync(history) ? fs.readFileSync(history,'utf8') : null };
}

test('la prueba manual solo lee el perfil, incluso con publicación forzada', t => {
  const r = simulate(t, 'check');
  assert.equal(r.status, 0, r.log);
  assert.match(r.log, /GET graph.facebook.com .*\/42/);
  assert.doesNotMatch(r.log, /POST|\/media/);
  assert.equal(r.history, null);
});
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
