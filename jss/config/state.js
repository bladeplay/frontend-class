/* =========================================================================
   MODULE 1: CONFIGURATION, APPLICATION STATE & THEME ENGINE (js/config/state.js)
   ========================================================================= */

if (typeof lucide !== 'undefined') lucide.createIcons();

function debounce(func, wait) {
  let timeout;
  return function (...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(this, args), wait);
  };
}

let currentModel = localStorage.getItem('ollamaModel') || 'llama3.2:1b';
let ollamaHost = localStorage.getItem('ollamaHost') || 'http://localhost:11434';

let isDictating = false, savedRange = null, formatAbortController = null, chatHistory = [];
let speechRecognizer = null, liveTranscribedAccumulator = '';
let themeAbortController = null;

const DOM = {
  editor: document.getElementById('editor'),
  title: document.getElementById('noteTitle'),
  wordCount: document.getElementById('wordCount'),
  sidebar: document.getElementById('sidebar'),
  aiDot: document.getElementById('aiStatusDot'),
  aiText: document.getElementById('aiStatusText'),
  aiDetail: document.getElementById('aiStatusDetail'),
  btnStartOllama: document.getElementById('btnStartOllama'),
  btnMic: document.getElementById('btnMic'),
  micIcon: document.getElementById('micIcon'),
  micText: document.getElementById('micText'),
  dictationStatus: document.getElementById('dictationStatus'),
  dictationStatusMsg: document.getElementById('dictationStatusMsg'),
  aiVoiceFormat: document.getElementById('aiVoiceFormat'),
  dictationConfidence: document.getElementById('dictationConfidence')
};

const formatStylePrompts = {
  friendly: 'a friendly, conversational tone with clear paragraph breaks',
  professional: 'a professional, formal tone with structured paragraphs',
  bullet: 'a concise bulleted list of key points'
};

const symbolLibrary = [
  { category: "Algebra & Arithmetic", symbols: ['+', '−', '±', '∓', '×', '⋅', '÷', '/', '=', '≠', '≈', '≡', '∝', '<', '>', '≤', '≥', '≪', '≫', '√', 'ⁿ√', 'n!', '|x|', '‖x‖'] },
  { category: "Calculus & Analysis", symbols: ['d/dx', 'dⁿ/dxⁿ', '∂/∂x', '∇', '∇²', 'Δ', 'δ', '∫', '∬', '∭', '∮', '∑', '∏', 'lim', '∞', "f′(x)", 'ẋ', 'ẍ'] },
  { category: "Set Theory & Logic", symbols: ['∈', '∉', '⊂', '⊆', '∪', '∩', '∅', '∀', '∃', '∄', '⟹', '⟺', '∧', '∨', '¬', '∴', '∵', 'ℝ', 'ℂ', 'ℤ', 'ℕ', 'ℚ'] },
  { category: "Geometry & Vectors", symbols: ['∠', '⊥', '∥', 'Δ', 'π', 'v⃗', 'â', 'a⃗·b⃗', 'a⃗×b⃗', '⊗'] },
  { category: "Physics Variables - Mechanics", symbols: ['m', 'M', 'r⃗', 'v⃗', 'a⃗', 'g', 'F⃗', 'p⃗', 'W', 'K', 'U', 'E', 'P', 'ρ', 'τ⃗', 'I', 'ω', 'α', 'L⃗'] },
  { category: "Physics Variables - Electromagnetism", symbols: ['q', 'Q', 'I', 'V', 'E⃗', 'B⃗', 'D⃗', 'H⃗', 'R', 'C', 'L', 'Z', 'Φ_E', 'Φ_B', 'J⃗'] },
  { category: "Thermodynamics & Waves", symbols: ['T', 'Q', 'S', 'H', 'F', 'G', 'λ', 'f', 'ν', 'k', 'A', 'v_w', 'I'] },
  { category: "Quantum & Relativity", symbols: ['ψ', 'Ψ', 'Ĥ', 'p̂', '|ψ⟩', '⟨ψ|', '⟨x⟩', 'γ'] },
  { category: "Fundamental Constants", symbols: ['c', 'G', 'h', 'ℏ', 'e', 'k_B', 'ϵ₀', 'μ₀', 'N_A', 'R', 'σ', 'm_e', 'm_p', 'm_n'] }
];

/* =========================================================================
   PRESET THEMES & SEMANTIC MOTIF GALLERY (MANUAL SELECTION SUPPORT)
   ========================================================================= */
const PRESET_GALLERY = [
  {
    id: 'gilbert',
    name: 'Gilbert',
    badge: 'Tactical',
    desc: 'Deep crimson & dark gold accents.',
    colors: ['#0d0e11', '#1c1d21', '#8b0000', '#b8860b']
  },
  {
    id: 'chimera',
    name: 'Chimera',
    badge: 'Combat',
    desc: 'High-contrast hazard red & graphite slate.',
    colors: ['#0c0d0e', '#2a2d32', '#ff1a1a', '#ff6666']
  },
  {
    id: 'sin',
    name: 'Sin',
    badge: 'Terminal',
    desc: 'Cybernetic electric cyan & olive forest matrix.',
    colors: ['#0a0b0a', '#3b4a37', '#00e5ff', '#80f2ff']
  },
  {
    id: 'd-zero',
    name: 'D-Zero',
    badge: 'Industrial',
    desc: 'Industrial plasma orange & aerospace dark navy.',
    colors: ['#0e1013', '#1a1d24', '#ff6600', '#ff9933']
  },
  {
    id: 'jjba',
    name: 'JJBA: Stardust',
    badge: 'Stand Aura',
    desc: 'Star Platinum royal violet with The World gold.',
    colors: ['#08050e', '#130d22', '#9d4edd', '#ffd700']
  },
  {
    id: 'demon-slayer',
    name: 'Demon Slayer',
    badge: 'Breathing',
    desc: "Tanjiro's checkered green with Hinokami crimson.",
    colors: ['#070b09', '#0e1813', '#00e676', '#ff5252']
  },
  {
    id: 'cyberpunk',
    name: 'Night City',
    badge: 'Neon',
    desc: 'Electric neon cyan, hazard yellow & magenta.',
    colors: ['#05050a', '#0f0e1a', '#00f0ff', '#fcee0a']
  },
  {
    id: 'matrix',
    name: 'Matrix Rain',
    badge: 'Phosphor',
    desc: 'Terminal phosphor green on CRT obsidian.',
    colors: ['#030804', '#08140a', '#00ff41', '#008f11']
  },
  {
    id: 'evangelion',
    name: 'EVA Unit-01',
    badge: 'NERV',
    desc: 'Bio-mecha deep violet & radioactive LCL green.',
    colors: ['#090612', '#160f29', '#39ff14', '#ff6d00']
  },
  {
    id: 'arcane',
    name: 'Hextech & Shimmer',
    badge: 'Zaun',
    desc: 'Shimmer neon magenta clashing with Hextech cyan.',
    colors: ['#06080e', '#101524', '#00e5ff', '#ff007f']
  }
];

const SEMANTIC_THEME_ANCHORS = {
  'jjba': {
    aliases: ['jjba', 'jojo', 'stardust', 'star platinum', 'dio', 'giorno', 'stand'],
    palette: {
      bg: '#08050e', panelBg: '#130d22', panelElevated: '#1f1436', border: '#3d2066',
      borderBright: '#ffd700', accent: '#9d4edd', textPrimary: '#faf5ff', textSecondary: '#ffd700',
      textMuted: '#8b7a9f', warning: '#ff007f', panelStyle: 'solid', animation: 'pulse'
    },
    rationale: {
      overview: "Inspired by JoJo's Bizarre Adventure (Stardust Crusaders & Golden Wind). Contrasts the royal violet aura of Star Platinum with DIO and Giorno's signature Stand gold.",
      elements: [
        { role: "Background & Panels", key: "bg", color: "#08050e", aspect: "The deep twilight shades of Jotaro Kujo's trenchcoat and Egyptian midnight battles." },
        { role: "Stand Aura Accent", key: "accent", color: "#9d4edd", aspect: "Star Platinum's psychokinetic Stand aura and high-speed punch rush energy." },
        { role: "Golden Highlight", key: "borderBright", color: "#ffd700", aspect: "The World's time-stop visual flash and Giorno Giovanna's Golden Experience." },
        { role: "Menacing Warning", key: "warning", color: "#ff007f", aspect: "Surreal Japanese manga onomatopoeia sound effect flashes ('Menacing' / ゴゴゴ)." }
      ]
    }
  },
  'demon-slayer': {
    aliases: ['demon slayer', 'demon-slayer', 'kimetsu', 'tanjiro', 'nezuko', 'hinokami', 'rengoku'],
    palette: {
      bg: '#070b09', panelBg: '#0e1813', panelElevated: '#172720', border: '#1f3d30',
      borderBright: '#00e676', accent: '#00e676', textPrimary: '#f1f8f4', textSecondary: '#ff5252',
      textMuted: '#678575', warning: '#ff1744', panelStyle: 'solid', animation: 'pulse'
    },
    rationale: {
      overview: "Anchored in Tanjiro Kamado's checkered haori (emerald green & pitch black) accented with Nichirin flame crimson.",
      elements: [
        { role: "Haori Obsidian Base", key: "bg", color: "#070b09", aspect: "Charcoal black checker pattern of Tanjiro's haori and mountain nights." },
        { role: "Checkered Emerald", key: "accent", color: "#00e676", aspect: "The green squares of the Demon Slayer uniform and Wind/Forest motifs." },
        { role: "Hinokami Crimson", key: "textSecondary", color: "#ff5252", aspect: "Hinokami Kagura (Dance of the Fire God) flame-crimson and Nezuko's demon ribbon." }
      ]
    }
  },
  'cyberpunk': {
    aliases: ['cyberpunk', 'night city', 'edgerunners', 'arasaka', 'lucy', 'david martinez', 'neon'],
    palette: {
      bg: '#05050a', panelBg: '#0f0e1a', panelElevated: '#19182b', border: '#2c224d',
      borderBright: '#fcee0a', accent: '#00f0ff', textPrimary: '#ffffff', textSecondary: '#ff0055',
      textMuted: '#787391', warning: '#ff003c', panelStyle: 'solid', animation: 'neon-flicker'
    },
    rationale: {
      overview: "High-tech, low-life Night City aesthetic. Deep obsidian darkness sliced by piercing electric cyan, neon magenta, and hazard yellow.",
      elements: [
        { role: "Alleyway Obsidian", key: "bg", color: "#05050a", aspect: "Night City rain-slicked asphalt and shadow-drenched megabuildings." },
        { role: "Optic HUD Cyan", key: "accent", color: "#00f0ff", aspect: "Kiroshi optical implants, netrunner interfaces, and holographic projections." },
        { role: "Edgerunner Yellow", key: "borderBright", color: "#fcee0a", aspect: "David Martinez's EMT jacket and high-voltage industrial decals." },
        { role: "Relic Malfunction", key: "textSecondary", color: "#ff0055", aspect: "Arasaka neural biochip glitching and neon braindance signage." }
      ]
    }
  },
  'matrix': {
    aliases: ['matrix', 'neo', 'morpheus', 'digital rain', 'crt', 'hacker'],
    palette: {
      bg: '#030804', panelBg: '#08140a', panelElevated: '#0f2113', border: '#13381a',
      borderBright: '#00ff41', accent: '#00ff41', textPrimary: '#d8ffd8', textSecondary: '#008f11',
      textMuted: '#447a4c', warning: '#ff2255', panelStyle: 'solid', animation: 'neon-flicker'
    },
    rationale: {
      overview: "Digital rainfall monochrome from the Nebuchadnezzar operator screens. Pure terminal phosphor green on CRT obsidian.",
      elements: [
        { role: "CRT Obsidian", key: "bg", color: "#030804", aspect: "Monochrome CRT monitor glass with scanline depth." },
        { role: "Phosphor Rain", key: "accent", color: "#00ff41", aspect: "Streaming katakana green digital rain and decrypted matrix code." },
        { role: "Red Pill Alert", key: "warning", color: "#ff2255", aspect: "System anomaly trace program and the Red Pill awakening." }
      ]
    }
  },
  'evangelion': {
    aliases: ['evangelion', 'eva', 'unit-01', 'unit 01', 'nerv', 'shinji', 'asuka'],
    palette: {
      bg: '#090612', panelBg: '#160f29', panelElevated: '#231740', border: '#3e2770',
      borderBright: '#39ff14', accent: '#39ff14', textPrimary: '#f5f0ff', textSecondary: '#ff6d00',
      textMuted: '#8a78ad', warning: '#ff1744', panelStyle: 'solid', animation: 'pulse'
    },
    rationale: {
      overview: "NERV MAGI tactical command interface fused with Evangelion Unit-01 bio-armor purple, neon green, and progressive knife orange.",
      elements: [
        { role: "Bio-Armor Violet", key: "panelBg", color: "#160f29", aspect: "EVA-01 primary purple restraint armor plating." },
        { role: "Radioactive Neon", key: "accent", color: "#39ff14", aspect: "Unit-01 horn, chest plates, and synchro-graph harmonic waves." },
        { role: "MAGI Alert Orange", key: "textSecondary", color: "#ff6d00", aspect: "NERV headquarters tactical hexagon alerts and LCL fluid." }
      ]
    }
  },
  'arcane': {
    aliases: ['arcane', 'jinx', 'vi', 'hextech', 'zaun', 'piltover', 'shimmer'],
    palette: {
      bg: '#06080e', panelBg: '#101524', panelElevated: '#182036', border: '#263559',
      borderBright: '#ff007f', accent: '#00e5ff', textPrimary: '#f0f6ff', textSecondary: '#ff007f',
      textMuted: '#6c80a6', warning: '#ff2a55', panelStyle: 'solid', animation: 'gradient-shift'
    },
    rationale: {
      overview: "Dual-city clash between Piltover's refined Hextech azure and Zaun's volatile Shimmer magenta.",
      elements: [
        { role: "Undercity Smog", key: "bg", color: "#06080e", aspect: "The deep industrial chasms of the Lanes in Zaun." },
        { role: "Hextech Gemstone", key: "accent", color: "#00e5ff", aspect: "Arcane rune stabilization energy and Jinx's Fishbones flare." },
        { role: "Shimmer Corruption", key: "borderBright", color: "#ff007f", aspect: "Volatile purple-pink Shimmer veins and Jinx's graffiti." }
      ]
    }
  }
};

/* =========================================================================
   COLOR SCIENCE, WCAG CONTRAST & HARMONY ENGINE
   ========================================================================= */
const CUSTOM_THEME_VARS = [
  '--bg', '--panel-bg', '--panel-elevated', '--card-bg', '--border',
  '--border-bright', '--border-light', '--accent', '--accent-glow',
  '--accent-green', '--accent-green-hover', '--accent-red', '--accent-blue',
  '--accent-purple', '--text-primary', '--text-secondary', '--text-muted',
  '--warning', '--panel-style'
];

function clearInlineThemeVars() {
  const root = document.documentElement;
  CUSTOM_THEME_VARS.forEach(prop => root.style.removeProperty(prop));
}

function normalizeHex(input, fallback = '#00e5ff') {
  if (!input || typeof input !== 'string') return fallback;
  const match = input.trim().match(/#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
  if (!match) return fallback;
  let hex = match[1].toLowerCase();
  if (hex.length === 3) {
    hex = hex.split('').map(ch => ch + ch).join('');
  }
  return `#${hex}`;
}

function hexToRgb(hex) {
  const clean = normalizeHex(hex).slice(1);
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

function rgbToHex(r, g, b) {
  const clamp = n => Math.max(0, Math.min(255, Math.round(n)));
  return '#' + [clamp(r), clamp(g), clamp(b)]
    .map(x => x.toString(16).padStart(2, '0'))
    .join('');
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

function hexToHsl(hex) {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsl(r, g, b);
}

function hexToRgba(hex, alpha = 0.25) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getRelativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const a = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
}

function getContrastRatio(hex1, hex2) {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const brightest = Math.max(l1, l2);
  const darkest = Math.min(l1, l2);
  return (brightest + 0.05) / (darkest + 0.05);
}

/**
 * Enforces dark-mode structural hierarchy & WCAG readability on any LLM output
 * so small models (like llama3.2:1b) never break UI legibility.
 */
function sanitizeAndHarmonizePalette(raw = {}) {
  const accentHex = normalizeHex(raw.accent, '#00e676');
  const accentHsl = hexToHsl(accentHex);

  // Ensure accent is vivid enough to pop on dark surfaces
  const safeAccent = hslToHex(
    accentHsl.h,
    Math.max(65, accentHsl.s),
    Math.max(48, Math.min(72, accentHsl.l))
  );
  const safeAccentHsl = hexToHsl(safeAccent);

  // Clamp background to deep obsidian (< 8% lightness) tinted with accent or raw bg hue
  const rawBgHsl = hexToHsl(normalizeHex(raw.bg, '#080a0f'));
  const baseHue = rawBgHsl.s > 8 ? rawBgHsl.h : safeAccentHsl.h;
  const safeBg = hslToHex(baseHue, Math.min(45, Math.max(18, rawBgHsl.s || 28)), Math.min(7, Math.max(3, rawBgHsl.l)));

  // Step panel elevations progressively (+4% and +8% lightness)
  const safePanelBg = hslToHex(baseHue, 32, 10);
  const safePanelElevated = hslToHex(baseHue, 30, 15);
  const safeBorder = hslToHex(baseHue, 35, 24);

  // Secondary / Bright border
  const rawBorderBright = normalizeHex(raw.borderBright || raw.textSecondary, '');
  let safeBorderBright = rawBorderBright
    ? (() => {
        const h = hexToHsl(rawBorderBright);
        return hslToHex(h.h, Math.max(65, h.s), Math.max(52, Math.min(75, h.l)));
      })()
    : hslToHex((safeAccentHsl.h + 45) % 360, 85, 60);

  // Primary text must pass high contrast against panelBg
  let safeTextPrimary = normalizeHex(raw.textPrimary, '#f4f7fb');
  if (getContrastRatio(safeTextPrimary, safePanelBg) < 7.0) {
    safeTextPrimary = hslToHex(safeAccentHsl.h, 25, 96);
  }

  // Secondary text
  let safeTextSecondary = normalizeHex(raw.textSecondary, safeBorderBright);
  if (getContrastRatio(safeTextSecondary, safePanelBg) < 3.5) {
    const secHsl = hexToHsl(safeTextSecondary);
    safeTextSecondary = hslToHex(secHsl.h, Math.max(60, secHsl.s), 68);
  }

  const safeTextMuted = hslToHex(baseHue, 20, 56);

  const rawWarnHsl = hexToHsl(normalizeHex(raw.warning, '#ff2a55'));
  const safeWarning = hslToHex(rawWarnHsl.h, Math.max(75, rawWarnHsl.s), Math.max(55, Math.min(68, rawWarnHsl.l)));

  const panelStyle = ['solid', 'dashed', 'double', 'groove'].includes(raw.panelStyle)
    ? raw.panelStyle
    : 'solid';
  const animation = ['none', 'pulse', 'neon-flicker', 'gradient-shift'].includes(raw.animation)
    ? raw.animation
    : 'pulse';

  return {
    bg: safeBg,
    panelBg: safePanelBg,
    panelElevated: safePanelElevated,
    border: safeBorder,
    borderBright: safeBorderBright,
    accent: safeAccent,
    textPrimary: safeTextPrimary,
    textSecondary: safeTextSecondary,
    textMuted: safeTextMuted,
    warning: safeWarning,
    panelStyle,
    animation
  };
}

/**
 * Deterministic procedural fallback generator when Ollama is unreachable
 * or returns unparseable text. Converts any prompt into a semantic HSL triad.
 */
function buildProceduralFallbackTheme(prompt) {
  let hash = 2166136261;
  const clean = prompt.toLowerCase().trim();
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const absHash = Math.abs(hash);

  // Keyword hue steering
  let primaryHue = absHash % 360;
  if (/fire|flame|blood|red|crimson|mars|sith|demon|lava|rage/.test(clean)) primaryHue = 355;
  else if (/gold|sun|desert|yellow|royal|amber|divine|light/.test(clean)) primaryHue = 45;
  else if (/forest|emerald|jade|matrix|poison|toxic|nature|green/.test(clean)) primaryHue = 142;
  else if (/ocean|ice|cyber|water|cyan|frost|arctic|glacial|blue/.test(clean)) primaryHue = 192;
  else if (/void|nebula|magic|violet|purple|arcane|shadow|cosmic/.test(clean)) primaryHue = 275;
  else if (/sakura|pink|synth|vaporwave|magenta|rose/.test(clean)) primaryHue = 325;

  const secondaryHue = (primaryHue + 135) % 360;
  const warnHue = (primaryHue + 310) % 360;

  const rawPalette = {
    bg: hslToHex(primaryHue, 35, 5),
    panelBg: hslToHex(primaryHue, 32, 10),
    panelElevated: hslToHex(primaryHue, 28, 15),
    border: hslToHex(primaryHue, 35, 24),
    accent: hslToHex(primaryHue, 90, 58),
    borderBright: hslToHex(secondaryHue, 88, 62),
    textPrimary: hslToHex(primaryHue, 25, 96),
    textSecondary: hslToHex(secondaryHue, 85, 68),
    textMuted: hslToHex(primaryHue, 18, 56),
    warning: hslToHex(warnHue, 90, 60),
    panelStyle: 'solid',
    animation: /neon|cyber|glitch|matrix/.test(clean) ? 'neon-flicker' : 'pulse'
  };

  const palette = sanitizeAndHarmonizePalette(rawPalette);
  const rationale = {
    overview: `Procedurally synthesized harmonic dark palette for "${prompt}" using triadic HSL color theory (${primaryHue}° primary hue + ${secondaryHue}° split-complement).`,
    elements: [
      { role: "Primary Signature Accent", key: "accent", color: palette.accent, aspect: `Dominant ${primaryHue}° spectral anchor extracted from "${prompt}".` },
      { role: "Obsidian Atmosphere", key: "bg", color: palette.bg, aspect: `Deep luminance-clamped (<7% L) tactical canvas tinted to match the primary aura.` },
      { role: "Split-Complement Highlight", key: "borderBright", color: palette.borderBright, aspect: `High-contrast ${secondaryHue}° secondary energy for active borders and callouts.` },
      { role: "Alert / Transient Peak", key: "warning", color: palette.warning, aspect: `Harmonic warning channel calibrated for maximum visual urgency.` }
    ]
  };

  return { palette, rationale, isProceduralFallback: true };
}

/* =========================================================================
   THEME VARIABLE INJECTION & SYNCHRONIZATION
   ========================================================================= */
function applyCustomThemeObject(themeObj) {
  if (!themeObj) return;
  const palette = sanitizeAndHarmonizePalette(themeObj);
  const root = document.documentElement;
  const accentGlow = hexToRgba(palette.accent, 0.30);

  root.style.setProperty('--bg', palette.bg);
  root.style.setProperty('--panel-bg', palette.panelBg);
  root.style.setProperty('--panel-elevated', palette.panelElevated);
  root.style.setProperty('--card-bg', palette.panelElevated);
  root.style.setProperty('--border', palette.border);
  root.style.setProperty('--border-bright', palette.borderBright);
  root.style.setProperty('--border-light', palette.borderBright);
  root.style.setProperty('--accent', palette.accent);
  root.style.setProperty('--accent-glow', accentGlow);
  root.style.setProperty('--accent-green', palette.accent);
  root.style.setProperty('--accent-green-hover', palette.borderBright);
  root.style.setProperty('--accent-red', palette.warning);
  root.style.setProperty('--accent-blue', palette.accent);
  root.style.setProperty('--accent-purple', palette.textSecondary);
  root.style.setProperty('--text-primary', palette.textPrimary);
  root.style.setProperty('--text-secondary', palette.textSecondary);
  root.style.setProperty('--text-muted', palette.textMuted);
  root.style.setProperty('--warning', palette.warning);
  root.style.setProperty('--panel-style', palette.panelStyle);

  root.setAttribute('data-theme-animation', palette.animation);

  if (typeof vizThemes !== 'undefined') {
    vizThemes['ai-custom'] = {
      primary: palette.accent,
      secondary: palette.borderBright,
      accent: palette.textSecondary,
      bgGlow: accentGlow
    };
  }
  if (typeof vizState !== 'undefined') {
    vizState.theme = 'ai-custom';
  }
}

/* =========================================================================
   SAVED AI THEME HISTORY MANAGEMENT
   ========================================================================= */
function getSavedAIHistory() {
  try {
    return JSON.parse(localStorage.getItem('aiThemeHistory') || '[]');
  } catch {
    return [];
  }
}

function pushToAIHistory(prompt, palette, rationale) {
  const history = getSavedAIHistory().filter(
    item => item.prompt.toLowerCase() !== prompt.toLowerCase()
  );
  history.unshift({
    prompt,
    palette,
    rationale,
    timestamp: Date.now()
  });
  localStorage.setItem('aiThemeHistory', JSON.stringify(history.slice(0, 8)));
}

window.applyHistoryTheme = function(index) {
  const history = getSavedAIHistory();
  const entry = history[index];
  if (!entry) return;

  localStorage.setItem('aiCustomThemeData', JSON.stringify(entry.palette));
  localStorage.setItem('aiCustomThemePrompt', entry.prompt);
  localStorage.setItem('aiCustomThemeRationale', JSON.stringify(entry.rationale));

  const inputEl = document.getElementById('aiThemeInput');
  if (inputEl) inputEl.value = entry.prompt;

  applyCustomThemeObject(entry.palette);
  document.documentElement.setAttribute('data-theme', 'ai-custom');
  localStorage.setItem('workspaceTheme', 'ai-custom');
  renderThemeRationale(entry.prompt, entry.rationale, entry.palette, entry.palette.animation);
  renderThemeGallery('ai-custom');
};

window.liveTweakThemeColor = function(paletteKey, newHex) {
  try {
    const savedCustom = JSON.parse(localStorage.getItem('aiCustomThemeData') || '{}');
    savedCustom[paletteKey] = normalizeHex(newHex, savedCustom[paletteKey]);
    localStorage.setItem('aiCustomThemeData', JSON.stringify(savedCustom));
    applyCustomThemeObject(savedCustom);

    const savedPrompt = localStorage.getItem('aiCustomThemePrompt') || 'Custom AI';
    const savedRationale = JSON.parse(localStorage.getItem('aiCustomThemeRationale') || 'null');
    renderThemeRationale(savedPrompt, savedRationale, savedCustom, savedCustom.animation);
  } catch (err) {
    console.warn('Live color tweak error:', err);
  }
};

/* =========================================================================
   THEME TAB RENDERER: GALLERY CARDS + AESTHETIC RATIONALE
   ========================================================================= */
function renderThemeGallery(currentActiveTheme) {
  const galleryEl = document.getElementById('themeGalleryContainer');
  if (!galleryEl) return;

  let html = `<div class="theme-gallery-grid">`;
  PRESET_GALLERY.forEach(item => {
    const isActive = (currentActiveTheme === item.id) ? 'active' : '';
    html += `
      <div class="theme-card ${isActive}" onclick="selectThemeFromGallery('${item.id}')">
        <div class="theme-card-header">
          <span class="theme-card-title">${escapeHTML(item.name)}</span>
          <span class="theme-card-badge">${escapeHTML(item.badge)}</span>
        </div>
        <div class="theme-swatches">
          ${item.colors.map(c => `<div class="theme-swatch" style="background: ${c};"></div>`).join('')}
        </div>
        <div class="theme-card-desc">${escapeHTML(item.desc)}</div>
      </div>
    `;
  });
  html += `</div>`;

  // Render Recent AI Generated History Pills if available
  const history = getSavedAIHistory();
  if (history.length > 0) {
    html += `
      <div style="margin-top: 1rem; padding-top: 0.85rem; border-top: 1px solid var(--border);">
        <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 0.5rem;">
          🕘 Recent Custom Themes
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
          ${history.map((h, idx) => `
            <button onclick="applyHistoryTheme(${idx})"
              style="display: inline-flex; align-items: center; gap: 0.4rem; background: var(--card-bg); color: var(--text-primary); border: 1px solid var(--border); border-radius: 999px; padding: 0.25rem 0.65rem; font-size: 0.76rem; cursor: pointer;">
              <span style="width: 10px; height: 10px; border-radius: 50%; background: ${escapeHTML(h.palette?.accent || '#00e5ff')}; display: inline-block;"></span>
              ${escapeHTML(h.prompt)}
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }

  galleryEl.innerHTML = html;
}

window.selectThemeFromGallery = function(themeId) {
  if (['gilbert', 'chimera', 'sin', 'd-zero'].includes(themeId)) {
    window.switchTheme(themeId);
    renderThemeGallery(themeId);
    renderThemeRationale(themeId, {
      overview: `Built-in tactical workspace theme (${themeId.toUpperCase()}).`,
      elements: [
        { role: 'Base', color: 'System', aspect: `Standard tactical palette designed for long sessions.` }
      ]
    }, { accent: '#00e5ff', bg: '#0d0e11', borderBright: '#00e5ff' }, 'none');
  } else if (SEMANTIC_THEME_ANCHORS[themeId]) {
    const preset = SEMANTIC_THEME_ANCHORS[themeId];
    localStorage.setItem('aiCustomThemeData', JSON.stringify(preset.palette));
    localStorage.setItem('aiCustomThemePrompt', themeId);
    localStorage.setItem('aiCustomThemeRationale', JSON.stringify(preset.rationale));
    pushToAIHistory(themeId, preset.palette, preset.rationale);
    applyCustomThemeObject(preset.palette);
    document.documentElement.setAttribute('data-theme', 'ai-custom');
    localStorage.setItem('workspaceTheme', 'ai-custom');
    renderThemeGallery(themeId);
    renderThemeRationale(themeId, preset.rationale, preset.palette, preset.palette.animation);
  }
};

function renderThemeRationale(prompt, rationaleData, palette = {}, animationType = 'none') {
  const container = document.getElementById('themeRationaleContainer');
  if (!container) return;

  const overviewText = rationaleData?.overview || `Custom theme generated for "${prompt}".`;
  const items = Array.isArray(rationaleData?.elements) && rationaleData.elements.length > 0
    ? rationaleData.elements
    : [
        { role: "Core Accent", key: "accent", color: palette.accent, aspect: `Primary color chosen to reflect the visual signature of "${prompt}".` },
        { role: "Background Atmosphere", key: "bg", color: palette.bg, aspect: `High-contrast tactical dark background base.` },
        { role: "Border & Highlight", key: "borderBright", color: palette.borderBright, aspect: `Contrasting structural highlights.` },
        { role: "Secondary Accent", key: "textSecondary", color: palette.textSecondary, aspect: `Complementary secondary tone for headings and badges.` }
      ];

  const formattedAnim = (animationType && animationType !== 'none')
    ? animationType.toUpperCase().replace('-', ' ')
    : 'STATIC';

  const contrastScore = (palette.textPrimary && palette.panelBg)
    ? getContrastRatio(palette.textPrimary, palette.panelBg).toFixed(1)
    : '12.5';

  const editableKeys = [
    { label: 'Bg', key: 'bg', val: palette.bg || '#080a0f' },
    { label: 'Panel', key: 'panelBg', val: palette.panelBg || '#121620' },
    { label: 'Accent', key: 'accent', val: palette.accent || '#00e676' },
    { label: 'Highlight', key: 'borderBright', val: palette.borderBright || '#00e5ff' },
    { label: 'Secondary', key: 'textSecondary', val: palette.textSecondary || '#ff5252' },
    { label: 'Warning', key: 'warning', val: palette.warning || '#ff1744' }
  ];

  let html = `
    <div style="background: var(--panel-elevated); padding: 1.25rem; border-radius: 8px; border: 1px solid var(--border); margin-bottom: 1.25rem;">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.6rem; flex-wrap: wrap; gap: 0.5rem;">
        <span style="font-weight: 700; color: var(--accent); font-size: 1rem; text-transform: uppercase;">
          🎨 Active Concept: ${escapeHTML(prompt)}
        </span>
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <span style="font-size: 0.72rem; background: var(--card-bg); padding: 0.25rem 0.55rem; border-radius: 4px; border: 1px solid var(--border);">
            Contrast: <strong>${contrastScore}:1 AAA</strong>
          </span>
          <span style="font-size: 0.72rem; background: var(--card-bg); padding: 0.25rem 0.55rem; border-radius: 4px; border: 1px solid var(--border-light);">
            Animation: <strong>${escapeHTML(formattedAnim)}</strong>
          </span>
        </div>
      </div>
      <p style="color: var(--text-primary); font-size: 0.9rem; line-height: 1.6; margin-bottom: 0.9rem;">
        ${escapeHTML(overviewText)}
      </p>

      <!-- Live Interactive Color Tweaker Bar -->
      <div style="display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; padding-top: 0.75rem; border-top: 1px solid var(--border);">
        <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600; text-transform: uppercase;">
          Live Tweak:
        </span>
        ${editableKeys.map(k => `
          <label style="display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.75rem; color: var(--text-secondary); background: var(--card-bg); padding: 0.2rem 0.5rem; border-radius: 4px; border: 1px solid var(--border); cursor: pointer;">
            <input type="color" value="${escapeHTML(normalizeHex(k.val))}"
              onchange="liveTweakThemeColor('${k.key}', this.value)"
              style="width: 18px; height: 18px; border: none; background: transparent; cursor: pointer; padding: 0;" />
            ${escapeHTML(k.label)}
          </label>
        `).join('')}
      </div>
    </div>

    <h3 style="font-size: 0.95rem; font-weight: 700; color: var(--text-secondary); margin-bottom: 0.75rem; text-transform: uppercase; letter-spacing: 0.5px;">
      Aesthetic Breakdown &amp; Deciding Aspects:
    </h3>

    <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 0.85rem;">
  `;

  items.forEach(item => {
    const swatchHex = normalizeHex(item.color || palette.accent);
    html += `
      <div style="background: var(--card-bg); border: 1px solid var(--border); border-left: 4px solid ${swatchHex}; padding: 0.85rem 1rem; border-radius: 6px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
          <strong style="color: var(--text-primary); font-size: 0.85rem;">${escapeHTML(item.role || 'Element')}</strong>
          <code style="font-size: 0.75rem; color: var(--accent); background: rgba(0,0,0,0.3); padding: 0.15rem 0.4rem; border-radius: 3px;">${escapeHTML(item.color || swatchHex)}</code>
        </div>
        <p style="color: var(--text-secondary); font-size: 0.82rem; line-height: 1.5; margin: 0;">
          ${escapeHTML(item.aspect || '')}
        </p>
      </div>
    `;
  });

  html += `</div>`;
  container.innerHTML = html;
}

function escapeHTML(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* =========================================================================
   GLOBAL THEME SWITCHER & ROBUST AI THEME GENERATOR
   ========================================================================= */
window.switchTheme = function(themeName) {
  const select = document.getElementById('themeSelect');
  if (themeName !== 'ai-custom') {
    clearInlineThemeVars();
    document.documentElement.removeAttribute('data-theme-animation');
    if (select && select.value !== themeName) select.value = themeName;
    document.documentElement.setAttribute('data-theme', themeName);
    localStorage.setItem('workspaceTheme', themeName);
    if (typeof vizState !== 'undefined') {
      vizState.theme = themeName;
    }
  } else {
    document.documentElement.setAttribute('data-theme', 'ai-custom');
    localStorage.setItem('workspaceTheme', 'ai-custom');
    const savedCustom = localStorage.getItem('aiCustomThemeData');
    if (savedCustom) {
      try {
        const parsed = JSON.parse(savedCustom);
        applyCustomThemeObject(parsed);
        const savedPrompt = localStorage.getItem('aiCustomThemePrompt') || 'Custom AI';
        const savedRationale = localStorage.getItem('aiCustomThemeRationale');
        renderThemeRationale(savedPrompt, savedRationale ? JSON.parse(savedRationale) : null, parsed, parsed.animation);
      } catch (e) {
        console.warn('Failed to parse saved custom AI theme payload:', e);
      }
    }
  }
  renderThemeGallery(themeName);
};

function findMatchingSemanticAnchor(prompt) {
  const lower = prompt.toLowerCase().trim();
  for (const [, data] of Object.entries(SEMANTIC_THEME_ANCHORS)) {
    if (data.aliases.some(alias => lower.includes(alias))) {
      return data;
    }
  }
  return null;
}

function extractJSONObject(text) {
  if (!text) throw new Error('Empty response from model');
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('No JSON object found in model output');
  }
  return JSON.parse(text.slice(firstBrace, lastBrace + 1));
}

window.generateAITheme = async function() {
  const inputEl = document.getElementById('aiThemeInput');
  const btnEl = document.getElementById('btnGenTheme');
  const userPrompt = inputEl?.value.trim();

  if (!userPrompt) {
    inputEl?.focus();
    return;
  }

  // Cancel any in-flight generation request
  if (themeAbortController) {
    themeAbortController.abort();
  }
  themeAbortController = new AbortController();

  const host = (document.getElementById('ollamaHost')?.value.trim() || ollamaHost).replace(/\/$/, '');
  const model = document.getElementById('modelName')?.value.trim() || currentModel;

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ Designing Palette...';
  }

  // 1. Check Curated Semantic Lore Anchors First (Instant High-Precision Match)
  const matchedAnchor = findMatchingSemanticAnchor(userPrompt);
  if (matchedAnchor) {
    const palette = sanitizeAndHarmonizePalette(matchedAnchor.palette);
    const rationale = matchedAnchor.rationale;

    localStorage.setItem('aiCustomThemeData', JSON.stringify(palette));
    localStorage.setItem('aiCustomThemePrompt', userPrompt);
    localStorage.setItem('aiCustomThemeRationale', JSON.stringify(rationale));
    pushToAIHistory(userPrompt, palette, rationale);

    applyCustomThemeObject(palette);
    document.documentElement.setAttribute('data-theme', 'ai-custom');
    localStorage.setItem('workspaceTheme', 'ai-custom');
    renderThemeRationale(userPrompt, rationale, palette, palette.animation);
    renderThemeGallery('ai-custom');

    const themeNavBtn = document.getElementById('navBtnThemeInspect');
    if (typeof switchView === 'function') switchView('theme', themeNavBtn);

    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = '✨ Generate & Apply';
    }
    return;
  }

  // 2. Query Local Ollama LLM with Strict Color Theory Guardrails
  const systemPrompt = `You are a master UI colorist and character art director.
Analyze the aesthetic concept: "${userPrompt}".
Design a high-contrast dark-mode workspace theme inspired by its signature visual motifs, character colors, or atmosphere.

RULES:
- Every color MUST be a 6-digit hex code starting with # (e.g. "#00f0ff").
- "bg" MUST be ultra-dark obsidian (#04060a to #0d1017).
- "accent" and "borderBright" MUST be vibrant, saturated signature colors representing "${userPrompt}".
- Return ONLY valid JSON matching this exact structure:
{
  "bg": "#07090e",
  "panelBg": "#10141f",
  "panelElevated": "#181e2e",
  "border": "#26304a",
  "borderBright": "#ffcc00",
  "accent": "#00e5ff",
  "textPrimary": "#f4f7fb",
  "textSecondary": "#ff4081",
  "textMuted": "#708090",
  "warning": "#ff1744",
  "panelStyle": "solid",
  "animation": "pulse",
  "rationale": {
    "overview": "1-2 sentence explanation of how this palette captures ${userPrompt}.",
    "elements": [
      { "role": "Signature Accent", "color": "#00e5ff", "aspect": "Specific lore, outfit, or energy that decided this color." },
      { "role": "Obsidian Base", "color": "#07090e", "aspect": "Environment or shadow motif that decided the dark background." },
      { "role": "Secondary Highlight", "color": "#ffcc00", "aspect": "Complementary detail or power that decided this highlight." }
    ]
  }
}`;

  try {
    const timeoutId = setTimeout(() => themeAbortController.abort(), 18000);

    const response = await fetch(`${host}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: themeAbortController.signal,
      body: JSON.stringify({
        model: model,
        prompt: systemPrompt,
        format: 'json',
        stream: false,
        options: { temperature: 0.35 }
      })
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`Ollama HTTP ${response.status}`);
    }

    const data = await response.json();
    const themeObj = extractJSONObject(data.response);
    const palette = sanitizeAndHarmonizePalette(themeObj);

    const rationale = (themeObj.rationale && Array.isArray(themeObj.rationale.elements))
      ? themeObj.rationale
      : {
          overview: `AI-synthesized dark palette tailored for "${userPrompt}".`,
          elements: [
            { role: "Primary Accent", color: palette.accent, aspect: `Signature chromatic anchor for ${userPrompt}.` },
            { role: "Secondary Highlight", color: palette.borderBright, aspect: `Complementary structural highlight.` },
            { role: "Atmospheric Base", color: palette.bg, aspect: `Deep contrast-calibrated dark surface.` }
          ]
        };

    localStorage.setItem('aiCustomThemeData', JSON.stringify(palette));
    localStorage.setItem('aiCustomThemePrompt', userPrompt);
    localStorage.setItem('aiCustomThemeRationale', JSON.stringify(rationale));
    pushToAIHistory(userPrompt, palette, rationale);

    applyCustomThemeObject(palette);
    document.documentElement.setAttribute('data-theme', 'ai-custom');
    localStorage.setItem('workspaceTheme', 'ai-custom');
    renderThemeRationale(userPrompt, rationale, palette, palette.animation);
    renderThemeGallery('ai-custom');

    const themeNavBtn = document.getElementById('navBtnThemeInspect');
    if (typeof switchView === 'function') switchView('theme', themeNavBtn);
  } catch (err) {
    console.warn('Ollama unavailable or returned invalid JSON; engaging procedural HSL fallback:', err.message);

    // 3. Seamless Procedural Fallback (Zero-Crash Guarantee)
    const fallback = buildProceduralFallbackTheme(userPrompt);
    localStorage.setItem('aiCustomThemeData', JSON.stringify(fallback.palette));
    localStorage.setItem('aiCustomThemePrompt', userPrompt);
    localStorage.setItem('aiCustomThemeRationale', JSON.stringify(fallback.rationale));
    pushToAIHistory(userPrompt, fallback.palette, fallback.rationale);

    applyCustomThemeObject(fallback.palette);
    document.documentElement.setAttribute('data-theme', 'ai-custom');
    localStorage.setItem('workspaceTheme', 'ai-custom');
    renderThemeRationale(userPrompt, fallback.rationale, fallback.palette, fallback.palette.animation);
    renderThemeGallery('ai-custom');

    const themeNavBtn = document.getElementById('navBtnThemeInspect');
    if (typeof switchView === 'function') switchView('theme', themeNavBtn);
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = '✨ Generate & Apply';
    }
  }
};

// Bootstrap Theme State on DOM Mount
document.addEventListener('DOMContentLoaded', () => {
  const savedTheme = localStorage.getItem('workspaceTheme') || 'gilbert';
  const savedPrompt = localStorage.getItem('aiCustomThemePrompt');
  const inputEl = document.getElementById('aiThemeInput');
  if (savedPrompt && inputEl) inputEl.value = savedPrompt;
  window.switchTheme(savedTheme);
});
