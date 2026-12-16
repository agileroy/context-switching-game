import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

// Charge core.js comme le fait la page (script classique qui remplit globalThis.CS)
const ctx = {}; vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../core.js', import.meta.url), 'utf8'), ctx);
const CS = ctx.CS;
// Les tableaux viennent d'un autre contexte : on les compare sous forme JSON
const plain = (x) => JSON.parse(JSON.stringify(x));

test('trois projets de dix cases : lettres, nombres, chiffres romains', () => {
  assert.equal(CS.P.length, 3);
  for (const p of CS.P) assert.equal(p.v.length, 10);
  assert.deepEqual(plain([CS.P[0].v[9], CS.P[1].v[9], CS.P[2].v[8]]), ['J', '10', 'IX']);
});

test('manche 1 en multitâche : une case de chaque projet à tour de rôle', () => {
  const s = CS.seq(0);
  assert.equal(s.length, 30);
  assert.deepEqual(plain(s.slice(0, 4).map(String)), ['0,0', '1,0', '2,0', '0,1']);
});

test('manches 2 et 3 en focus : un projet entier, puis le suivant', () => {
  for (const r of [1, 2]) {
    const s = CS.seq(r);
    assert.equal(s.length, 30);
    assert.deepEqual(plain(s.slice(9, 11).map(String)), ['0,9', '1,0']);
  }
  assert.equal(CS.R[2].ping, true);
  assert.equal(CS.R[1].ping, false);
});

test('saisie : bonne valeur, début de valeur, erreur', () => {
  assert.equal(CS.judge('viii', 'VIII', false), 'ok');
  assert.equal(CS.judge(' 1', '10', false), 'wait');
  assert.equal(CS.judge('1', '10', true), 'error');
  assert.equal(CS.judge('Z', 'A', false), 'error');
  assert.equal(CS.judge('  ', 'A', true), 'wait');
});

test('formats à la française', () => {
  assert.equal(CS.fmt(6400), '6,4 s');
  assert.equal(CS.num(2), '2');
  assert.equal(CS.num(1.5), '1,5');
  assert.equal(CS.fcode('ABCDEF'), 'ABCD-EF');
  assert.equal(CS.ncode('ab-cd ef'), 'ABCDEF');
  assert.equal(CS.esc('<b>"'), '&lt;b&gt;&quot;');
});

test('médiane et moyenne', () => {
  assert.equal(CS.med([]), 0);
  assert.equal(CS.med([3, 1, 2]), 2);
  assert.equal(CS.med([4, 1, 2, 3]), 2.5);
  assert.equal(CS.avg([2, 4, 6]), 4);
  assert.equal(CS.withLead([{ done: [1, 2, 3] }])[0].lead, 2);
});

const round = (total, done, err = 0) => ({ total, done, err });
const player = (name, r, round = 3) => ({ name, round, res: r });

test("seuls les joueurs qui ont fini les trois manches comptent", () => {
  const players = {
    a: player('Léa', [round(10, [8, 9, 10]), round(6, [2, 4, 6]), round(9, [3, 6, 9])]),
    b: player('Hugo', [round(10, [8, 9, 10]), round(6, [2, 4, 6])], 2),
    c: player('Inès', [round(10, [8, 9, 10]), null, round(9, [3, 6, 9])]),
  };
  const list = CS.finishedPlayers(players);
  assert.deepEqual(plain(list.map((p) => p.name)), ['Léa']);
  assert.deepEqual(plain(CS.finishedPlayers(undefined)), []);
});

test("statistiques d'équipe : médianes, client A plus tôt en focus, ralentis par les interruptions", () => {
  const list = CS.finishedPlayers({
    a: player('Léa', [round(10000, [8000, 9000, 10000], 2), round(6000, [2000, 4000, 6000]), round(9000, [3000, 6000, 9000])]),
    b: player('Hugo', [round(12000, [10000, 11000, 12000], 1), round(7000, [3000, 5000, 7000]), round(6500, [2500, 4500, 6500])]),
    c: player('Inès', [round(8000, [6000, 7000, 8000]), round(9000, [7000, 8000, 9000], 1), round(11000, [4000, 8000, 11000])]),
  });
  const { st, a, s, d } = CS.teamStats(list);
  assert.equal(a, 2);
  assert.equal(s, 2);
  assert.equal(d, 2000);
  assert.equal(st[0].total, 10000);
  assert.equal(st[0].err, 1);
  assert.equal(st[1].done[0], 3000);
});

test('la page charge le cœur avant son script, et la publication le copie', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(page.indexOf('<script src="core.js"></script>') < page.indexOf('=CS;'));
  const wf = readFileSync(new URL('../.github/workflows/' + 'deploy.yml', import.meta.url), 'utf8');
  assert.match(wf, /core\.js/);
  assert.match(wf, /vendor/);
  assert.ok(existsSync(new URL('../vendor/qrcode.js', import.meta.url)));
  assert.ok(!page.includes('cdn.jsdelivr.net'));
  for (const f of ['mp4', 'jpg', 'vtt']) assert.ok(existsSync(new URL(`../video/tuto.${f}`, import.meta.url)));
});

test("synthèse de l'équipe à copier : médianes par manche et constats", () => {
  const list = CS.finishedPlayers({
    a: player('Léa', [round(10000, [8000, 9000, 10000], 2), round(6000, [2000, 4000, 6000]), round(9000, [3000, 6000, 9000])]),
    b: player('Hugo', [round(12000, [10000, 11000, 12000], 1), round(7000, [3000, 5000, 7000]), round(6500, [2500, 4500, 6500])]),
  });
  const text = CS.teamSummary(list, 3);
  const lines = text.split('\n');
  assert.equal(lines[0], "Une chose à la fois · résultats de l'équipe (2 participants sur 3, médianes)");
  assert.equal(lines.length, 5);
  assert.match(lines[1], /^Manche 1 .*: 11,0 s au total, client A livré à 9,0 s/);
  assert.match(lines[4], /^2 sur 2 ont livré le client A plus tôt en focus ; 1 sur 2 a été ralenti/);
  assert.equal(CS.teamSummary([]), '');
});

test('expiration : salles de plus de 30 jours à effacer, salles disparues à oublier', () => {
  const J = (x) => JSON.parse(JSON.stringify(x));
  const now = 1_800_000_000_000, old = now - CS.TTL - 1, recent = now - CS.TTL + 60_000;
  assert.deepEqual(J(CS.expiredRooms({ AAAA11: old, BBBB22: recent, CCCC33: null }, now)), { drop: ['AAAA11'], forget: ['AAAA11', 'CCCC33'] });
  assert.deepEqual(J(CS.expiredRooms({ AAAA11: recent }, now)), { drop: [], forget: [] });
  assert.deepEqual(J(CS.expiredRooms(null, now)), { drop: [], forget: [] });
  assert.equal(CS.TTL, 30 * 24 * 3600 * 1000);
});
