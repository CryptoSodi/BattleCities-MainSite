'use strict';

// All credit and eligibility decisions come from the Battle Cities API.
async function request(path, method = 'GET', data) {
  const options = {method, credentials:'include', cache:'no-store', signal:AbortSignal.timeout(12000)};
  if (data) {
    options.headers = {'Content-Type':'application/json'};
    options.body = JSON.stringify(data);
  }
  const response = await fetch(API + '/api/' + path, options);
  if (response.status === 401 && method === 'GET') return {authenticated:false};
  if (!response.ok) throw new Error('Request failed', {cause:response.status});
  return response.json();
}

const walletDialog = document.querySelector('#wallet-panel');
const walletButton = document.querySelector('#mission-wallet-connect');
const walletStatus = document.querySelector('#mission-wallet-status');
const walletIntro = document.querySelector('#wallet-intro');
const introText = walletIntro.textContent;
const phantomLink = document.querySelector('#get-phantom');
const missionMessage = document.querySelector('#mission-message');
const refreshTasks = document.querySelector('#refresh-tasks');
const taskCards = document.querySelectorAll('[data-task]');
let signedIn = false;
let walletAddress = '';
let sessionVersion = 0;
let chat;
let chatProvider;

function setAccount(address) {
  signedIn = Boolean(address);
  walletAddress = address || '';
  const short = signedIn ? address.slice(0,4) + '…' + address.slice(-4) : '';
  document.querySelector('#account-button span').textContent = short || 'Connect wallet';
  document.querySelector('#sign-in-title').textContent = signedIn ? 'Wallet connected' : 'Connect wallet';
  walletIntro.textContent = signedIn ? 'Signed in as ' + short + '. Signing out ends your Battle Cities session in this browser.' : introText;
  walletButton.textContent = signedIn ? 'Sign out' : 'Connect Phantom';
  phantomLink.hidden = true;
  if (signedIn) sendPresence();
}

function phantom() {
  return window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null);
}

async function login(provider) {
  const connection = await provider.connect();
  const address = (connection?.publicKey || provider.publicKey)?.toString();
  if (!address) throw new Error();
  const challenge = await request('session', 'PUT', {walletAddress:address});
  if (typeof challenge.message !== 'string' || typeof challenge.nonce !== 'string') throw new Error();
  const signed = await provider.signMessage(new TextEncoder().encode(challenge.message), 'utf8');
  const bytes = signed instanceof Uint8Array ? signed : signed?.signature;
  if (!(bytes instanceof Uint8Array) || bytes.length !== 64) throw new Error();
  const session = await request('session', 'POST', {
    provider:'wallet', walletAddress:address, nonce:challenge.nonce,
    message:challenge.message, signature:btoa(String.fromCharCode(...bytes)),
  });
  if (!session.authenticated || (session.walletAddress && session.walletAddress !== address)) throw new Error();
  setAccount(address);
  await updateMissions();
  return address;
}

walletButton.addEventListener('click', async () => {
  const provider = phantom();
  if (!signedIn && !provider) {
    walletStatus.textContent = 'Open this page in the Phantom browser or install the extension to sign in.';
    phantomLink.hidden = false;
    return;
  }
  walletButton.disabled = true;
  sessionVersion++;
  try {
    if (signedIn) {
      walletStatus.textContent = 'Signing out…';
      const session = await request('session','DELETE');
      if (session.authenticated !== false) throw new Error();
      setAccount(null);
      chat?.signOut();
      chatProvider = null;
      await provider?.disconnect?.().catch(() => {});
      walletStatus.textContent = 'Signed out.';
      await updateMissions();
    } else {
      walletStatus.textContent = 'Approve the wallet connection and sign the message in Phantom.';
      await login(provider);
      walletStatus.textContent = 'Open missions to check your progress.';
    }
  } catch (error) {
    walletStatus.textContent = error.code === 4001 ? 'Connection cancelled.' :
      signedIn ? 'Could not sign out. Please retry.' : 'Could not sign in. Check your connection and try again.';
  } finally {
    walletButton.disabled = false;
  }
});

function taskState(key, label, action, url, fuel) {
  const card = document.querySelector('[data-task="' + key + '"]');
  const link = card.querySelector('a');
  link.textContent = label;
  link.dataset.action = action;
  link.classList.toggle('complete', action === 'complete');
  const disabled = action === 'locked' || action === 'complete';
  link.setAttribute('aria-disabled', String(disabled));
  link.tabIndex = disabled ? -1 : 0;
  link.href = url || '#missions';
  link.target = url ? '_blank' : '_self';
  link.rel = 'noopener';
  const fixed = key === 'follow' || key === 'discord';
  card.querySelector('.fuel').textContent = fixed ? '+5 Fuel' : fuel ? '+' + fuel + ' Fuel' : 'Campaign fuel';
}

const pending = new Map();
function renderX(status) {
  if (!status.authenticated) {
    for (const name of ['follow','repost','comment']) taskState(name,'Sign in','sign-in');
    return;
  }
  if (!status.connected) {
    taskState('follow','Connect X','oauth', API + '/api/integrations/x/oauth/start');
  } else if (status.follows) {
    taskState('follow','Following','complete');
  } else if (pending.has('follow')) {
    taskState('follow','Verify follow','verify');
  } else {
    taskState('follow','Follow on X','open','https://x.com/BattleCitiesHQ');
  }
  for (const key of ['repost','comment']) {
    const task = status[key + 'Task'];
    if (!status.follows) {
      taskState(key,'Follow first','locked');
    } else if (!task?.id || !/^\d{1,20}$/.test(task.postId) || !(task.rewardFuel > 0)) {
      taskState(key,'No active task','locked');
    } else if (task.claimed) {
      taskState(key,'Completed','complete',null,task.rewardFuel);
    } else if (pending.get(key) === task.id) {
      taskState(key,'Verify','verify',null,task.rewardFuel);
    } else {
      const intent = key === 'repost' ? 'retweet?tweet_id=' : 'tweet?in_reply_to=';
      taskState(key,'Open X','open','https://x.com/intent/' + intent + task.postId,task.rewardFuel);
    }
  }
}

function renderDiscord(status) {
  if (!status.authenticated) taskState('discord','Sign in','sign-in');
  else if (!status.verified) taskState('discord','Verify Discord','oauth',API + '/api/integrations/discord/oauth/start');
  else if (status.rewardClaimed) taskState('discord','Completed','complete');
  else taskState('discord','Claim fuel','verify');
}

let xState;
let refreshVersion = 0;
let checking = false;
async function updateMissions(message = '') {
  const version = ++refreshVersion;
  refreshTasks.disabled = true;
  missionMessage.textContent = 'Checking your missions…';
  const [x,discord] = await Promise.allSettled([
    request('integrations/x/status'), request('integrations/discord/verification')
  ]);
  if (version !== refreshVersion) return;
  xState = x.value;
  if (xState) renderX(xState);
  else for (const key of ['follow','repost','comment']) taskState(key,'Retry','retry');
  if (discord.value) renderDiscord(discord.value);
  else taskState('discord','Retry','retry');
  missionMessage.textContent = !xState || !discord.value ? 'Some missions are unavailable. Try refreshing.' : message;
  refreshTasks.disabled = false;
}

async function verify(key) {
  checking = true;
  missionMessage.textContent = 'Checking with Battle Cities…';
  refreshTasks.disabled = true;
  let message;
  try {
    const discord = key === 'discord';
    const outcome = await request('integrations/' + (discord ? 'discord/claim-reward' : 'x/verify-' + key),'POST');
    const confirmed = outcome[{follow:'follows',repost:'reposted',comment:'commented',discord:'ok'}[key]];
    const granted = discord ? outcome.granted : outcome.rewardGranted;
    message = confirmed && granted ? 'Mission verified. Fuel added to your account.' :
      confirmed ? 'Already verified. No new fuel was added.' : 'Could not verify that action. Complete it and try again.';
    pending.delete(key);
  } catch (error) {
    message = error.cause === 429 ? 'Too many checks. Wait a moment before retrying.' :
      error.cause === 401 ? 'Sign in again to verify this mission.' : 'Verification unavailable. Please retry.';
  }
  await updateMissions(message);
  checking = false;
}

for (const card of taskCards) {
  const link = card.querySelector('a');
  link.addEventListener('click', event => {
    const key = card.dataset.task;
    const action = link.dataset.action;
    if (action === 'sign-in') {
      event.preventDefault();
      walletDialog.showModal();
      return;
    }
    if (checking || refreshTasks.disabled) {
      event.preventDefault();
      return;
    }
    if (action === 'oauth') {
      missionMessage.textContent = 'Finish connecting, then return here to check your missions.';
      return;
    }
    if (action === 'open') {
      pending.set(key, key === 'follow' ? true : xState[key + 'Task'].id);
      missionMessage.textContent = 'Complete the action on X, then return to verify it.';
      // Keep the original intent link intact until the new tab has opened.
      setTimeout(() => renderX(xState), 0);
      return;
    }
    event.preventDefault();
    if (action === 'verify') verify(key);
    if (action === 'retry') updateMissions();
  });
}
refreshTasks.addEventListener('click', () => updateMissions());
async function restoreSession() {
  const version = ++sessionVersion;
  try {
    const session = await request('session');
    if (version !== sessionVersion) return;
    setAccount(session.authenticated && session.provider === 'wallet' ? session.walletAddress : null);
  } catch {
    // The rest of the page, including guest play, works without a game session.
  }
  if (version === sessionVersion) await updateMissions();
}
restoreSession();
window.addEventListener('focus', () => {
  if (!checking && !walletButton.disabled && !document.querySelector('dialog[open]')) restoreSession();
});

const hud = document.querySelector('.presence-hud');
async function sendPresence() {
  if (signedIn && !document.hidden) {
    await request('presence','POST',{inGame:false,gameMode:null}).catch(() => {});
  }
}
async function showPresence() {
  if (document.hidden) return;
  try {
    const status = await request('presence');
    hud.hidden = !status.liveUsersEnabled || !Number.isFinite(status.online) || !Number.isFinite(status.inGame);
    if (!hud.hidden) {
      document.querySelector('#online-count').textContent = status.online;
      document.querySelector('#in-game-count').textContent = status.inGame;
    }
  } catch { hud.hidden = true; }
}
showPresence();
setInterval(showPresence,30000);
setInterval(sendPresence,30000);
window.addEventListener('pagehide', () => {
  if (signedIn) fetch(API + '/api/presence', {method:'DELETE',credentials:'include',keepalive:true}).catch(() => {});
});

// Mount the community iframe only when requested.
const chatDialog = document.querySelector('#battle-chat');
const chatFrame = document.querySelector('#chat-frame');
const chatStatus = document.querySelector('#chat-status');
const chatRetry = document.querySelector('#chat-retry');
async function joinChat() {
  chatStatus.textContent = 'Connecting Phantom…';
  chatRetry.hidden = true;
  try {
    const provider = phantom();
    if (!provider) {
      chatStatus.textContent = 'Open this page in Phantom or install its extension to join chat.';
      return;
    }
    const address = await login(provider);
    const {token} = await request('cherry-embed-token','POST',{walletAddress:address});
    if (!token) throw new Error();
    chatProvider = provider;
    chat.setToken(token);
    chat.setWalletAddress(address);
    chatStatus.textContent = '';
  } catch {
    chatStatus.textContent = 'Unable to connect. Check your Phantom wallet and try again.';
    chatRetry.onclick = joinChat;
    chatRetry.hidden = false;
  }
}

async function openChat() {
  if (!chatDialog.open) chatDialog.showModal();
  if (chat) return;
  chatStatus.textContent = 'Loading battle chat…';
  chatRetry.hidden = true;
  try {
    chat = new window.CherryEmbedSDK.CherryEmbed({
      appId:'148185d2-9181-4e2f-9e4d-47e5b5c12f2a',
      roomId:'ffd51288-710c-4558-83dc-d5fe9b04451d',
      embedUrl:'https://embed.cherry.fun',
      mode:'single', position:'inline', container:chatFrame,
      theme:{mode:'dark',primaryColor:'#ffc532',backgroundColor:'#051932'},
      signChallengeHandler:async message => {
        if (!chatProvider || chatProvider.publicKey?.toString() !== walletAddress) throw new Error('Reconnect Phantom to chat.');
        const signed = await chatProvider.signMessage(message,'utf8');
        return signed.signature || signed;
      }
    });
    chat.on('walletConnectRequested',joinChat);
    await chat.mount();
    chatFrame.hidden = false;
    chatStatus.textContent = '';
  } catch {
    chat?.destroy();
    chat = null;
    chatStatus.textContent = 'Chat is currently unavailable. Retry or join us on Discord.';
    chatRetry.onclick = openChat;
    chatRetry.hidden = false;
  }
}
document.querySelector('#cherryChatLauncher').addEventListener('click',openChat);
