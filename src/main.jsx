import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, Play, SkipForward, Sparkles, Volume2, VolumeX } from 'lucide-react';
import dianaImage from '../assets/characters/Diana.jpg';
import sapolinoImage from '../assets/characters/Sapolino.jpg';
import soulrakImage from '../assets/characters/Soulrak.jpg';
import mestreImage from '../assets/characters/Mestre.jpg';
import introVideo from '../videos/intro-sem-marca.mp4';
import introMobileVideo from '../videos/intro-mobile.mp4';
import backgroundMusic from '../music/fundo - music.mp3';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans/latin-700.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './selection.css';

const characters = [
  {
    id: 'diana', order: '01', name: 'Diana', role: 'AVENTUREIRA',
    line: 'A luz encontra seu caminho', accent: '#d8dcff',
    image: dianaImage,
    alt: 'Diana avançando sob a luz de uma lua enorme',
  },
  {
    id: 'sapolino', order: '02', name: 'Sapolino', role: 'AVENTUREIRO',
    line: 'Uma gota já basta', accent: '#b3e179',
    image: sapolinoImage,
    alt: 'Sapolino, guerreiro sapo nas ruínas de uma floresta',
  },
  {
    id: 'soulrak', order: '03', name: 'Soulrak', role: 'AVENTUREIRO',
    line: 'O véu se abre', accent: '#d09bff',
    image: soulrakImage,
    alt: 'Soulrak conjurando energia violeta entre runas mágicas',
  },
  {
    id: 'mestre', order: '04', name: 'Mestre', role: 'MESTRE DA MESA',
    line: 'O destino rola os dados', accent: '#eac486',
    image: mestreImage,
    alt: 'O Mestre invocando dados de RPG em luz dourada',
  },
];

const randomBetween = (min, max) => Math.random() * (max - min) + min;
let uiAudioContext;

function playUiSound(kind) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  uiAudioContext ||= new AudioContextClass();
  const context = uiAudioContext;
  if (context.state === 'suspended') context.resume().catch(() => {});
  const now = context.currentTime;
  const noiseSweep = ({ start = 0, length, from, to, volume, filter = 'bandpass' }) => {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * length), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 1.4;
    const source = context.createBufferSource();
    const band = context.createBiquadFilter();
    const gain = context.createGain();
    const begins = now + start;
    source.buffer = buffer;
    band.type = filter;
    band.frequency.setValueAtTime(from, begins);
    band.frequency.exponentialRampToValueAtTime(Math.max(40, to), begins + length);
    band.Q.value = filter === 'bandpass' ? 0.7 : 0.5;
    gain.gain.setValueAtTime(0.0001, begins);
    gain.gain.exponentialRampToValueAtTime(volume, begins + Math.min(0.012, length * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, begins + length);
    source.connect(band);
    band.connect(gain);
    gain.connect(context.destination);
    source.start(begins);
    source.stop(begins + length + 0.01);
  };
  const tone = ({ frequency, start = 0, length, volume, wave = 'sine', endFrequency }) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const begins = now + start;
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(frequency, begins);
    if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, begins + length * 0.72);
    gain.gain.setValueAtTime(0.0001, begins);
    gain.gain.exponentialRampToValueAtTime(volume, begins + Math.min(0.018, length * 0.18));
    gain.gain.exponentialRampToValueAtTime(0.0001, begins + length);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(begins);
    oscillator.stop(begins + length + 0.01);
  };

  if (kind === 'hover') {
    noiseSweep({ length: 0.13, from: 420, to: 1750, volume: 0.036 });
    tone({ frequency: 680, length: 0.18, volume: 0.008, wave: 'triangle' });
    return;
  }

  const heavy = kind === 'confirm';
  noiseSweep({ length: heavy ? 0.42 : 0.2, from: heavy ? 230 : 520, to: heavy ? 75 : 1600, volume: heavy ? 0.2 : 0.13, filter: 'lowpass' });
  noiseSweep({ start: 0.025, length: heavy ? 0.18 : 0.09, from: 3400, to: 620, volume: heavy ? 0.13 : 0.095 });
  tone({ frequency: heavy ? 78 : 105, endFrequency: heavy ? 42 : 58, length: heavy ? 0.62 : 0.29, volume: heavy ? 0.095 : 0.075, wave: 'triangle' });
  [0.8, 1.31, 2.06].forEach((ratio, index) => tone({
    frequency: (heavy ? 510 : 660) * ratio,
    start: index * 0.006,
    length: heavy ? 0.56 - index * 0.08 : 0.45 - index * 0.08,
    volume: (heavy ? 0.043 : 0.036) / (index + 1),
    wave: index === 1 ? 'triangle' : 'sine',
  }));
}

function useParticles(amount, palette) {
  return useMemo(() => Array.from({ length: amount }, (_, i) => ({
    id: i,
    left: `${randomBetween(8, 92)}%`,
    top: `${randomBetween(18, 94)}%`,
    size: `${randomBetween(4, 14)}px`,
    drift: `${randomBetween(-42, 42)}px`,
    lift: `${randomBetween(80, 190)}px`,
    duration: randomBetween(2.3, 4.7),
    delay: -randomBetween(0, 4.5),
    tint: palette[i % palette.length],
  })), [amount, palette]);
}

function FloatingParticles({ kind }) {
  const palette = kind === 'diana'
    ? ['#ffffff', '#dce5ff', '#bfcfff']
    : kind === 'sapolino'
      ? ['#e0ffbd', '#a8e767', '#80c84b']
      : ['#ffeaff', '#dab0ff', '#ac65ff'];
  const particles = useParticles(kind === 'diana' ? 18 : 22, palette);
  return particles.map((particle) => (
    <motion.i
      key={particle.id}
      className={`effect-particle particle-${kind}`}
      aria-hidden="true"
      style={{
        left: particle.left,
        top: particle.top,
        width: particle.size,
        height: particle.size,
        '--particle-color': particle.tint,
        '--particle-drift': particle.drift,
        '--particle-lift': particle.lift,
      }}
      initial={{ opacity: 0, y: 24, z: 70, scale: 0.35 }}
      animate={{
        opacity: [0, 0.95, 0],
        y: [24, -25, -100],
        z: [70, 150, 210],
        x: [0, particle.drift, `calc(${particle.drift} * 1.6)`],
        scale: [0.35, 1, 1.35],
      }}
      transition={{ duration: particle.duration, delay: particle.delay, repeat: Infinity, ease: 'easeOut' }}
    />
  ));
}

function LightEffect() {
  const rays = Array.from({ length: 10 }, (_, i) => i);
  return (
    <div className="effect-stage light-stage" aria-hidden="true">
      <motion.i className="light-orb" animate={{ opacity: [0.35, 0.9, 0.5], scale: [0.8, 1.12, 0.92], z: [110, 165, 130] }} transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }} />
      <motion.i className="backlight-halo" animate={{ opacity: [0.2, 0.8, 0.45], scale: [0.83, 1.12, 0.94], z: [70, 135, 90] }} transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut' }} />
      {rays.map((ray) => <motion.i key={ray} className="light-ray" style={{ '--ray-angle': `${ray * 36}deg` }} animate={{ opacity: [0, 0, 0.95, 0.22, 0, 0.75, 0], scaleY: [0.04, 0.04, 1, 0.45, 0.08, 0.8, 0.04], z: [90, 90, 205, 185, 90, 220, 90] }} transition={{ duration: 3.2 + (ray % 3) * 0.45, delay: ray * 0.14, repeat: Infinity, ease: 'easeOut' }} />)}
      <FloatingParticles kind="diana" />
    </div>
  );
}

function ToxinEffect() {
  const particles = useParticles(25, ['#efffd6', '#b7f07b', '#79d34b']);
  return (
    <div className="effect-stage toxin-stage" aria-hidden="true">
      <motion.i className="toxin-mist" animate={{ opacity: [0.18, 0.8, 0.32], scale: [0.82, 1.12, 0.92], z: [90, 160, 110] }} transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }} />
      <motion.i className="swamp-glow" animate={{ opacity: [0.18, 0.66, 0.3], scale: [0.9, 1.1, 0.96], x: [-16, 14, -16] }} transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }} />
      {particles.map((particle) => <motion.i key={particle.id} className="toxin-drop" style={{ left: particle.left, top: particle.top, width: particle.size, height: particle.size }} animate={{ opacity: [0, 0.9, 0.6, 0], y: [25, 0, -70, -140], x: [0, particle.drift, 0], z: [70, 140, 195, 220], rotateZ: [0, 30, -20, 45], scale: [0.35, 1, 1.3, 0.7] }} transition={{ duration: particle.duration + 0.8, delay: particle.delay, repeat: Infinity, ease: 'easeInOut' }} />)}
    </div>
  );
}

function ArcaneEffect() {
  const particles = useParticles(18, ['#f8eaff', '#d4a5ff', '#9b51ed']);
  return (
    <div className="effect-stage arcane-stage" aria-hidden="true">
      {[0, 1, 2].map((circle) => <motion.i key={circle} className={`arcane-circle arcane-circle-${circle}`} animate={{ opacity: [0, 0.9, 0], scale: [0.38, 1.04, 1.17], z: [80, 160, 210], rotateZ: circle % 2 ? [60, 0, -170] : [-35, 30, 220] }} transition={{ duration: 3.4 + circle * 0.4, delay: circle * 0.9, repeat: Infinity, ease: 'easeOut' }}><b>{['ᛟ', 'ᚨ', 'ᚱ'][circle]}</b></motion.i>)}
      <motion.i className="arcane-heart" animate={{ opacity: [0.55, 1, 0.65], scale: [0.82, 1.13, 0.9], z: [140, 205, 160] }} transition={{ duration: 2.1, repeat: Infinity, ease: 'easeInOut' }} />
      {particles.map((particle) => <motion.i key={particle.id} className="arcane-glyph" style={{ left: particle.left, top: particle.top, '--glyph-size': particle.size }} animate={{ opacity: [0, 1, 0], y: [15, -34, -95], x: [0, particle.drift, 0], z: [75, 170, 230], rotateZ: [0, 80, 180], scale: [0.3, 1, 1.3] }} transition={{ duration: particle.duration, delay: particle.delay, repeat: Infinity, ease: 'easeOut' }}>{['ᚱ', 'ᛟ', '⟁', 'ᛃ'][particle.id % 4]}</motion.i>)}
    </div>
  );
}

function D20Model({ id }) {
  const points = '50,3 94,35 77,91 23,91 6,35';
  return (
    <svg className="d20-model" viewBox="0 0 100 100" role="img" aria-label="Dado de vinte lados">
      <defs>
        <linearGradient id={`d20-body-${id}`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff0c8"/><stop offset=".48" stopColor="#d9a45a"/><stop offset="1" stopColor="#805021"/></linearGradient>
        <linearGradient id={`d20-core-${id}`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#754c20"/><stop offset="1" stopColor="#291b10"/></linearGradient>
      </defs>
      <polygon points={points} fill={`url(#d20-body-${id})`} stroke="#fff0c8" strokeWidth="2.2" />
      <polygon points={points} className="d20-neon-trace" />
      <g className="d20-facets" fill={`url(#d20-core-${id})`} stroke="#f7d99b" strokeWidth="1.2">
        <path d="M50 3 94 35 72 46Z"/><path d="M50 3 72 46 50 29Z"/>
        <path d="M94 35 77 91 64 72Z"/><path d="M94 35 64 72 72 46Z"/>
        <path d="M77 91 23 91 36 72Z"/><path d="M77 91 36 72 64 72Z"/>
        <path d="M23 91 6 35 28 46Z"/><path d="M23 91 28 46 36 72Z"/>
        <path d="M6 35 50 3 50 29Z"/><path d="M6 35 50 29 28 46Z"/>
        <path d="M50 29 72 46 64 72 36 72 28 46Z" fill="#503619"/>
      </g>
      <text x="50" y="57" textAnchor="middle" className="d20-number">20</text>
      <text x="50" y="82" textAnchor="middle" className="d20-mark">D20</text>
    </svg>
  );
}

function DiceEffect() {
  const dice = useMemo(() => Array.from({ length: 7 }, (_, i) => ({
    id: i, left: `${10 + (i % 3) * 31 + randomBetween(-5, 5)}%`, top: `${16 + (i % 4) * 19}%`,
    dx: `${(i % 2 ? 1 : -1) * randomBetween(36, 82)}px`, duration: randomBetween(2.4, 3.9), delay: -randomBetween(0, 3.5), size: `${randomBetween(48, 72)}px`,
  })), []);
  return (
    <div className="effect-stage dice-stage" aria-hidden="true">
      <motion.i className="dice-aura" animate={{ opacity: [0.1, 0.75, 0.24], scale: [0.8, 1.15, 0.94], z: [65, 135, 90] }} transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }} />
      {dice.map((die) => <motion.i key={die.id} className="die-d20" style={{ left: die.left, top: die.top, '--die-size': die.size }} initial={{ opacity: 0, y: 20, z: 30, rotateX: 0, rotateY: 0, scale: 0.4 }} animate={{ opacity: [0, 1, 1, 0], y: [20, -110, -40, 25], x: [0, die.dx, `calc(${die.dx} * 1.4)`], z: [30, 250, 140, 10], rotateX: [0, 220, -180, 360], rotateY: [0, -260, 180, 360], rotateZ: [0, 180, 350, 540], scale: [0.45, 1.1, 0.82, 0.35] }} transition={{ duration: die.duration, delay: die.delay, repeat: Infinity, ease: 'easeInOut' }}><D20Model id={die.id} /></motion.i>)}
    </div>
  );
}

function CharacterEffects({ id }) {
  if (id === 'diana') return <LightEffect />;
  if (id === 'sapolino') return <ToxinEffect />;
  if (id === 'soulrak') return <ArcaneEffect />;
  return <DiceEffect />;
}

function CharacterCard({ character, index, selected, onSelect, reduceMotion }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const effectsActive = selected || hovered || focused;
  return (
    <motion.button
      type="button"
      className={`character-card character-${character.id}${selected ? ' is-selected' : ''}${effectsActive ? ' has-effects' : ''}`}
      style={{ '--accent': character.accent, '--card-index': index }}
      aria-pressed={selected}
      onClick={() => { playUiSound('select'); onSelect(); }}
      onHoverStart={() => { setHovered(true); playUiSound('hover'); }}
      onHoverEnd={() => setHovered(false)}
      onFocus={() => { setFocused(true); playUiSound('hover'); }}
      onBlur={() => setFocused(false)}
      initial={reduceMotion ? false : { opacity: 0, y: 26, scale: 0.98 }}
      animate={{ opacity: 1, y: selected ? -10 : 0, scale: selected ? 1.035 : 1, z: selected ? 48 : 0 }}
      whileHover={reduceMotion ? undefined : { y: selected ? -15 : -6, rotateX: 1.2, rotateY: -1.4, scale: selected ? 1.045 : 1.012 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 210, damping: 22, delay: reduceMotion ? 0 : index * 0.07 }}
    >
      <span className="card-image-plane">
        <motion.img className="character-image" src={character.image} alt={character.alt} draggable="false" animate={{ scale: selected ? [1.025, 1.19, 1.08, 1.13] : 1.025, z: selected ? [0, 100, 44, 62] : 0, filter: selected ? ['brightness(.78) saturate(.84)', 'brightness(1.55) saturate(1.35)', 'brightness(1.08) saturate(1.1)', 'brightness(1.12) saturate(1.12)'] : 'brightness(.78) saturate(.84)' }} transition={selected ? { duration: 0.82, times: [0, 0.24, 0.58, 1], ease: [0.2, 0.8, 0.3, 1] } : { type: 'spring', stiffness: 160, damping: 20 }} />
        <span className="image-grain" /><span className="image-shade" />
      </span>
      <span className="card-topline"><span className="card-index">{character.order} <i>/</i> 04</span><span className="card-role">{character.role}</span></span>
      <span className="card-copy"><span className="character-tag">{character.line}</span><span className="character-name">{character.name}</span><span className="character-subtitle">{character.id === 'mestre' ? 'A voz que guia a aventura' : 'Aventureiro da Costa da Espada'}</span><span className="card-underline" /></span>
      <AnimatePresence>{selected && <motion.span className="selected-seal" initial={{ opacity: 0, scale: 0.5, z: 20 }} animate={{ opacity: 1, scale: 1, z: 74 }} exit={{ opacity: 0, scale: 0.5 }} transition={{ type: 'spring', stiffness: 360, damping: 18 }}><Check size={15} strokeWidth={2.2} /></motion.span>}</AnimatePresence>
      <AnimatePresence>{effectsActive && <motion.span className="fx-presence" initial={{ opacity: 0, scale: 0.82, z: 30 }} animate={{ opacity: 1, scale: 1, z: 75 }} exit={{ opacity: 0, scale: 0.86, z: 20 }} transition={{ duration: 0.22 }}><CharacterEffects id={character.id} /></motion.span>}</AnimatePresence>
      <span className="card-edge" />
    </motion.button>
  );
}

function SelectionApp() {
  const [selectedId, setSelectedId] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [introStarted, setIntroStarted] = useState(false);
  const [introComplete, setIntroComplete] = useState(false);
  const [introDuration, setIntroDuration] = useState(0);
  const [videoFailed, setVideoFailed] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const reduceMotion = useReducedMotion();
  const introRef = useRef(null);
  const musicRef = useRef(null);
  const selectedCharacter = characters.find((character) => character.id === selectedId);

  useEffect(() => {
    const track = new Audio(backgroundMusic);
    track.loop = true;
    track.preload = 'auto';
    track.volume = 0.42;
    musicRef.current = track;
    return () => {
      track.pause();
      musicRef.current = null;
    };
  }, []);

  function startIntro() {
    playUiSound('confirm');
    setIntroStarted(true);
    const track = musicRef.current;
    if (track) {
      track.play().then(() => {
        setMusicOn(true);
        try { sessionStorage.setItem('costa-trilha', 'on'); } catch { /* session storage can be unavailable */ }
      }).catch(() => setMusicOn(false));
    }
    introRef.current?.play().catch(() => setVideoFailed(true));
  }

  function toggleMusic() {
    const track = musicRef.current;
    if (!track) return;
    if (track.paused) {
      track.play().then(() => {
        setMusicOn(true);
        try { sessionStorage.setItem('costa-trilha', 'on'); } catch { /* session storage can be unavailable */ }
      }).catch(() => setMusicOn(false));
    } else {
      track.pause();
      setMusicOn(false);
      try { sessionStorage.setItem('costa-trilha', 'off'); } catch { /* session storage can be unavailable */ }
    }
  }

  function confirmSelection() {
    if (!selectedCharacter || confirming) return;
    playUiSound('confirm');
    setConfirming(true);
    try { localStorage.setItem('costa-personagem', selectedCharacter.id); } catch { /* local storage can be unavailable in private contexts */ }
    try {
      sessionStorage.setItem('costa-trilha', musicOn ? 'on' : 'off');
      sessionStorage.setItem('costa-trilha-tempo', String(musicRef.current?.currentTime || 0));
    } catch { /* session storage can be unavailable */ }
    window.setTimeout(() => {
      window.location.href = `mesa.html?personagem=${encodeURIComponent(selectedCharacter.id)}`;
    }, 620);
  }

  if (!introComplete) {
    return (
      <main className={`intro-film${introStarted ? ' is-playing' : ''}`}>
        <video ref={introRef} className="intro-video" src={window.matchMedia('(max-width: 700px)').matches ? introMobileVideo : introVideo} muted playsInline preload="auto" onLoadedMetadata={(event) => setIntroDuration(event.currentTarget.duration)} onEnded={() => setIntroComplete(true)} onError={() => setVideoFailed(true)} />
        <div className="intro-vignette" />
        <div className="intro-overlay">
          <div className="intro-brand"><img src="/assets/dnd-logo.png" alt="Dungeons & Dragons" /><span>CRÔNICAS DA COSTA</span></div>
          {!introStarted ? (
            <div className="intro-welcome">
              <span className="intro-eyebrow">TESOURO DA RAINHA DRAGÃO</span>
              <h1>A aventura<br /><em>começa agora.</em></h1>
              <p>Prepare-se para a jornada até Greenest.</p>
              <button className="intro-start" type="button" onClick={startIntro}><Play size={15} fill="currentColor" /> <span>Iniciar aventura</span></button>
              <small>INTRODUÇÃO CINEMATOGRÁFICA · TRILHA SONORA DA MESA</small>
            </div>
          ) : (
            <div className="intro-playing-controls">
              <span>{videoFailed ? 'Não foi possível carregar a introdução.' : 'A aventura está prestes a começar'}</span>
              <button type="button" onClick={toggleMusic} aria-label={musicOn ? 'Desligar trilha sonora' : 'Ligar trilha sonora'}>{musicOn ? <Volume2 size={14} /> : <VolumeX size={14} />}</button>
              <button type="button" onClick={() => setIntroComplete(true)}><SkipForward size={14} /> Pular introdução</button>
            </div>
          )}
        </div>
        {introStarted && <div className="intro-progress" style={{ '--intro-duration': `${introDuration || 36}s` }}><i /></div>}
      </main>
    );
  }

  return (
    <main className={`selection-screen${confirming ? ' is-confirming' : ''}`} style={{ '--realm-accent': selectedCharacter?.accent || '#cbb782' }}>
      <div className="backdrop" /><div className="grain" /><div className="ambient-orb orb-one" /><div className="ambient-orb orb-two" />
      <div className="selection-content">
        <motion.header className="topline" initial={reduceMotion ? false : { opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55 }}>
          <a className="campaign-brand" href="#" onClick={(event) => event.preventDefault()} aria-label="Crônicas da Costa">
            <img src="/assets/dnd-logo.png" alt="Dungeons & Dragons" /><span className="brand-divider" /><span className="campaign-name">CRÔNICAS<br /><b>DA COSTA</b></span>
          </a>
          <button className="music-toggle" type="button" onClick={toggleMusic} aria-label={musicOn ? 'Desligar música' : 'Ligar música'} title={musicOn ? 'Trilha ligada' : 'Trilha desligada'}>{musicOn ? <Volume2 size={14} /> : <VolumeX size={14} />}</button>
          <div className="session-mark"><i className="live-dot" /> <span>TESOURO DA RAINHA DRAGÃO</span><b>·</b><span>SESSÃO 04</span></div>
        </motion.header>

        <motion.section className="intro-block" initial={reduceMotion ? false : { opacity: 0, y: 18, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.75, delay: 0.08 }}>
          <div className="intro-kicker"><span /> ESCOLHA SEU LUGAR NA MESA <span /></div>
          <h1>Quatro destinos.<br /><em>Uma só lenda.</em></h1>
          <p>Quem vai atravessar os portões em chamas de Greenest?</p>
        </motion.section>

        <section className="roster" aria-label="Seleção de personagem">
          <div className="roster-rule"><i /><Sparkles size={13} strokeWidth={1.2} /><i /></div>
          <div className="character-grid">
            {characters.map((character, index) => <CharacterCard key={character.id} character={character} index={index} selected={selectedId === character.id} onSelect={() => !confirming && setSelectedId(character.id)} reduceMotion={reduceMotion} />)}
          </div>
        </section>

        <footer className="selection-footer">
          <div className="selection-hint"><Sparkles size={13} /><span>{selectedCharacter ? `Seu destino foi escolhido: ${selectedCharacter.name}.` : 'Selecione um personagem para revelar seu destino.'}</span></div>
          <div className="confirm-slot"><AnimatePresence mode="wait">
            {selectedCharacter && <motion.button key={selectedId} type="button" className="confirm-button" onClick={confirmSelection} disabled={confirming} initial={{ opacity: 0, y: 18, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.96 }} transition={{ type: 'spring', stiffness: 260, damping: 22 }}>
              <span>{confirming ? 'Atravessando o portal' : `Confirmar · ${selectedCharacter.name}`}</span><ArrowRight size={16} strokeWidth={1.7} />
            </motion.button>}
          </AnimatePresence></div>
          <div className="no-login"><span>◇</span> SEM LOGIN · ENTRE E JOGUE</div>
        </footer>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<React.StrictMode><SelectionApp /></React.StrictMode>);
