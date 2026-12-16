import test from 'node:test';
import assert from 'node:assert/strict';
import { mountLeaderboard, portraitIndex, roundPrizes, topTen } from '../js/leaderboard.mjs';

const now = Date.parse('2026-12-12T16:10:00Z');
const round = {
  nextRewardAt:'2026-12-12T16:30:00Z',
  currency:'SKR',
  enabled:true,
  tiers:[
    {fromRank:2, toRank:5, amount:'7.25'},
    {fromRank:1, toRank:1, amount:'35'}
  ]
};

test('active prizes show the configured tiers in rank order, never the example amounts', () => {
  const prizes = roundPrizes(round, now);
  assert.equal(prizes.title, 'Round prizes');
  assert.deepEqual(prizes.tiers, [round.tiers[1], round.tiers[0]]);
});

test('the Unity prize breakdown is explicitly a preview when payouts are paused', () => {
  const paused = {...round, enabled:false};
  const prizes = roundPrizes({...paused, tiers:[]}, now);
  assert.equal(prizes.status, 'Payouts paused');
  assert.match(prizes.title, /preview/i);
  assert.deepEqual(prizes.tiers.map(t => [t.fromRank, t.toRank, t.amount]),
    [[1,1,100],[2,2,50],[3,3,25],[4,10,15]]);
  assert.equal(roundPrizes(paused, now).tiers[0].amount, '35');
});

test('missing, expired or inconsistent responses cannot advertise unconfirmed prizes', () => {
  assert.deepEqual(roundPrizes(round, Date.parse(round.nextRewardAt)).tiers, []);
  for (const data of [null, {}, {...round, enabled:null}, {...round, currency:'other'},
    {...round, tiers:[]}, {...round, tiers:[...round.tiers, round.tiers[0]]},
    {...round, tiers:[{fromRank:1, toRank:10, amount:'-1'}]}]) {
    assert.deepEqual(roundPrizes(data, now).tiers, []);
  }
});

test('the board orders only the top ten public scores and strips account fields', () => {
  const rows = Array.from({length:20}, (_,i) => ({
    displayName:' User ' + (i+1) + ' ', rank:i+1, totalPoints:500-i, matches:i+1,
    walletAddress:'omitted', playerId:'omitted'
  })).reverse();
  const top = topTen({rows});
  assert.equal(top.length,10);
  assert.deepEqual(top[0], {rank:1, name:'User 1', points:500, matches:1, portrait:portraitIndex('omitted')});
  assert.equal(top[9].points,491);
});

test('an empty board has no synthetic ranks and is distinct from an invalid response', () => {
  assert.throws(() => topTen({}));
  assert.deepEqual(topTen({rows:[]}), []);
  assert.deepEqual(topTen({rows:[null, {totalPoints:0, matches:0, rank:1}]}),
    [{rank:1, name:'Player', points:0, matches:0, portrait:portraitIndex(null, null)}]);
});

test('portraits use the game’s signed 32-bit hash and player ID before display name', () => {
  assert.equal(portraitIndex('', 'ignored'), 0);
  assert.equal(portraitIndex('a', 'ignored'), 1);
  assert.equal(portraitIndex('abc', 'ignored'), 2);
  assert.equal(portraitIndex('🚀', 'ignored'), 3);
  assert.equal(portraitIndex(null, 'abc'), 2);
  assert.equal(portraitIndex('a', 'abc'), 1);
});

test('visible standings update automatically and catch up after a hidden tab returns', async t => {
  t.mock.timers.enable({apis:['setInterval', 'setTimeout', 'Date'], now});
  const originalDocument = globalThis.document;
  const originalHeight = globalThis.innerHeight;
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    if (originalHeight === undefined) delete globalThis.innerHeight;
    else globalThis.innerHeight = originalHeight;
  });
  function fakeElement(text = '') {
    return {
      textContent:text, hidden:false, children:[], dataset:{}, attributes:{},
      setAttribute(key, value) { this.attributes[key] = value; },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      addEventListener() {}
    };
  }
  const names = ['#rankings', 'table', '#board-message', '#score-target', '#board-note',
    '#prize-title', '#prize-status', '#prize-tiers', 'tbody'];
  const nodes = Object.fromEntries(names.map(name => [name, fakeElement()]));
  nodes['#score-target'].textContent = 'Can you break into the top 10?';
  const section = {
    querySelector: name => nodes[name],
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({top:0, bottom:700})
  };
  const events = {};
  globalThis.document = {
    hidden:false, createElement:() => fakeElement(),
    addEventListener: (name, callback) => { events[name] = callback; }
  };
  globalThis.innerHeight = 800;
  let currentScore = 100;
  let scoreRequests = 0;
  let failScores = false;
  t.mock.method(globalThis, 'fetch', async url => {
    const roundRequest = url.includes('leaderboard/rewards');
    if (!roundRequest) scoreRequests++;
    return {
      ok:roundRequest || !failScores,
      json:async () => roundRequest
        ? {nextRewardAt:new Date(now + 3600000).toISOString(), enabled:false, currency:'SKR', tiers:[], rows:[]}
        : {rows:[{rank:1, displayName:'Player', totalPoints:currentScore, matches:1}]}
    };
  });
  const settle = async () => { for (let i=0; i<16; i++) await Promise.resolve(); };
  mountLeaderboard(section, 'https://example.test');
  await settle();
  assert.equal(nodes.tbody.children[0].children[3].textContent, '100');

  currentScore = 200;
  t.mock.timers.tick(30000);
  await settle();
  assert.equal(nodes.tbody.children[0].children[3].textContent, '200');
  assert.equal(scoreRequests, 2);

  document.hidden = true;
  currentScore = 300;
  t.mock.timers.tick(30000);
  await settle();
  assert.equal(scoreRequests, 2);
  document.hidden = false;
  events.visibilitychange();
  await settle();
  assert.equal(nodes.tbody.children[0].children[3].textContent, '300');
  assert.equal(scoreRequests, 3);

  failScores = true;
  t.mock.timers.tick(30000);
  await settle();
  assert.match(nodes['#board-message'].textContent, /retrying automatically/i);
  failScores = false;
  currentScore = 400;
  t.mock.timers.tick(30000);
  await settle();
  assert.equal(nodes.tbody.children[0].children[3].textContent, '400');
});
