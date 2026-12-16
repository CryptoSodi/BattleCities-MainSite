import test from 'node:test';
import assert from 'node:assert/strict';
import { roundPrizes, topTen } from '../js/leaderboard.mjs';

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
  assert.deepEqual(top[0], {rank:1, name:'User 1', points:500, matches:1});
  assert.equal(top[9].points,491);
});

test('an empty board has no synthetic ranks and is distinct from an invalid response', () => {
  assert.throws(() => topTen({}));
  assert.deepEqual(topTen({rows:[]}), []);
  assert.deepEqual(topTen({rows:[null, {totalPoints:0, matches:0, rank:1}]}),
    [{rank:1, name:'Player', points:0, matches:0}]);
});
