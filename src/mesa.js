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
let campaignMapState = { firesOut: [], rubble: [], tokens: {}, ambience: true, fog: false, rain: false };
let activeMapTool = 'none';
let localSoundEnabled = false;
let ambientContext = null;
let ambientBirdTimer = null;
let ambientCrackleTimer = null;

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

function applyMapState(state) {
  campaignMapState = state;
  const extinguished = new Set(state.firesOut || []);
  $$('.scene-fire').forEach((fire) => fire.classList.toggle('extinguished', extinguished.has(fire.dataset.fire)));
  $('#mapViewport').classList.toggle('effect-fog', Boolean(state.fog));
  $('#mapViewport').classList.toggle('effect-rain', Boolean(state.rain));
  $('.tool[data-action="fog"]')?.classList.toggle('active', Boolean(state.fog));
  $('.tool[data-action="rain"]')?.classList.toggle('active', Boolean(state.rain));
  $('.tool[data-action="ambience"]')?.classList.toggle('active', Boolean(state.ambience));
  const rubbleLayer = $('#rubbleLayer');
  rubbleLayer.replaceChildren();
  (state.rubble || []).forEach((mark) => {
    const rubble = document.createElement('button');
    rubble.type = 'button';
    rubble.className = 'rubble-mark';
    rubble.title = isMaster ? 'Dano no cenário · use Reparar para remover' : 'Cenário destruído';
    rubble.setAttribute('aria-label', 'Destroços no cenário');
    rubble.style.left = `${mark.x}%`;
    rubble.style.top = `${mark.y}%`;
    rubble.style.setProperty('--rubble-rotation', `${mark.rotation || 0}deg`);
    rubble.dataset.rubbleId = mark.id;
    rubble.addEventListener('click', (event) => {
      event.stopPropagation();
      if (isMaster && activeMapTool === 'erase') sendMapCommand({ action: 'erase', id: mark.id });
    });
    rubbleLayer.append(rubble);
  });
  for (const [id, position] of Object.entries(state.tokens || {})) {
    const pin = $(`.pin[data-id="${CSS.escape(id)}"]`);
    if (pin && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      pin.style.left = `${position.x}%`;
      pin.style.top = `${position.y}%`;
    }
  }
  resizeRelief?.syncPins();
  if (!state.ambience && ambientContext) stopAmbientSoundscape();
  $('#ambientSoundBtn')?.classList.toggle('active', localSoundEnabled && Boolean(state.ambience));
  const burning = $$('.scene-fire').length - extinguished.size;
  $('#effectLabel').textContent = state.fog ? 'Névoa sobre Greenest' : state.rain ? 'Chuva em Greenest' : `${burning} focos ativos · ${state.rubble?.length || 0} áreas danificadas`;
}

function stopAmbientSoundscape() {
  clearTimeout(ambientBirdTimer);
  clearTimeout(ambientCrackleTimer);
  ambientBirdTimer = null;
  ambientCrackleTimer = null;
  const context = ambientContext;
  ambientContext = null;
  if (context && context.state !== 'closed') context.close();
  $('#ambientSoundBtn')?.classList.remove('active');
}

function startAmbientSoundscape() {
  if (ambientContext || !campaignMapState.ambience) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return toast('Áudio ambiente indisponível neste navegador');
  const context = new AudioContextClass();
  ambientContext = context;
  const length = context.sampleRate * 3;
  const noise = context.createBuffer(1, length, context.sampleRate);
  const samples = noise.getChannelData(0);
  let brown = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    brown = (brown + 0.025 * white) / 1.025;
    samples[i] = brown * 3.5;
  }
  const makeBed = ({ type, frequency, q = 0.6, level, modulation = 0.05 }) => {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = context.createGain();
    gain.gain.value = level;
    const lfo = context.createOscillator();
    const lfoGain = context.createGain();
    lfo.frequency.value = modulation;
    lfoGain.gain.value = level * 0.28;
    lfo.connect(lfoGain).connect(gain.gain);
    source.connect(filter).connect(gain).connect(context.destination);
    lfo.start();
    source.start();
  };
  makeBed({ type: 'lowpass', frequency: 270, level: 0.24, modulation: 0.08 }); // wind over the fields
  makeBed({ type: 'bandpass', frequency: 2100, q: 0.35, level: 0.045, modulation: 0.16 }); // leaves and branches
  makeBed({ type: 'lowpass', frequency: 145, q: 0.5, level: 0.12, modulation: 0.04 }); // distant town ambience
  makeBed({ type: 'bandpass', frequency: 540, q: 0.55, level: 0.016, modulation: 0.07 }); // very distant crowd murmur
  const bird = () => {
    if (ambientContext !== context || context.state === 'closed') return;
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const pan = context.createStereoPanner();
    const startHz = 1700 + Math.random() * 1100;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(startHz, now);
    oscillator.frequency.exponentialRampToValueAtTime(startHz * (1.35 + Math.random() * 0.35), now + 0.12);
    oscillator.frequency.exponentialRampToValueAtTime(startHz * 0.72, now + 0.4);
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(0.035, now + 0.025);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    pan.pan.value = Math.random() * 1.5 - 0.75;
    oscillator.connect(envelope).connect(pan).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.45);
    ambientBirdTimer = setTimeout(bird, 2600 + Math.random() * 5100);
  };
  const crackle = () => {
    if (ambientContext !== context || context.state === 'closed') return;
    if ($$('.scene-fire').length > campaignMapState.firesOut.length) {
      const now = context.currentTime;
      const popBuffer = context.createBuffer(1, Math.floor(context.sampleRate * 0.07), context.sampleRate);
      const popData = popBuffer.getChannelData(0);
      for (let i = 0; i < popData.length; i += 1) popData[i] = (Math.random() * 2 - 1) * (1 - i / popData.length);
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const envelope = context.createGain();
      source.buffer = popBuffer;
      filter.type = 'bandpass';
      filter.frequency.value = 1500 + Math.random() * 1700;
      filter.Q.value = 0.7;
      envelope.gain.value = 0.025 + Math.random() * 0.025;
      source.connect(filter).connect(envelope).connect(context.destination);
      source.start(now);
    }
    ambientCrackleTimer = setTimeout(crackle, 380 + Math.random() * 1500);
  };
  bird();
  crackle();
  $('#ambientSoundBtn')?.classList.add('active');
}

function setMapTool(tool) {
  activeMapTool = activeMapTool === tool ? 'none' : tool;
  $$('.tool[data-action]').forEach((button) => {
    const action = button.dataset.action;
    button.classList.toggle('active', action === activeMapTool || ((action === 'fog' || action === 'rain' || action === 'ambience') && Boolean(campaignMapState[action])));
  });
  const hints = {
    none: 'Apenas o Mestre modifica o mapa',
    fire: 'Clique nos focos de fogo para apagar ou reacender',
    destroy: 'Clique numa área para marcar destroços',
    erase: 'Clique nos destroços para reparar',
  };
  $('#mapToolHint').textContent = hints[activeMapTool] || 'Apenas o Mestre modifica o mapa';
  $('#mapViewport').dataset.tool = activeMapTool;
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

if (!isMaster) $('#scenarioTools')?.remove();
const mapWorld = $('#mapWorld');
const pins = $$('.pin');
let reliefController = null;
let requestedLightingPreset = 1;
const resizeRelief = () => reliefController?.();
Object.assign(resizeRelief, {
  syncPins: () => reliefController?.syncPins(),
  getLightingPreset: () => reliefController?.getLightingPreset() ?? requestedLightingPreset,
  setLightingPreset: (index) => {
    requestedLightingPreset = (index + 4) % 4;
    reliefController?.setLightingPreset(requestedLightingPreset);
    return requestedLightingPreset;
  },
});
import('./greenest-relief.js').then(({ mountGreenestRelief }) => {
  reliefController = mountGreenestRelief({ canvas: document.querySelector('#map3dCanvas'), mapArt: document.querySelector('.map-art'), mapWorld, viewport, pins });
  reliefController.setLightingPreset(requestedLightingPreset);
}).catch((error) => console.warn('Greenest relief module unavailable; keeping the illustrated map.', error));
let zoom = 1;
let targetZoom = 1;
let panX = 0;
let panY = 0;
let cameraPitch = 5;
let targetPitch = 5;
let cameraBearing = 0;
let targetBearing = 0;
let cameraFrame = 0;
let orbitMode = false;
function animateCamera() {
  if (cameraFrame) return;
  cameraFrame = requestAnimationFrame(() => {
    cameraFrame = 0;
    const bearingDelta = ((targetBearing - cameraBearing + 540) % 360) - 180;
    zoom += (targetZoom - zoom) * 0.18;
    cameraPitch += (targetPitch - cameraPitch) * 0.16;
    cameraBearing += bearingDelta * 0.16;
    if (Math.abs(targetZoom - zoom) < 0.001) zoom = targetZoom;
    if (Math.abs(targetPitch - cameraPitch) < 0.02) cameraPitch = targetPitch;
    if (Math.abs(bearingDelta) < 0.02) cameraBearing = targetBearing;
    applyWorldTransform();
    if (zoom !== targetZoom || cameraPitch !== targetPitch || cameraBearing !== targetBearing) animateCamera();
  });
}
function applyWorldTransform() {
  mapWorld.style.setProperty('--map-scale', zoom);
  mapWorld.style.setProperty('--pan-x', `${panX}px`);
  mapWorld.style.setProperty('--pan-y', `${panY}px`);
  mapWorld.style.setProperty('--camera-pitch', `${cameraPitch}deg`);
  mapWorld.style.setProperty('--camera-bearing', `${cameraBearing}deg`);
}
function createMapProjection() {
  const quad = mapWorld.getBoxQuads?.()[0];
  if (!quad) {
    const rect = mapWorld.getBoundingClientRect();
    return (x, y) => ({ x: (x - rect.left) / rect.width * 100, y: (y - rect.top) / rect.height * 100 });
  }
  const corners = [quad.p1, quad.p2, quad.p3, quad.p4];
  const unit = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const equations = [];
  for (let i = 0; i < 4; i += 1) {
    const [u, v] = unit[i];
    const { x, y } = corners[i];
    equations.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    equations.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  }
  for (let column = 0; column < 8; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < 8; row += 1) {
      if (Math.abs(equations[row][column]) > Math.abs(equations[pivot][column])) pivot = row;
    }
    [equations[column], equations[pivot]] = [equations[pivot], equations[column]];
    const divisor = equations[column][column];
    if (Math.abs(divisor) < 1e-8) {
      const rect = mapWorld.getBoundingClientRect();
      return (x, y) => ({ x: (x - rect.left) / rect.width * 100, y: (y - rect.top) / rect.height * 100 });
    }
    for (let j = column; j <= 8; j += 1) equations[column][j] /= divisor;
    for (let row = 0; row < 8; row += 1) {
      if (row === column) continue;
      const factor = equations[row][column];
      for (let j = column; j <= 8; j += 1) equations[row][j] -= factor * equations[column][j];
    }
  }
  const [a, b, c, d, e, f, g, h] = equations.map((row) => row[8]);
  return (screenX, screenY) => {
    const A = a - screenX * g;
    const B = b - screenX * h;
    const C = screenX - c;
    const D = d - screenY * g;
    const E = e - screenY * h;
    const F = screenY - f;
    const determinant = A * E - B * D;
    if (Math.abs(determinant) < 1e-8) return { x: 50, y: 50 };
    return { x: (C * E - B * F) / determinant * 100, y: (A * F - C * D) / determinant * 100 };
  };
}
function setZoom(next) { targetZoom = Math.max(1, Math.min(2.2, next)); animateCamera(); }
const mapCard = $('#mapCard');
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
  requestAnimationFrame(resizeRelief);
}
async function toggleMapFullscreen() {
  if (isMapFullscreen()) {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  } else if (expandedFallback) {
    expandedFallback = false;
    syncMapFullscreen();
  } else if (mapCard.requestFullscreen) {
    try {
      await mapCard.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      expandedFallback = true;
      syncMapFullscreen();
    }
  } else {
    expandedFallback = true;
    syncMapFullscreen();
  }
}
document.addEventListener('fullscreenchange', syncMapFullscreen);
document.addEventListener('webkitfullscreenchange', syncMapFullscreen);
$('#zoomIn').addEventListener('click', () => setZoom(targetZoom + 0.15));
$('#zoomOut').addEventListener('click', () => setZoom(targetZoom - 0.15));
$('#fullscreenBtn').addEventListener('click', toggleMapFullscreen);
$('#lightingToggle').addEventListener('click', (event) => {
  const index = (resizeRelief.getLightingPreset() + 1) % 4;
  const label = resizeRelief.setLightingPreset(index);
  const names = ['Amanhecer', 'Meio-dia', 'Entardecer', 'Noite'];
  event.currentTarget.title = `Luz do mapa: ${names[label]}`;
  event.currentTarget.setAttribute('aria-label', event.currentTarget.title);
  toast(`Luz do mapa · ${names[label]}`);
});
$('#compassReset').addEventListener('click', () => {
  targetBearing = 0;
  targetPitch = 5;
  setZoom(1);
  animateCamera();
});
$('#orbitToggle').addEventListener('click', (event) => {
  orbitMode = !orbitMode;
  event.currentTarget.classList.toggle('active', orbitMode);
  event.currentTarget.setAttribute('aria-pressed', String(orbitMode));
  toast(orbitMode ? 'Órbita ativada · arraste o mapa para girar' : 'Órbita desativada · arraste para mover');
});
$('#reliefToggle')?.addEventListener('click', (event) => {
  const enabled = viewport.classList.toggle('relief-mode');
  event.currentTarget.classList.toggle('active', enabled);
  event.currentTarget.setAttribute('aria-pressed', String(enabled));
});
$('#ambientSoundBtn').addEventListener('click', () => {
  if (!campaignMapState.ambience) return toast('O Mestre silenciou o ambiente');
  localSoundEnabled = !localSoundEnabled;
  if (localSoundEnabled) startAmbientSoundscape(); else stopAmbientSoundscape();
});
$$('.tool[data-action]').forEach((button) => button.addEventListener('click', () => {
  const action = button.dataset.action;
  if (['fire', 'destroy', 'erase'].includes(action)) setMapTool(action);
  else if (action === 'restore') { setMapTool('none'); sendMapCommand({ action }); toast('Cenário restaurado'); }
  else if (['fog', 'rain', 'ambience'].includes(action)) {
    const enabled = !campaignMapState[action];
    sendMapCommand({ action, enabled });
    if (action === 'ambience') { localSoundEnabled = enabled; if (enabled) startAmbientSoundscape(); else stopAmbientSoundscape(); }
  }
}));
mapWorld.addEventListener('click', (event) => {
  if (!isMaster || activeMapTool !== 'destroy' || event.target.closest('.pin,.scene-fire,.rubble-mark')) return;
  const point = createMapProjection()(event.clientX, event.clientY);
  sendMapCommand({ action: 'destroy', x: Math.max(0, Math.min(100, point.x)), y: Math.max(0, Math.min(100, point.y)) });
});
$('#fireLayer').addEventListener('click', (event) => {
  const fire = event.target.closest('.scene-fire');
  if (isMaster && activeMapTool === 'fire' && fire) { event.stopPropagation(); sendMapCommand({ action: 'fire', fireId: fire.dataset.fire }); }
});
let panPointer = null;
let panStart = null;
viewport.addEventListener('pointerdown', (event) => {
  if (event.target.closest('.pin,.scene-fire,.rubble-mark,button') || activeMapTool === 'destroy') return;
  if (event.button !== 0 && event.button !== 2) return;
  const orbit = orbitMode || event.button === 2 || event.shiftKey || event.altKey;
  event.preventDefault();
  panPointer = event.pointerId;
  panStart = { x: event.clientX, y: event.clientY, panX, panY, pitch: targetPitch, bearing: targetBearing, mode: orbit ? 'orbit' : 'pan' };
  viewport.setPointerCapture(event.pointerId);
  viewport.classList.toggle('panning', !orbit);
  viewport.classList.toggle('orbiting', orbit);
});
viewport.addEventListener('pointermove', (event) => {
  if (panPointer === event.pointerId && panStart) {
    if (panStart.mode === 'orbit') {
      targetBearing = panStart.bearing + (event.clientX - panStart.x) * 0.22;
      targetPitch = Math.max(5, Math.min(48, panStart.pitch - (event.clientY - panStart.y) * 0.14));
      animateCamera();
    } else {
      panX = panStart.panX + event.clientX - panStart.x;
      panY = panStart.panY + event.clientY - panStart.y;
      applyWorldTransform();
    }
  }
  const rect = viewport.getBoundingClientRect();
  const pointX = (event.clientX - rect.left) / rect.width;
  const pointY = (event.clientY - rect.top) / rect.height;
  viewport.style.setProperty('--light-x', `${(pointX * 100).toFixed(1)}%`);
  viewport.style.setProperty('--light-y', `${(pointY * 100).toFixed(1)}%`);
});
const stopPan = (event) => {
  if (panPointer !== event.pointerId) return;
  panPointer = null;
  panStart = null;
  viewport.classList.remove('panning', 'orbiting');
};
viewport.addEventListener('pointerup', stopPan);
viewport.addEventListener('pointercancel', stopPan);
viewport.addEventListener('contextmenu', (event) => event.preventDefault());
viewport.addEventListener('pointerleave', () => {
  if (panPointer === null) {
    viewport.style.setProperty('--light-x', '50%');
    viewport.style.setProperty('--light-y', '45%');
  }
});
viewport.addEventListener('wheel', (event) => { event.preventDefault(); setZoom(zoom + (event.deltaY < 0 ? .08 : -.08)); }, { passive: false });
pins.forEach((pin) => {
  const hero = roster[pin.dataset.id];
  if (hero) { $('.pin-avatar', pin).src = hero.portrait; $('.pin-avatar', pin).alt = `Pin de ${hero.name}`; $('.pin-name', pin).textContent = hero.name; }
  let dragging = false, lastMoveSent = 0;
  let projectPointerToMap = null;
  const sendPosition = () => {
    const position = { x: Number.parseFloat(pin.style.left), y: Number.parseFloat(pin.style.top) };
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'token-move', pin: pin.dataset.id, ...position }));
    try { localStorage.setItem(`pin-${pin.dataset.id}`, JSON.stringify(position)); } catch { /* keep position in memory */ }
    channel?.postMessage({ type: 'pin', id: clientId, pin: pin.dataset.id, ...position });
  };
  pin.addEventListener('pointerdown', (event) => {
    if (!isMaster && pin.dataset.id !== characterId) return;
    event.stopPropagation(); dragging = true; pin.classList.add('dragging'); pin.setPointerCapture(event.pointerId);
    projectPointerToMap = createMapProjection();
  });
  pin.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const point = projectPointerToMap(event.clientX, event.clientY);
    pin.style.left = `${Math.max(2, Math.min(98, point.x))}%`;
    pin.style.top = `${Math.max(5, Math.min(96, point.y))}%`;
    resizeRelief.syncPins();
    if (performance.now() - lastMoveSent > 90) { lastMoveSent = performance.now(); sendPosition(); }
  });
  const finishDrag = () => { if (!dragging) return; dragging = false; projectPointerToMap = null; pin.classList.remove('dragging'); sendPosition(); toast(`${hero?.name || 'Personagem'} moveu-se pelo mapa`); };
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
        resizeRelief.syncPins();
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
  viewport.style.setProperty('--map-x', `${((0.5 - x) * 10).toFixed(1)}px`);
  viewport.style.setProperty('--map-y', `${((0.5 - y) * 8).toFixed(1)}px`);
  if (channel && Date.now() - lastCursorSent > 90) {
    lastCursorSent = Date.now();
    channel.postMessage({ type: 'cursor', id: clientId, name: selected.name, x: (x * 100).toFixed(1), y: (y * 100).toFixed(1) });
  }
});
viewport.addEventListener('pointerleave', () => {
  if (document.body.classList.contains('immersive-mode')) return;
  ['--map-x', '--map-y'].forEach((property) => viewport.style.setProperty(property, '0px'));
});

$('#immersiveBtn').addEventListener('click', async () => {
  const enabled = document.body.classList.toggle('immersive-mode');
  $('#immersiveBtn').classList.toggle('active', enabled);
  toast(enabled ? 'Paralaxe de profundidade ativada' : 'Perspectiva imersiva desativada');
  if (!enabled || !('DeviceOrientationEvent' in window)) return;
  try {
    if (typeof DeviceOrientationEvent.requestPermission === 'function'
      && await DeviceOrientationEvent.requestPermission() !== 'granted') return;
    window.addEventListener('deviceorientation', (event) => {
      if (!document.body.classList.contains('immersive-mode')) return;
      targetBearing = (event.gamma || 0) * 0.12;
      targetPitch = Math.max(5, Math.min(48, 5 + (event.beta || 0) * 0.08));
      animateCamera();
    }, { passive: true });
  } catch { /* pointer-based depth remains available */ }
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
