import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import dianaPortrait from '../assets/characters/portraits/diana.jpg';
import sapolinoPortrait from '../assets/characters/portraits/sapolino.jpg';
import soulrakPortrait from '../assets/characters/portraits/soulrak.jpg';
import mestrePortrait from '../assets/characters/portraits/mestre.jpg';
import { AudioController } from './map2d/audio-controller.js';
import { MapCanvasEngine } from './map2d/map-renderer.js';
import { GMControlPanel } from './map2d/gm-control-panel.js';
import './mesa.css';

const roster = {
  diana: { name: 'Diana', role: 'Aventureira', initial: 'D', color: 'blue', portrait: dianaPortrait,
    quote: 'A luz guia seu caminho.', bio: 'A história de Diana na Costa da Espada começa em Greenest.' },
  sapolino: { name: 'Sapolino', role: 'Aventureiro', initial: 'S', color: 'green', portrait: sapolinoPortrait,
    quote: 'Uma gota já basta.', bio: 'Sapolino chegou a Greenest pronto para enfrentar o que vier das sombras.' },
  soulrak: { name: 'Soulrak', role: 'Aventureiro', initial: 'S', color: 'purple', portrait: soulrakPortrait,
    quote: 'O véu se abre diante de quem ousa olhar.', bio: 'Soulrak traz sua própria magia para a batalha em Greenest.' },
  mestre: { name: 'Mestre', role: 'Mestre da Mesa', initial: 'M', color: 'gold', portrait: mestrePortrait,
    quote: 'O destino rola os dados.', bio: 'A voz que guia a aventura e revela os perigos da Costa da Espada.' },
};
const firePositions = {
  'fire-northwest': { x: 12, y: 13 }, 'fire-west': { x: 27, y: 26 }, 'fire-center-west': { x: 39, y: 32 },
  'fire-center': { x: 53, y: 29 }, 'fire-northeast': { x: 86, y: 16 }, 'fire-east': { x: 91, y: 34 },
  'fire-southwest': { x: 17, y: 50 }, 'fire-south-center': { x: 47, y: 56 }, 'fire-south-east': { x: 80, y: 54 }, 'fire-river-east': { x: 94, y: 72 },
};

const characterId = new URLSearchParams(location.search).get('personagem');
const selected = roster[characterId];
if (!selected) {
  location.replace('/');
  throw new Error('Returning to character selection.');
}
document.title = `${selected.name} · Crônicas da Costa`;
document.body.dataset.character = characterId;
document.querySelector('#sessionName').textContent = selected.name;
document.querySelector('#sessionRole').textContent = selected.role;
document.querySelector('#sessionAvatar').src = selected.portrait;
document.querySelector('#sessionAvatar').alt = `Retrato de ${selected.name}`;
document.querySelector('#greetingTitle').textContent = characterId === 'mestre'
  ? 'Boa noite, mestre.'
  : `Bem-vindo à mesa, ${selected.name}.`;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const viewport = $('#mapViewport');
const overlay = $('#heroOverlay');
const toastNode = $('#toast');
const isMaster = characterId === 'mestre';
const musicToggle = isMaster ? $('#musicToggle') : null;
const musicPanel = isMaster ? $('#youtubeMusicPanel') : null;
const youtubeForm = isMaster ? $('#youtubeMusicForm') : null;
const youtubeInput = isMaster ? $('#youtubeUrl') : null;
const youtubeMessage = isMaster ? $('#youtubeMessage') : null;
const youtubeStatus = isMaster ? $('#youtubeStatus') : null;
const youtubeSlot = isMaster ? $('#youtubePlayerSlot') : null;
const sharedMusicPanel = !isMaster ? $('#sharedMusicPanel') : null;
const sharedMusicStatus = !isMaster ? $('#sharedMusicStatus') : null;
const sharedPlayerSlot = !isMaster ? $('#sharedPlayerSlot') : null;
const enableSharedAudio = !isMaster ? $('#enableSharedAudio') : null;
if (!isMaster) {
  $('#musicToggle')?.remove();
  $('#youtubeMusicPanel')?.remove();
}
let youtubePlayer = null;
let sharedYoutubePlayer = null;
let youtubeApiPromise = null;
let youtubeVideoId = null;
let sharedTrack = null;
let trackAudioEnabled = false;
let socket;
let pendingMasterLoadId = null;
let lastMasterPosition = 0;
let campaignMapState = {
  firesOut: [], rubble: [], tokens: {}, monsters: [], effects: [], visibility: [], lights: [], templates: [],
  ambience: true, fog: false, hideMonsters: true, rain: false, weather: 'none', weatherIntensity: .55, wind: .12, timeOfDay: 'day', grid: true,
};
let activeMapTool = 'none';
let localSoundEnabled = false;
const audioController = new AudioController();
let mapEngine = null;
let gmPanel = null;

function setMusicPanelOpen(open) {
  if (!musicPanel || !musicToggle) return;
  musicPanel.hidden = !open;
  musicToggle.setAttribute('aria-expanded', String(open));
  if (open) youtubeInput.focus({ preventScroll: true });
}

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeApiPromise) return youtubeApiPromise;
  youtubeApiPromise = new Promise((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      resolve(window.YT);
    };
    let script = $('script[data-youtube-iframe-api]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.dataset.youtubeIframeApi = 'true';
      script.onerror = () => reject(new Error('A API do YouTube não carregou.'));
      document.head.append(script);
    }
  });
  return youtubeApiPromise;
}

function readYouTubeId(value) {
  try {
    const rawValue = value.trim();
    const url = new URL(/^https?:\/\//i.test(rawValue) ? rawValue : `https://${rawValue}`);
    const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] || null;
    if (!['youtube.com', 'youtube-nocookie.com', 'music.youtube.com'].includes(host)) return null;
    if (url.searchParams.has('v')) return url.searchParams.get('v');
    const parts = url.pathname.split('/').filter(Boolean);
    if (['embed', 'shorts', 'live'].includes(parts[0])) return parts[1] || null;
  } catch { /* invalid URL */ }
  return null;
}

function handleYouTubeState(event) {
  const eventVideoId = readYouTubeId(event.target?.getVideoUrl?.() || '');
  if (eventVideoId && youtubeVideoId && eventVideoId !== youtubeVideoId) return;
  const states = window.YT?.PlayerState;
  const isPlaying = event.data === states?.PLAYING;
  const isFinished = event.data === states?.ENDED;
  if (isPlaying) {
    youtubeStatus.textContent = 'TOCANDO NO YOUTUBE';
    lastMasterPosition = youtubePlayer.getCurrentTime();
    sendTrackCommand('play', { currentTime: lastMasterPosition });
  } else if (event.data === states?.PAUSED || isFinished || event.data === states?.CUED) {
    youtubeStatus.textContent = isFinished ? 'FAIXA FINALIZADA' : 'FAIXA CARREGADA';
    if (event.data === states?.PAUSED) {
      lastMasterPosition = youtubePlayer.getCurrentTime();
      sendTrackCommand('pause', { currentTime: lastMasterPosition });
    }
    if (isFinished) sendTrackCommand('stop', { currentTime: 0 });
  }
}

function mountYouTubePlayer(videoId, broadcastLoad = true) {
  youtubeVideoId = videoId;
  youtubeSlot.hidden = false;
  youtubeStatus.textContent = 'CARREGANDO';
  pendingMasterLoadId = broadcastLoad ? videoId : null;
  if (broadcastLoad) sendTrackCommand('load', { videoId, currentTime: 0 });
  loadYouTubeApi().then((YT) => {
    if (youtubePlayer) {
      youtubePlayer.cueVideoById(videoId);
      return;
    }
    youtubePlayer = new YT.Player('youtubePlayer', {
      width: Math.max(200, youtubeSlot.clientWidth),
      height: 220,
      videoId,
      playerVars: { controls: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin },
      events: {
        onReady: () => {
          youtubeStatus.textContent = 'FAIXA CARREGADA';
          if (pendingMasterLoadId === videoId) {
            sendTrackCommand('load', { videoId, currentTime: 0 });
            pendingMasterLoadId = null;
          }
        },
        onStateChange: handleYouTubeState,
        onError: (event) => {
      youtubeStatus.textContent = 'NÃO DISPONÍVEL';
          youtubeMessage.textContent = event.data === 101 || event.data === 150
            ? 'Este vídeo não permite reprodução incorporada. Escolha outro link.'
            : 'O YouTube não conseguiu carregar este vídeo.';
        },
      },
    });
  }).catch(() => {
    youtubeStatus.textContent = 'SEM CONEXAO';
    youtubeMessage.textContent = 'Não foi possível carregar o player do YouTube.';
  });
}

function trackPosition(track) {
  if (!track) return 0;
  const elapsed = track.action === 'play' || track.action === 'sync' ? (Date.now() - track.sentAt) / 1000 : 0;
  return Math.max(0, track.currentTime + elapsed);
}

function applySharedTrack(track) {
  if (isMaster || !track?.videoId) return;
  sharedTrack = track;
  sharedMusicPanel.hidden = false;
  sharedMusicStatus.textContent = track.action === 'play' || track.action === 'sync'
    ? 'TRILHA TOCANDO NA MESA' : 'TRILHA DA CAMPANHA';
  loadYouTubeApi().then((YT) => {
    if (!sharedYoutubePlayer) {
      sharedYoutubePlayer = new YT.Player('sharedYoutubePlayer', {
        width: Math.max(200, sharedPlayerSlot.clientWidth), height: 220, videoId: track.videoId,
        playerVars: { controls: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin },
        events: {
          onReady: () => syncSharedPlayer(),
          onError: () => { sharedMusicStatus.textContent = 'VÍDEO INDISPONÍVEL'; },
          onAutoplayBlocked: () => {
            trackAudioEnabled = false;
            enableSharedAudio.hidden = false;
            sharedMusicStatus.textContent = 'TOQUE PARA ATIVAR O SOM';
          },
        },
      });
    } else if (sharedYoutubePlayer.getVideoUrl?.().includes(track.videoId)) syncSharedPlayer();
    else {
      sharedYoutubePlayer.cueVideoById(track.videoId, trackPosition(track));
      setTimeout(syncSharedPlayer, 450);
    }
  }).catch(() => { sharedMusicStatus.textContent = 'SEM CONEXÃO COM O YOUTUBE'; });
}

function syncSharedPlayer() {
  if (!sharedYoutubePlayer || !sharedTrack) return;
  const isPlaying = sharedTrack.action === 'play' || sharedTrack.action === 'sync';
  if (!trackAudioEnabled) {
    sharedYoutubePlayer.mute();
    sharedMusicStatus.textContent = isPlaying ? 'TOQUE PARA ATIVAR O SOM' : 'AGUARDANDO O MESTRE';
    enableSharedAudio.hidden = false;
    return;
  }
  sharedYoutubePlayer.unMute();
  sharedYoutubePlayer.setVolume(70);
  enableSharedAudio.hidden = true;
  if (isPlaying) {
    const target = trackPosition(sharedTrack);
    if (Math.abs((sharedYoutubePlayer.getCurrentTime?.() || 0) - target) > 1.5) sharedYoutubePlayer.seekTo(target, true);
    if (sharedYoutubePlayer.getPlayerState() !== window.YT.PlayerState.PLAYING) sharedYoutubePlayer.playVideo();
    sharedMusicStatus.textContent = 'SINCRONIZADO COM A MESA';
  } else {
    sharedYoutubePlayer.pauseVideo();
    if (sharedTrack.action === 'load' || sharedTrack.action === 'seek') sharedYoutubePlayer.seekTo(trackPosition(sharedTrack), true);
    sharedMusicStatus.textContent = 'AGUARDANDO O MESTRE';
  }
}

function sendTrackCommand(action, data = {}) {
  if (!isMaster || socket?.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'track-command', action, videoId: data.videoId || youtubeVideoId, currentTime: data.currentTime ?? youtubePlayer?.getCurrentTime?.() ?? 0 }));
}

function sendMapCommand(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'map-command', ...message }));
}

function playMapSound(effect, point) {
  if (!localSoundEnabled) return;
  audioController.play(effect, { pan: Number.isFinite(point?.x) ? point.x / 50 - 1 : 0 });
}

function applyMapState(state) {
  const previous = campaignMapState;
  campaignMapState = { ...campaignMapState, ...state };
  const extinguished = new Set(state.firesOut || []);
  $$('.scene-fire').forEach((fire) => fire.classList.toggle('extinguished', extinguished.has(fire.dataset.fire)));
  for (const [id, position] of Object.entries(campaignMapState.tokens || {})) {
    const pin = $(`.pin[data-id="${CSS.escape(id)}"]`);
    if (pin && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      pin.style.left = `${position.x}%`;
      pin.style.top = `${position.y}%`;
    }
  }
  mapEngine?.setState(campaignMapState);
  gmPanel?.setState(campaignMapState);
  audioController.setScene({ ...campaignMapState, ambience: localSoundEnabled && campaignMapState.ambience });
  if (previous.weather !== campaignMapState.weather && campaignMapState.weather === 'rain') playMapSound('thunder');
  if (campaignMapState.templates.length > (previous.templates || []).length) playMapSound('spell', campaignMapState.templates.at(-1));
  if (localSoundEnabled && campaignMapState.effects.length > (previous.effects || []).length) {
    const effect = campaignMapState.effects.at(-1);
    playMapSound(effect?.kind === 'magic' ? 'spell' : 'blast', effect);
  }
  $('#ambientSoundBtn')?.classList.toggle('active', localSoundEnabled);
  const burning = $$('.scene-fire').length - extinguished.size;
  const damageCount = (campaignMapState.rubble || []).length + (campaignMapState.effects || []).filter((effect) => effect.kind === 'rubble').length;
  $('#effectLabel').textContent = campaignMapState.fog ? 'Névoa de guerra ativa' : campaignMapState.weather === 'rain' ? 'Chuva sobre Greenest' : `${burning} focos ativos · ${damageCount} áreas danificadas`;
  const previousFires = new Set(previous.firesOut || []);
  const currentFires = new Set(campaignMapState.firesOut || []);
  const changedFire = [...new Set([...previousFires, ...currentFires])].find((id) => previousFires.has(id) !== currentFires.has(id));
  if (changedFire) playMapSound('clash', firePositions[changedFire]);
}

function connectCampaignRoom() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(`${protocol}//${location.host}/campaign-sync?role=${encodeURIComponent(characterId)}`);
  socket.addEventListener('open', () => {
    if (isMaster && pendingMasterLoadId) sendTrackCommand('load', { videoId: pendingMasterLoadId, currentTime: 0 });
    if (!isMaster) sharedMusicStatus.textContent = 'CONECTADO · AGUARDANDO TRILHA';
  });
  socket.addEventListener('message', ({ data }) => {
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (message.type === 'map-state') {
      applyMapState(message.state);
      return;
    }
    if (message.type === 'map-ping') {
      mapEngine?.addPing(message.ping);
      return;
    }
    if (message.type !== 'track-state') return;
    if (isMaster) {
      if (!youtubeVideoId) {
        youtubeInput.value = `https://youtu.be/${message.videoId}`;
        youtubeMessage.textContent = 'Trilha ativa na mesa. Use o player para acompanhar.';
        mountYouTubePlayer(message.videoId, false);
      }
    } else applySharedTrack(message);
  });
  socket.addEventListener('close', () => {
    if (!isMaster) sharedMusicStatus.textContent = 'RECONECTANDO À MESA…';
    setTimeout(connectCampaignRoom, 1800);
  });
  socket.addEventListener('error', () => socket.close());
}
connectCampaignRoom();

enableSharedAudio?.addEventListener('click', () => {
  trackAudioEnabled = true;
  syncSharedPlayer();
  if (sharedTrack && (sharedTrack.action === 'play' || sharedTrack.action === 'sync')) sharedYoutubePlayer?.playVideo();
});

setInterval(() => {
  if (!isMaster || !youtubePlayer || !window.YT?.PlayerState) return;
  const currentTime = youtubePlayer.getCurrentTime();
  if (youtubePlayer.getPlayerState() === window.YT.PlayerState.PLAYING) {
    sendTrackCommand('sync', { currentTime });
    lastMasterPosition = currentTime;
  } else if (youtubePlayer.getPlayerState() === window.YT.PlayerState.PAUSED && Math.abs(currentTime - lastMasterPosition) > 1) {
    sendTrackCommand('seek', { currentTime });
    lastMasterPosition = currentTime;
  }
}, 3000);

musicToggle?.addEventListener('click', () => setMusicPanelOpen(musicPanel.hidden));
$('#closeMusicPanel')?.addEventListener('click', () => setMusicPanelOpen(false));
youtubeForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const videoId = readYouTubeId(youtubeInput.value);
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) {
    youtubeStatus.textContent = 'LINK INVÁLIDO';
    youtubeMessage.textContent = 'Cole um link de vídeo do YouTube válido.';
    return;
  }
  youtubeStatus.textContent = 'CARREGANDO';
  youtubeMessage.textContent = 'Player do YouTube carregando. Use os controles do player para tocar.';
  try {
    localStorage.setItem('costa-youtube-id', videoId);
    localStorage.setItem('costa-youtube-url', youtubeInput.value.trim());
  } catch { /* storage can be unavailable */ }
  mountYouTubePlayer(videoId);
});
try {
  if (isMaster) {
    const savedYouTubeId = localStorage.getItem('costa-youtube-id');
    const savedYouTubeUrl = localStorage.getItem('costa-youtube-url');
    if (savedYouTubeId && /^[\w-]{11}$/.test(savedYouTubeId)) {
      youtubeInput.value = savedYouTubeUrl || `https://youtu.be/${savedYouTubeId}`;
      youtubeMessage.textContent = 'Faixa salva. Use o player para iniciar a reprodução.';
      mountYouTubePlayer(savedYouTubeId, false);
    }
  }
} catch { /* local storage can be unavailable */ }
let currentHero = 'diana';
let toastTimer;

function toast(message) {
  toastNode.textContent = message;
  toastNode.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove('on'), 2100);
}

function showHero(id) {
  const hero = roster[id];
  if (!hero) return;
  currentHero = id;
  $('#heroInitial').src = hero.portrait;
  $('#heroInitial').alt = `Retrato de ${hero.name}`;
  $('#heroName').textContent = hero.name;
  $('#heroClass').textContent = hero.role;
  $('#heroQuote').textContent = `“${hero.quote}”`;
  $('#heroBio').textContent = hero.bio;
  $('#heroHp').textContent = '—';
  $('#heroAc').textContent = '—';
  $('#heroLevel').textContent = '—';
  overlay.classList.add('show');
}

$$('.pin').forEach((pin) => {
  const hero = roster[pin.dataset.id];
  if (!hero) return;
  const portrait = $('.pin-avatar', pin);
  portrait.src = hero.portrait;
  portrait.alt = `Pin de ${hero.name}`;
  $('.pin-name', pin).textContent = hero.name;
});
$$('.player-card').forEach((card) => {
  const hero = roster[card.dataset.hero];
  const portrait = $('.player-portrait', card);
  if (hero && portrait) {
    portrait.src = hero.portrait;
    portrait.alt = `Retrato de ${hero.name}`;
  }
  card.addEventListener('click', () => showHero(card.dataset.hero));
});
$('#closeModal').addEventListener('click', () => overlay.classList.remove('show'));
$('#closePresent').addEventListener('click', () => overlay.classList.remove('show'));
overlay.addEventListener('click', (event) => { if (event.target === overlay) overlay.classList.remove('show'); });
$('#presentBtn').addEventListener('click', () => showHero(currentHero));
$('#cycleHero').addEventListener('click', () => {
  const order = ['diana', 'sapolino', 'soulrak'];
  showHero(order[(order.indexOf(currentHero) + 1) % order.length]);
});

const mapWorld = $('#mapWorld');
const mapCard = $('#mapCard');
const pins = $$('.pin');
if (!isMaster) $('#gmHud')?.remove();
mapEngine = new MapCanvasEngine({
  viewport,
  world: mapWorld,
  image: $('#mapArt'),
  pins,
  onSound: (effect, point) => playMapSound(effect, point),
});
if (isMaster) {
  gmPanel = new GMControlPanel({
    root: $('#gmHud'), viewport, engine: mapEngine, sendCommand: sendMapCommand, toast,
    audio: audioController,
    onToolChange: (tool) => { activeMapTool = tool; },
    onAudioEnabled: () => { localSoundEnabled = true; $('#ambientSoundBtn')?.classList.add('active'); },
  });
}

pins.forEach((pin) => {
  const hero = roster[pin.dataset.id];
  if (hero) {
    $('.pin-avatar', pin).src = hero.portrait;
    $('.pin-avatar', pin).alt = `Pin de ${hero.name}`;
    $('.pin-name', pin).textContent = hero.name;
  }
  try {
    const saved = JSON.parse(localStorage.getItem(`pin-${pin.dataset.id}`) || 'null');
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
      pin.style.left = `${saved.x}%`;
      pin.style.top = `${saved.y}%`;
    }
  } catch { /* local storage may be unavailable */ }
});

let zoom = 1;
let targetZoom = 1;
let panX = 0;
let panY = 0;
let targetPanX = 0;
let targetPanY = 0;
let viewFrame = 0;
function applyWorldTransform() {
  mapWorld.style.setProperty('--map-scale', zoom);
  mapWorld.style.setProperty('--pan-x', `${panX}px`);
  mapWorld.style.setProperty('--pan-y', `${panY}px`);
}
function animateView() {
  if (viewFrame) return;
  viewFrame = requestAnimationFrame(() => {
    viewFrame = 0;
    zoom += (targetZoom - zoom) * .2;
    panX += (targetPanX - panX) * .24;
    panY += (targetPanY - panY) * .24;
    if (Math.abs(targetZoom - zoom) < .001) zoom = targetZoom;
    if (Math.abs(targetPanX - panX) < .2) panX = targetPanX;
    if (Math.abs(targetPanY - panY) < .2) panY = targetPanY;
    applyWorldTransform();
    if (zoom !== targetZoom || panX !== targetPanX || panY !== targetPanY) animateView();
  });
}
function setZoom(next) {
  targetZoom = Math.max(1, Math.min(2.5, next));
  const maxPanX = mapWorld.clientWidth * (targetZoom - 1) * .5;
  const maxPanY = mapWorld.clientHeight * (targetZoom - 1) * .5;
  targetPanX = clamp(targetPanX, -maxPanX, maxPanX);
  targetPanY = clamp(targetPanY, -maxPanY, maxPanY);
  animateView();
}
let expandedFallback = false;
function isMapFullscreen() {
  return document.fullscreenElement === mapCard || document.webkitFullscreenElement === mapCard;
}
function syncMapFullscreen() {
  const expanded = isMapFullscreen() || expandedFallback;
  mapCard.classList.toggle('expanded', expanded);
  mapCard.classList.toggle('fullscreen-active', expanded);
  const button = $('#fullscreenBtn');
  button.title = expanded ? 'Sair da tela cheia' : 'Expandir mapa';
  button.setAttribute('aria-label', button.title);
  requestAnimationFrame(() => mapEngine.resize());
}
async function toggleMapFullscreen() {
  if (isMapFullscreen()) {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  } else if (expandedFallback) {
    expandedFallback = false;
    syncMapFullscreen();
  } else if (mapCard.requestFullscreen) {
    try { await mapCard.requestFullscreen({ navigationUI: 'hide' }); }
    catch { expandedFallback = true; syncMapFullscreen(); }
  } else { expandedFallback = true; syncMapFullscreen(); }
}
document.addEventListener('fullscreenchange', syncMapFullscreen);
document.addEventListener('webkitfullscreenchange', syncMapFullscreen);
window.addEventListener('resize', () => mapEngine.resize(), { passive: true });
const fullscreenResizeObserver = new ResizeObserver(() => requestAnimationFrame(() => mapEngine.resize()));
fullscreenResizeObserver.observe(mapCard);
fullscreenResizeObserver.observe(viewport);
$('#zoomIn').addEventListener('click', () => setZoom(targetZoom + .15));
$('#zoomOut').addEventListener('click', () => setZoom(targetZoom - .15));
$('#fullscreenBtn').addEventListener('click', toggleMapFullscreen);

$('#ambientSoundBtn')?.addEventListener('click', async () => {
  if (!campaignMapState.ambience) return toast('O ambiente foi silenciado pelo Mestre');
  localSoundEnabled = !localSoundEnabled;
  try {
    if (localSoundEnabled) await audioController.enable();
    audioController.setScene({ ...campaignMapState, ambience: localSoundEnabled && campaignMapState.ambience });
    $('#ambientSoundBtn').classList.toggle('active', localSoundEnabled);
  } catch { localSoundEnabled = false; toast('Áudio indisponível neste navegador'); }
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const nearestByDistance = (items, point, threshold = 34) => {
  const rect = mapWorld.getBoundingClientRect();
  let nearest = null;
  let best = threshold;
  for (const item of items) {
    const distance = Math.hypot((item.x - point.x) / 100 * rect.width, (item.y - point.y) / 100 * rect.height);
    if (distance < best) { nearest = item; best = distance; }
  }
  return nearest;
};

$('#fireLayer').addEventListener('click', (event) => {
  const fire = event.target.closest('.scene-fire');
  if (!isMaster || activeMapTool !== 'fire' || !fire) return;
  event.stopPropagation();
  sendMapCommand({ action: 'fire', fireId: fire.dataset.fire });
});

let gesture = null;
let suppressClickUntil = 0;
let lastMonsterSync = 0;
viewport.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 && event.button !== 2) return;
  if (event.target.closest('.gm-hud,button,input,select,.pin,.scene-fire')) return;
  const point = mapEngine.pointFromEvent(event);
  if (isMaster && ['reveal', 'hide'].includes(activeMapTool)) {
    event.preventDefault();
    gesture = { type: 'visibility', pointer: event.pointerId, action: activeMapTool, points: [point] };
    viewport.setPointerCapture(event.pointerId);
    mapEngine.setPreview({ mode: 'visibility', action: activeMapTool, points: gesture.points, radius: 5 });
    return;
  }
  if (isMaster && activeMapTool === 'template') {
    event.preventDefault();
    gesture = { type: 'template', pointer: event.pointerId, start: point, end: point };
    viewport.setPointerCapture(event.pointerId);
    mapEngine.setPreview({ ...gmPanel.valuesForTool(point, point), mode: 'template', start: point, end: point });
    return;
  }
  if (isMaster && activeMapTool === 'monster') {
    const monster = mapEngine.hitMonster(point);
    if (monster) {
      event.preventDefault();
      gesture = { type: 'monster', pointer: event.pointerId, id: monster.id, label: monster.label, point };
      viewport.setPointerCapture(event.pointerId);
      mapEngine.setPreview({ mode: 'monster', start: point, end: point });
      return;
    }
  }
  if (isMaster && activeMapTool !== 'none') return;
  event.preventDefault();
  gesture = { type: 'pan', pointer: event.pointerId, x: event.clientX, y: event.clientY, panX: targetPanX, panY: targetPanY };
  viewport.setPointerCapture(event.pointerId);
  viewport.classList.add('panning');
});
viewport.addEventListener('pointermove', (event) => {
  if (!gesture || gesture.pointer !== event.pointerId) {
    if (isMaster && activeMapTool === 'light' && !event.target.closest('.gm-hud')) {
      const point = mapEngine.pointFromEvent(event);
      mapEngine.setPreview({ ...gmPanel.valuesForTool(point), mode: 'light', start: point, radius: gmPanel.lightRadius });
    }
    return;
  }
  if (gesture.type === 'pan') {
    const zoomTravel = (Math.max(zoom, targetZoom) - 1) * .5;
    const maxPanX = Math.max(10, mapWorld.clientWidth * zoomTravel);
    const maxPanY = Math.max(10, mapWorld.clientHeight * zoomTravel);
    targetPanX = clamp(gesture.panX + event.clientX - gesture.x, -maxPanX, maxPanX);
    targetPanY = clamp(gesture.panY + event.clientY - gesture.y, -maxPanY, maxPanY);
    animateView();
  } else if (gesture.type === 'visibility') {
    const point = mapEngine.pointFromEvent(event);
    const last = gesture.points.at(-1);
    if (Math.hypot((last.x - point.x) * viewport.clientWidth / 100, (last.y - point.y) * viewport.clientHeight / 100) > Math.max(8, viewport.clientWidth * .009)) gesture.points.push(point);
    mapEngine.setPreview({ mode: 'visibility', action: gesture.action, points: gesture.points, radius: 5 });
  } else if (gesture.type === 'template') {
    gesture.end = mapEngine.pointFromEvent(event);
    mapEngine.setPreview({ ...gmPanel.valuesForTool(gesture.start, gesture.end), mode: 'template', start: gesture.start, end: gesture.end });
  } else if (gesture.type === 'monster') {
    const point = mapEngine.pointFromEvent(event);
    gesture.point = point;
    const monsters = campaignMapState.monsters.map((monster) => monster.id === gesture.id ? { ...monster, ...point } : monster);
    campaignMapState = { ...campaignMapState, monsters };
    mapEngine.setState(campaignMapState);
    mapEngine.setPreview({ mode: 'monster', start: point, end: point });
    if (performance.now() - lastMonsterSync > 90) {
      lastMonsterSync = performance.now();
      sendMapCommand({ action: 'move-monster', id: gesture.id, ...point });
    }
  }
});
function finishGesture(event) {
  if (!gesture || gesture.pointer !== event.pointerId) return;
  const completed = gesture;
  gesture = null;
  viewport.classList.remove('panning');
  mapEngine.setPreview(null);
  if (completed.type === 'visibility') sendMapCommand({ action: 'visibility-stroke', mode: completed.action, points: completed.points, radius: 5 });
  if (completed.type === 'template') {
    const config = gmPanel.valuesForTool(completed.start, completed.end);
    if (config) sendMapCommand(config);
    suppressClickUntil = performance.now() + 350;
  }
  if (completed.type === 'monster') {
    if (completed.point) sendMapCommand({ action: 'move-monster', id: completed.id, ...completed.point });
    suppressClickUntil = performance.now() + 350;
  }
}
viewport.addEventListener('pointerup', finishGesture);
viewport.addEventListener('pointercancel', finishGesture);
viewport.addEventListener('contextmenu', (event) => event.preventDefault());
viewport.addEventListener('click', (event) => {
  if (!isMaster || performance.now() < suppressClickUntil || event.target.closest('.gm-hud,button,.pin,.scene-fire')) return;
  const point = mapEngine.pointFromEvent(event);
  if (activeMapTool === 'light') mapEngine.setPreview(null);
  if (activeMapTool === 'ping') {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'map-ping', ...point, color: '#ffe0a0' }));
    return;
  }
  if (activeMapTool === 'erase') {
    const decal = nearestByDistance([...(campaignMapState.effects || []), ...(campaignMapState.rubble || [])], point);
    const light = nearestByDistance(campaignMapState.lights || [], point);
    if (decal) sendMapCommand({ action: 'erase', id: decal.id });
    else if (light) sendMapCommand({ action: 'remove-light', id: light.id });
    return;
  }
  if (activeMapTool === 'light') {
    const light = nearestByDistance(campaignMapState.lights || [], point);
    sendMapCommand(light ? { action: 'remove-light', id: light.id } : gmPanel.valuesForTool(point));
    return;
  }
  if (activeMapTool === 'monster' && !mapEngine.hitMonster(point)) {
    const monster = gmPanel.valuesForTool(point);
    if (monster) sendMapCommand(monster);
    return;
  }
  const command = gmPanel?.valuesForTool(point);
  if (command) sendMapCommand(command);
});
viewport.addEventListener('wheel', (event) => {
  if (event.target.closest('.gm-hud')) return;
  event.preventDefault();
  setZoom(targetZoom + (event.deltaY < 0 ? .08 : -.08));
}, { passive: false });
viewport.addEventListener('pointerleave', () => {
  if (activeMapTool === 'light' && !gesture) mapEngine.setPreview(null);
});

function persistAndBroadcastPin(pin) {
  const position = { x: Number.parseFloat(pin.style.left), y: Number.parseFloat(pin.style.top) };
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return;
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'token-move', pin: pin.dataset.id, ...position }));
  try { localStorage.setItem(`pin-${pin.dataset.id}`, JSON.stringify(position)); } catch { /* local storage may be unavailable */ }
  channel?.postMessage({ type: 'pin', id: clientId, pin: pin.dataset.id, ...position });
  mapEngine.drawTokens();
}
pins.forEach((pin) => {
  let dragging = false;
  let lastMoveSent = 0;
  pin.addEventListener('pointerdown', (event) => {
    if (!isMaster && pin.dataset.id !== characterId) return;
    event.stopPropagation();
    dragging = true;
    pin.classList.add('dragging');
    pin.setPointerCapture(event.pointerId);
  });
  pin.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const point = mapEngine.pointFromEvent(event);
    pin.style.left = `${clamp(point.x, 2, 98)}%`;
    pin.style.top = `${clamp(point.y, 5, 96)}%`;
    mapEngine.drawTokens();
    if (performance.now() - lastMoveSent > 90) { lastMoveSent = performance.now(); persistAndBroadcastPin(pin); }
  });
  const finishDrag = () => {
    if (!dragging) return;
    dragging = false;
    pin.classList.remove('dragging');
    persistAndBroadcastPin(pin);
    toast(`${roster[pin.dataset.id]?.name || 'Personagem'} moveu-se pelo mapa`);
  };
  pin.addEventListener('pointerup', finishDrag);
  pin.addEventListener('pointercancel', finishDrag);
});
const clientId = crypto.randomUUID?.() || Math.random().toString(36).slice(2);
let channel;
const peers = new Map();
let lastCursorSent = 0;
const liveCursors = $('#liveCursors');
try {
  channel = new BroadcastChannel('greenest-campaign-room');
  $('#collabLabel').textContent = 'presença ao vivo · esta sessão';
  channel.addEventListener('message', ({ data }) => {
    if (!data || data.id === clientId) return;
    if (data.type === 'presence') {
      peers.set(data.id, Date.now());
      return;
    }
    if (data.type === 'cursor') {
      peers.set(data.id, Date.now());
      let cursor = $(`#peer-${CSS.escape(data.id)}`, liveCursors);
      if (!cursor) {
        cursor = document.createElement('div');
        cursor.className = 'live-cursor';
        cursor.id = `peer-${data.id}`;
        cursor.innerHTML = '<span class="cursor-glyph">➤</span><span class="cursor-tag"></span>';
        liveCursors.appendChild(cursor);
      }
      $('.cursor-tag', cursor).textContent = data.name;
      cursor.style.left = `${data.x}%`;
      cursor.style.top = `${data.y}%`;
      return;
    }
    if (data.type === 'pin') {
      const pin = $(`.pin[data-id="${CSS.escape(data.pin)}"]`);
      if (pin) {
        pin.style.left = `${data.x}%`;
        pin.style.top = `${data.y}%`;
        mapEngine.drawTokens();
        try { localStorage.setItem(`pin-${data.pin}`, JSON.stringify({ x: data.x, y: data.y })); } catch { /* keep received position in memory */ }
      }
    }
  });
  setInterval(() => {
    const now = Date.now();
    channel.postMessage({ type: 'presence', id: clientId, name: selected.name });
    for (const [id, lastSeen] of peers) {
      if (now - lastSeen > 7000) {
        peers.delete(id);
        $(`#peer-${CSS.escape(id)}`)?.remove();
      }
    }
  }, 2200);
} catch {
  $('#collabLabel').textContent = 'efeitos de presença ativados';
}

viewport.addEventListener('pointermove', (event) => {
  const rect = viewport.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  if (channel && Date.now() - lastCursorSent > 90) {
    lastCursorSent = Date.now();
    channel.postMessage({ type: 'cursor', id: clientId, name: selected.name, x: (x * 100).toFixed(1), y: (y * 100).toFixed(1) });
  }
});

$('#sessionBtn').addEventListener('click', () => toast('Sua sessão já está aberta · bom jogo!'));
$$('[data-page]').forEach((button) => button.addEventListener('click', () => {
  $$('[data-page]').forEach((item) => item.classList.toggle('active', item.dataset.page === button.dataset.page));
  if (button.dataset.page === 'personagens') showHero(characterId === 'mestre' ? 'diana' : characterId);
  else if (button.dataset.page === 'mapa') {
    $('#mapCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('Mapa da campanha');
  } else if (button.dataset.page === 'diario') toast('Diário da jornada em breve');
  else window.scrollTo({ top: 0, behavior: 'smooth' });
}));

function changeCharacter() { location.href = '/'; }
$('#reselectCharacter').addEventListener('click', changeCharacter);
$('#mobileReselectCharacter').addEventListener('click', changeCharacter);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setMusicPanelOpen(false);
    overlay.classList.remove('show');
    if (expandedFallback) {
      expandedFallback = false;
      syncMapFullscreen();
    }
  }
});
