// Mode équipe de bout en bout, sans réseau : la page charge un faux SDK Firebase (tests/e2e/fake-firebase.js)
// à la place de celui de gstatic, partagé entre les onglets par localStorage.
// Un animateur crée la salle, deux participants la rejoignent et jouent les trois manches, l'animateur révèle.
// Lancer : npm run test:e2e (Playwright et Chromium : npx playwright install chromium).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FAKE = fileURLToPath(new URL('./fake-firebase.js', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

// Joueur automatique : tape la valeur de la case active, se trompe deux fois en manche 1, répond aux messages
// (manche 3 plus lente, pour que le premier message, envoyé entre 3,5 et 7,5 s, arrive toujours).
const BOT = `(() => { const V = ['ABCDEFGHIJ'.split(''), '1 2 3 4 5 6 7 8 9 10'.split(' '), 'I II III IV V VI VII VIII IX X'.split(' ')];
  const inp = document.querySelector('#in'), pin = document.querySelector('#pin'), ping = document.querySelector('#ping'); let n = 0, pt = 0;
  const round = () => (document.querySelector('#pr').textContent.match(/Manche (\\d)/) || [0, 1])[1] - 1;
  const step = () => { const r = round();
    if (!ping.hidden) { if (!pt) pt = performance.now(); if (performance.now() - pt > 300) { pt = 0; const q = document.querySelector('#pq').textContent;
      const m = q.match(/(\\d+) \\+ (\\d+)/); pin.value = m ? String(+m[1] + +m[2]) : (q.match(/« (\\w+) »/) || [0, ''])[1]; pin.dispatchEvent(new Event('input')); } }
    else if (!inp.disabled && !document.querySelector('#v-play').hidden) { const c = document.querySelector('.cell.act');
      if (c) { const [p, i] = c.id.slice(1).split('-').map(Number); let v = V[p][i]; n++; if (r === 0 && (n === 5 || n === 12)) v = 'Z';
        inp.value = v; inp.dispatchEvent(new Event('input')); } }
    setTimeout(step, r === 2 ? 300 : 40); };
  step(); })()`;

let server, browser, ctx, url;
before(async () => {
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    try { const body = await readFile(join(ROOT, path.endsWith('/') ? path + 'index.html' : path)); res.writeHead(200, { 'content-type': TYPES[extname(path) || '.html'] ?? 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(404); res.end(); }
  }).listen(0);
  url = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch();
  ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/firebasejs/**', (r) => r.fulfill({ path: FAKE, contentType: 'text/javascript' }));
});
after(async () => { await browser?.close(); server?.close(); });

const newPage = async (errors) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); return p; };
const textOf = (p, sel) => p.locator(sel).innerText();

async function playAll(p) {
  await p.evaluate(BOT);
  for (let k = 0; k < 3; k++) {
    await p.locator('#start').click();
    await p.waitForFunction((k) => k < 2 ? !document.querySelector('#v-brief').hidden && /Manche/.test(document.querySelector('#bt').textContent) && document.querySelector('#bt').textContent.includes(String(k + 2)) : !document.querySelector('#v-wait').hidden || !document.querySelector('#v-res').hidden, k, { timeout: 30_000 });
  }
}

test('salle inconnue : message clair', async () => {
  const errors = [];
  const p = await newPage(errors);
  await p.goto(url + '#/r/ZZZZ99');
  await p.waitForFunction(() => /introuvable/.test(document.querySelector('#jm').textContent));
  assert.deepEqual(errors, []);
  await p.close();
});

test("créer la salle, jouer à deux, révéler : chacun voit les résultats de l'équipe", async () => {
  const errors = [];
  const host = await newPage(errors);
  await host.goto(url);
  await host.locator('#mk').click();
  await host.waitForFunction(() => /^#\/r\//.test(location.hash) && !document.querySelector('#v-host').hidden);
  const code = (await textOf(host, '#hc')).replace(/\W/g, '');
  assert.match(code, /^[A-Z]{4}\d{2}$/);
  assert.equal(await host.locator('#reveal').isDisabled(), true);
  await host.waitForSelector('#qr svg');

  const players = [];
  for (const name of ['Léa', 'Hugo']) {
    const p = await newPage(errors);
    await p.goto(url + '#/r/' + code);
    await p.locator('#jn').fill(name);
    await p.locator('#jf button[type=submit], #jf button').first().click();
    await p.waitForFunction(() => !document.querySelector('#v-brief').hidden);
    players.push(p);
  }
  await host.waitForFunction(() => /2 participants/.test(document.querySelector('#hn').textContent));

  // Les deux jouent en même temps, avec 0,7 s de décalage : le faux SDK partage son état par localStorage,
  // qui ne garantit pas l'ordre de deux écritures simultanées venues de deux onglets (Firebase, lui, le fait).
  await Promise.all(players.map((p, i) => new Promise((ok) => setTimeout(ok, i * 700)).then(() => playAll(p))));
  for (const p of players) {
    // chacun attend les autres, puis lit « Tout le monde a terminé »
    await p.waitForFunction(() => !document.querySelector('#v-wait').hidden && /Tout le monde a terminé/.test(document.querySelector('#wt').textContent));
  }
  await host.waitForFunction(() => /2 sur 2/.test(document.querySelector('#hd').textContent));
  assert.equal(await host.locator('#reveal').isDisabled(), false);

  // Résultats enregistrés pour chacun : trois manches, deux erreurs en manche 1, au moins un message en manche 3
  const db = await host.evaluate(() => JSON.parse(localStorage.getItem('fakefb-db')));
  const room = db.csRooms[code];
  const saved = Object.values(room.players);
  assert.deepEqual(saved.map((p) => p.name).sort(), ['Hugo', 'Léa']);
  for (const p of saved) {
    assert.equal(p.round, 3);
    assert.equal(p.res[0].err, 2);
    assert.ok(p.res[2].pings >= 1);
    for (const r of Object.values(p.res)) assert.ok(r.total > 0 && Object.keys(r.done).length === 3, JSON.stringify(r));
  }

  await host.locator('#reveal').click();
  await host.waitForFunction(() => !document.querySelector('#v-res').hidden);
  assert.equal(await host.locator('#tcopy').isVisible(), true);
  assert.equal(await players[0].locator('#tcopy').isVisible(), false);
  for (const p of players) await p.waitForFunction(() => !document.querySelector('#v-res').hidden);
  assert.equal(db.csRooms[code].revealed ?? true, true);
  assert.deepEqual(errors, []);
  for (const p of [host, ...players]) await p.close();
});

test("l'animateur peut retirer un participant", async () => {
  const errors = [];
  const host = await newPage(errors);
  await host.goto(url);
  await host.locator('#mk').click();
  await host.waitForFunction(() => !document.querySelector('#v-host').hidden);
  const code = (await textOf(host, '#hc')).replace(/\W/g, '');
  const p = await newPage(errors);
  await p.goto(url + '#/r/' + code);
  await p.locator('#jn').fill('Inès');
  await p.locator('#jf button').first().click();
  await host.waitForFunction(() => /1 participant/.test(document.querySelector('#hn').textContent));
  await host.locator('#hp .x').click();
  await host.locator('#hp .x').click();
  await host.waitForFunction(() => /En attente/.test(document.querySelector('#hn').textContent));
  assert.deepEqual(errors, []);
  await host.close(); await p.close();
});

test("ménage : les salles de cet appareil de plus de 30 jours sont effacées, les autres restent", async () => {
  const errors = [];
  const p = await newPage(errors);
  await p.goto(url);
  // Une salle ancienne et une récente créées par cet appareil, plus une salle d'un autre animateur.
  const old = Date.now() - 31 * 24 * 3600 * 1000;
  await p.evaluate(({ old }) => {
    const db = JSON.parse(localStorage.getItem('fakefb-db') || '{}');
    db.csRooms = { ...(db.csRooms || {}), OLDA11: { facilitator: 'x', createdAt: old }, NEWB22: { facilitator: 'x', createdAt: Date.now() }, AUTR33: { facilitator: 'y', createdAt: old } };
    localStorage.setItem('fakefb-db', JSON.stringify(db));
    localStorage.setItem('cs-my-rooms', JSON.stringify(['OLDA11', 'NEWB22', 'GONE44']));
  }, { old });
  await p.reload();
  await p.waitForFunction(() => !JSON.parse(localStorage.getItem('fakefb-db')).csRooms?.OLDA11, null, { timeout: 10_000 });
  const state = await p.evaluate(() => ({ rooms: Object.keys(JSON.parse(localStorage.getItem('fakefb-db')).csRooms || {}), mine: JSON.parse(localStorage.getItem('cs-my-rooms')) }));
  assert.ok(state.rooms.includes('NEWB22'), 'salle récente gardée');
  assert.ok(state.rooms.includes('AUTR33'), 'salle inconnue de cet appareil non touchée');
  assert.deepEqual(state.mine, ['NEWB22'], 'salle effacée et salle disparue oubliées');
  assert.deepEqual(errors, []);
  await p.close();
});
