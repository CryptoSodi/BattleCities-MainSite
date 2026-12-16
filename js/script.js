'use strict';

const API = 'https://api.battlecities.com';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const nav = document.querySelector('#nav');
const menuToggle = document.querySelector('.menu-toggle');

function setMenu(open) {
  nav.classList.toggle('open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
}

menuToggle.addEventListener('click', () => {
  const open = !nav.classList.contains('open');
  setMenu(open);
  if (open) nav.querySelector('a').focus();
});
document.addEventListener('click', event => {
  if (!menuToggle.contains(event.target)) setMenu(false);
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('.topbar')) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    setMenu(false);
    menuToggle.focus();
  }
});

const sections = [...nav.querySelectorAll('a')].map(link => ({
  link, section: document.querySelector(link.hash)
}));
function updateNav() {
  const active = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2
    ? sections.at(-1)
    : sections.findLast(item => item.section.getBoundingClientRect().top <= innerHeight * .35);
  for (const item of sections) {
    if (item === active) item.link.setAttribute('aria-current', 'location');
    else item.link.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll', updateNav, {passive:true});
window.addEventListener('resize', updateNav);
updateNav();

const previews = document.querySelectorAll('.phone-preview button[aria-controls]');
for (const choice of previews) {
  choice.addEventListener('click', () => {
    for (const button of previews) {
      const selected = button === choice;
      button.setAttribute('aria-pressed', String(selected));
      document.getElementById(button.getAttribute('aria-controls')).hidden = !selected;
    }
  });
}

for (const trigger of document.querySelectorAll('[data-dialog]')) {
  trigger.addEventListener('click', () => {
    if (nav.classList.contains('open')) {
      setMenu(false);
      menuToggle.focus();
    }
    const dialog = document.getElementById(trigger.dataset.dialog);
    dialog.showModal();
  });
}
// The dApp Store link opens on Android. Other devices show installation guidance.
for (const link of document.querySelectorAll('.store-link')) {
  link.addEventListener('click', event => {
    if (/Android/i.test(navigator.userAgent)) return;
    event.preventDefault();
    document.querySelector('#seeker-guide').showModal();
  });
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) dialog.close();
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}

const hero = document.querySelector('.hero');
const motes = hero.querySelector('.motes');
for (let n = 0; n < 24; n++) {
  const mote = document.createElement('i');
  mote.style.left = Math.random() * 100 + '%';
  mote.style.top = 55 + Math.random() * 50 + '%';
  mote.style.animationDelay = -Math.random() * 10 + 's';
  mote.style.animationDuration = 5 + Math.random() * 6 + 's';
  motes.append(mote);
}
hero.addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse' || reduceMotion.matches || innerWidth < 741) return;
  const rect = hero.getBoundingClientRect();
  hero.style.setProperty('--dx', (0.5 - event.clientX / rect.width) * 18 + 'px');
  hero.style.setProperty('--dy', (0.5 - (event.clientY - rect.top) / rect.height) * 12 + 'px');
});
hero.addEventListener('pointerleave', () => {
  hero.style.removeProperty('--dx');
  hero.style.removeProperty('--dy');
});

// Same order and ratings as the Unity roster in BattleSimulation.TankStats.cs.
const roster = {
  vanguard: {ratings:[1,1,1,1], description:document.querySelector('#description').textContent},
  striker: {ratings:[2,1,1,1], description:'Twice the health of the Vanguard with the same speed. A little extra room for mistakes on a long campaign.'},
  'twin-fang': {ratings:[1,2,1,1], description:'Twin Fang reloads in half the usual time. Keep moving to make up for its light armor.'},
  siegebreaker: {ratings:[5,1,1,2], description:'Five health and double the base power. The toughest tank in the roster still moves as fast as the Vanguard.'}
};
const powerups = {
  shield: 'Shield temporarily protects your tank from damage.',
  defence: 'Base Defence turns the walls around your eagle to steel for a time.',
  freeze: 'Freeze stops enemy tanks for a short time.',
  speed: 'Speed lets you cross the map faster for a quick return to base.',
  star: 'Star upgrades your tank by one tier.',
  'zoom-out': 'Zoom Out pulls the camera back so you can see more of the battlefield.',
  wipeout: 'Wipeout deals one point of damage to each computer-controlled enemy tank. Tougher enemies can survive.',
  life: 'Extra Life gives you another chance to finish the stage.',
  'max-healer': 'Max Healer restores your tank to its maximum health.',
  'health-healer': '+2 Health restores two health points, up to your tank’s maximum.',
  'rapid-shooter': 'Rapid 10s increases your firing rate fourfold for 10 seconds.',
  'rapid-shooter-long': 'Rapid 60s increases your firing rate fourfold for 60 seconds.'
};
const poster = document.querySelector('#poster');
const tankKeys = Object.keys(roster);
const tankNames = ['Vanguard', 'Striker', 'Twin Fang', 'Siegebreaker'];
const tankSection = document.querySelector('#tanks');
const tankSpecs = document.querySelector('.specs');
let tankIndex = 0;
let tankVisible = false;
let rotationTimer;

function selectTank(index, announce = false) {
  tankIndex = (index + tankKeys.length) % tankKeys.length;
  const activeTank = tankKeys[tankIndex];
  const name = tankNames[tankIndex];
  const tank = roster[activeTank];
  tankSpecs.setAttribute('aria-live', announce ? 'polite' : 'off');
  document.querySelector('#tank-name').textContent = name;
  document.querySelector('#tank-counter').textContent =
    String(tankIndex + 1).padStart(2, '0') + ' / ' + String(tankKeys.length).padStart(2, '0');
  document.querySelector('#chassis').textContent = name;
  document.querySelector('#description').textContent = tank.description;
  const stats = document.querySelector('#stats');
  stats.replaceChildren();
  ['Health','Rounds','Speed','Power'].forEach((name,index) => {
    const row = document.createElement('div');
    const label = document.createElement('dt');
    label.textContent = name;
    const value = document.createElement('dd');
    for (let i = 0; i < 5; i++) {
      const bar = document.createElement('i');
      if (i < tank.ratings[index]) bar.className = 'filled';
      value.append(bar);
    }
    const amount = document.createElement('span');
    amount.textContent = tank.ratings[index];
    value.append(amount);
    row.append(label,value);
    stats.append(row);
  });
  poster.src = 'images/game/' + activeTank + '.png';
  poster.alt = name + ' tank';
}

function scheduleTankRotation() {
  clearTimeout(rotationTimer);
  if (reduceMotion.matches || !tankVisible || document.hidden ||
      tankSection.querySelector(':focus-visible')) return;
  rotationTimer = setTimeout(() => {
    selectTank(tankIndex + 1);
    scheduleTankRotation();
  }, 6000);
}
function moveTank(direction) {
  selectTank(tankIndex + direction, true);
  scheduleTankRotation();
}
document.querySelector('#previous-tank').addEventListener('click', () => moveTank(-1));
document.querySelector('#next-tank').addEventListener('click', () => moveTank(1));
tankSection.addEventListener('focusin', scheduleTankRotation);
tankSection.addEventListener('focusout', () => setTimeout(scheduleTankRotation, 0));
document.addEventListener('visibilitychange', scheduleTankRotation);
reduceMotion.addEventListener('change', scheduleTankRotation);
if ('IntersectionObserver' in window) {
  new IntersectionObserver(entries => {
    tankVisible = entries[0].isIntersecting;
    scheduleTankRotation();
  }, {threshold:0.1}).observe(tankSection);
} else {
  tankVisible = true;
  scheduleTankRotation();
}
selectTank(0);
const boosts = document.querySelectorAll('[data-boost]');
for (const button of boosts) {
  button.addEventListener('click', () => {
    for (const item of boosts) item.setAttribute('aria-pressed', String(item === button));
    document.getElementById('boost-detail').textContent = powerups[button.dataset.boost];
  });
}

import('./leaderboard.mjs?v=20261216-auto-standings').then(({ mountLeaderboard }) => {
  mountLeaderboard(document.querySelector('#leaderboard'), API);
}).catch(() => {
  document.querySelector('#rankings').setAttribute('aria-busy', 'false');
  document.querySelector('#board-message').textContent = 'Reload the page to see the leaderboard.';
  document.querySelector('#prize-status').textContent = 'Prizes unavailable';
});
