// The prize strip in Unity's MainMenuScene.PrizeStrip.cs is an illustration.
// Only the public round API can confirm that these (or other) prizes are active.
const preview = [
  {fromRank:1, toRank:1, amount:100},
  {fromRank:2, toRank:2, amount:50},
  {fromRank:3, toRank:3, amount:25},
  {fromRank:4, toRank:10, amount:15}
];
const paths = {
  all: 'rankings?scope=gaming&seasonId=all',
  round: 'leaderboard/rewards',
  season: 'rankings?scope=gaming'
};
const numbers = new Intl.NumberFormat('en-US', {maximumFractionDigits:9});
const format = value => numbers.format(value);
const place = n => n + (['', 'st', 'nd', 'rd'][n] || 'th');
// The order and 32-bit hash match RankingRowCard and BattleResultsArt in Unity.
const portraits = ['officer', 'scout', 'pilot', 'beret'];

export function portraitIndex(playerId, displayName) {
  const key = typeof playerId === 'string' ? playerId :
    typeof displayName === 'string' ? displayName : 'PLAYER';
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0;
  return (hash & 0x7fffffff) % portraits.length;
}

export function roundPrizes(round, now = Date.now()) {
  const unavailable = {title:'Round prizes', status:'Status unavailable', tiers:[]};
  if (!(Date.parse(round?.nextRewardAt) > now)) return unavailable;
  const tiers = Array.isArray(round.tiers) ? [...round.tiers].sort((a,b) => a?.fromRank - b?.fromRank) : [];
  const valid = round.currency === 'SKR' && tiers.length && tiers.every((tier, i) =>
    Number.isInteger(tier?.fromRank) && Number.isInteger(tier.toRank) &&
    tier.fromRank > (tiers[i-1]?.toRank ?? 0) && tier.toRank >= tier.fromRank && tier.toRank <= 10 &&
    /^(?:0|[1-9]\d*)(?:\.\d{1,9})?$/.test(tier.amount) && Number(tier.amount) > 0 && Number.isFinite(Number(tier.amount))
  );
  if (round.enabled === false) {
    return {title:'Round prize preview', status:'Payouts paused', tiers:valid ? tiers : preview};
  }
  if (round.enabled !== true || !valid) return unavailable;
  return {title:'Round prizes', status:'Reviewed scores only', tiers};
}

export function topTen(data) {
  if (!Array.isArray(data?.rows)) throw new Error('Standings missing');
  return data.rows.map((row,i) => ({
    rank: row?.rank ?? i+1,
    name: (typeof row?.displayName === 'string' && row.displayName.trim()) || 'Player',
    points: row?.totalPoints,
    matches: row?.matches,
    portrait: portraitIndex(row?.playerId, row?.displayName)
  })).filter(row => Number.isInteger(row.rank) && row.rank > 0 && row.rank <= 10 &&
    Number.isFinite(row.points) && row.points >= 0).sort((a,b) => a.rank - b.rank).slice(0,10);
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function tierItem({fromRank, toRank, amount}) {
  const item = document.createElement('li');
  const single = fromRank === toRank;
  if (single && fromRank <= 3) {
    const medal = element('span', fromRank);
    medal.className = 'medal rank-' + fromRank;
    medal.setAttribute('aria-hidden', 'true');
    item.append(medal);
  }
  const text = document.createElement('div');
  const label = single ? place(fromRank) + ' place' : place(fromRank) + '–' + place(toRank) + ' each';
  const prize = element('strong', format(amount));
  prize.append(element('small', ' SKR'));
  text.append(element('span', label), prize);
  item.append(text);
  return item;
}

function playerRow(player) {
  const tr = document.createElement('tr');
  const rank = document.createElement('td');
  const badge = element('span', player.rank);
  badge.className = 'rank-badge';
  rank.append(badge);
  const name = document.createElement('th');
  const playerCell = document.createElement('span');
  playerCell.className = 'player-cell';
  const portrait = document.createElement('img');
  portrait.src = 'images/game/commander-' + portraits[player.portrait] + '.png';
  portrait.alt = '';
  portrait.width = 40;
  portrait.height = 40;
  portrait.className = 'player-portrait';
  const playerName = element('span', player.name);
  playerName.className = 'player-name';
  playerCell.append(portrait, playerName);
  name.append(playerCell);
  name.scope = 'row';
  name.title = player.name;
  name.dir = 'auto';
  tr.className = 'rank-' + player.rank;
  tr.append(rank, name, element('td', Number.isFinite(player.matches) ? format(player.matches) : '–'),
    element('td', format(player.points)));
  return tr;
}

export function mountLeaderboard(section, api) {
  const get = selector => section.querySelector(selector);
  const tabs = section.querySelectorAll('[data-board]');
  const panel = get('#rankings');
  const table = get('table');
  const message = get('#board-message');
  const target = get('#score-target');
  const note = get('#board-note');
  const defaultTarget = target.textContent;
  let period = 'all';
  let pending;
  let roundEnd = 0;
  let minutes = 30;
  let lastLoad = 0;

  function renderPrizes(data) {
    const {title, status, tiers} = roundPrizes(data);
    get('#prize-title').textContent = title;
    get('#prize-status').textContent = status;
    get('#prize-tiers').replaceChildren(...tiers.map(tierItem));
    roundEnd = Date.parse(data?.nextRewardAt) || 0;
    minutes = data?.rewardIntervalMinutes || 30;
  }

  function countdown() {
    const seconds = Math.ceil((roundEnd - Date.now()) / 1000);
    if (period !== 'round' || note.hidden || seconds <= 0) return;
    const remaining = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
    note.textContent = minutes + '-minute round · ' + remaining + ' left';
  }

  function showMessage(text) {
    table.hidden = true;
    message.hidden = false;
    message.textContent = text;
    target.textContent = defaultTarget;
    note.hidden = true;
  }

  function renderScores(data) {
    const rows = topTen(data);
    const label = {all:'All time', round:'This round', season:data.currentSeason?.name || 'This season'}[period];
    if (rows.length) {
      table.setAttribute('aria-label', label + ' top 10');
      get('tbody').replaceChildren(...rows.map(playerRow));
      table.hidden = false;
      message.hidden = true;
      const tenth = rows.find(player => player.rank === 10);
      if (tenth) {
        target.replaceChildren('Beat ', element('strong', format(tenth.points) + ' points'), ' to break into the top 10.');
      } else target.textContent = defaultTarget;
    } else {
      showMessage('No scores yet. Be the first to post one!');
    }
    if (period === 'season') {
      note.textContent = label + (data.seasonPass?.required ? ' · Season pass required to rank' : '');
    }
    note.hidden = period === 'all';
    countdown();
  }

  async function request(board, signal) {
    const response = await fetch(api + '/api/' + paths[board], {cache:'no-store', signal});
    if (!response.ok) throw new Error('Leaderboard request failed');
    const data = await response.json();
    if (board === 'round' && !(Date.parse(data.nextRewardAt) > Date.now())) throw new Error('Round closed');
    return data;
  }

  async function load() {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const timer = setTimeout(() => controller.abort(), 10000);
    lastLoad = Date.now();
    panel.setAttribute('aria-busy', 'true');
    // Round scores and prizes share a request. Other periods load independently.
    const prizes = request('round', controller.signal).catch(() => null).then(data => {
      if (controller === pending) renderPrizes(data);
      return data;
    });
    const scores = period === 'round' ? prizes : request(period, controller.signal);
    await Promise.allSettled([prizes, scores.then(data => {
      if (controller === pending) renderScores(data);
    }).catch(() => {
      if (controller === pending) showMessage('Scores unavailable. Retrying automatically.');
    })]);
    clearTimeout(timer);
    if (controller !== pending) return;
    panel.setAttribute('aria-busy', 'false');
    pending = null;
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      if (tab.dataset.board === period) return;
      period = tab.dataset.board;
      for (const item of tabs) item.setAttribute('aria-pressed', String(item === tab));
      showMessage('Loading standings…');
      load();
    });
  }
  function update() {
    if (document.hidden) return;
    const expired = roundEnd && Date.now() >= roundEnd;
    if (expired) {
      renderPrizes(null);
      if (period === 'round') showMessage('Loading the new round…');
    }
    countdown();
    if (pending || (!expired && Date.now() - lastLoad < 30000)) return;
    const box = section.getBoundingClientRect();
    const visible = box.bottom > 0 && box.top < innerHeight;
    if (expired || visible) load();
  }
  document.addEventListener('visibilitychange', update);
  setInterval(update, 1000);
  load();
}
