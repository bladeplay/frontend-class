/* =========================================================================
   MODULE 4: 10/10 ZERO-LATENCY VOICE ENGINE & AI QUEUE (js/audio/speech.js)
   ========================================================================= */

let restartDebounceTimer = null, pausePolishTimer = null;
let currentChunkSpan = null, currentChunkRawText = '';
let sessionStartTime = 0, sessionWordCount = 0;

// Single-flight queue prevents overlapping Ollama requests from spiking CPU
const polishQueue = [];
let isPolishingQueue = false;

// 0.01ms Local CPU Pre-Pass for COA, Math & Voice Macros
const VOICE_MACROS = {
  'new line': '\n', 'next line': '\n', 'new paragraph': '\n\n', 'bullet point': '\n• ',
  'open bracket': '[', 'close bracket': ']', 'plus or minus': '±', 'approximately equal': '≈',
  'not equal': '≠', 'less than or equal': '≤', 'greater than or equal': '≥', 'square root': '√',
  'infinity': '∞', 'integral': '∫', 'summation': '∑', 'sigma': '∑', 'delta': 'Δ',
  'partial derivative': '∂', 'nabla': '∇', 'pi': 'π', 'theta': 'θ', 'lambda': 'λ',
  'omega': 'ω', 'alpha': 'α', 'beta': 'β', 'gamma': 'γ', 'implies': '⟹', 'therefore': '∴',
  'set associative': 'set-associative', 'direct mapped': 'direct-mapped', 'tag ram': 'tag RAM',
  'cash hit': 'cache hit', 'cash miss': 'cache miss', 'cash mapping': 'cache mapping',
  'booths algorithm': "Booth's algorithm", 'toes complement': "2's complement"
};

function processVoiceMacros(rawText) {
  let text = rawText, lower = text.trim().toLowerCase();

  if (lower.endsWith('stop listening') || lower.endsWith('stop dictation')) {
    text = text.replace(/\b(stop listening|stop dictation)\s*$/i, '');
    setTimeout(stopDictation, 0);
  }
  if (/\b(scratch that|delete that|clear last)\b/i.test(lower)) {
    currentChunkSpan?.parentNode?.removeChild(currentChunkSpan);
    currentChunkSpan = null; currentChunkRawText = '';
    flashHUDMessage('⏪ Scratched last phrase');
    return '';
  }
  for (const [phrase, symbol] of Object.entries(VOICE_MACROS)) {
    text = text.replace(new RegExp(`\\b${phrase}\\b`, 'gi'), symbol);
  }
  return text;
}

// -------------------------------------------------------------------------
// 1. INSTANTANEOUS LIFECYCLE & HARDWARE TEARDOWN
// -------------------------------------------------------------------------

function toggleDictation() {
  !isDictating ? startDictation() : stopDictation();
}

async function startDictation() {
  const SpeechCtrl = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechCtrl) return alert('Browser SpeechRecognition API unavailable.');

  try {
    isDictating = true;
    sessionStartTime = Date.now();
    sessionWordCount = 0;
    currentChunkSpan = null;
    currentChunkRawText = '';
    clearTimeout(restartDebounceTimer);
    clearTimeout(pausePolishTimer);

    DOM.btnMic?.classList.add('recording');
    if (DOM.micIcon) DOM.micIcon.textContent = '⏹';
    if (DOM.micText) DOM.micText.textContent = 'Stop Dictate';
    DOM.dictationStatus?.classList.add('active');
    updateTelemetryHUD('', 0.96);

    await startVisualizerEngine();
    if (isDictating) initAndStartRecognizer(); // Guard in case user clicked Stop during mic init
  } catch (err) {
    stopDictation();
  }
}

/**
 * 10/10 INSTANT DISCONNECT: Tears down hardware, visualizer, and UI in 0ms
 * on Line 1 before queueing any final background AI polish.
 */
function stopDictation() {
  // 1. Immediate state & timer lockdown
  isDictating = false;
  clearTimeout(restartDebounceTimer);
  clearTimeout(pausePolishTimer);
  clearInterimPreview();

  // 2. Immediate hardware socket kill-switch
  if (speechRecognizer) {
    speechRecognizer.onstart = speechRecognizer.onend = speechRecognizer.onerror = speechRecognizer.onresult = null;
    try { speechRecognizer.abort(); } catch (e) {}
    speechRecognizer = null;
  }

  // 3. Immediate UI shutdown (visualizer keeps running independently)
  stopDictationUI();

  // 4. Non-blocking background handoff for the final spoken chunk
  if (currentChunkRawText.trim() && DOM.aiVoiceFormat?.checked) {
    enqueueChunkForPolish(currentChunkSpan, currentChunkRawText.trim());
  }
  currentChunkSpan = null;
  currentChunkRawText = '';
}

function stopDictationUI() {
  DOM.btnMic?.classList.remove('recording');
  if (DOM.micIcon) DOM.micIcon.textContent = '🎤';
  if (DOM.micText) DOM.micText.textContent = 'Dictate';
  DOM.dictationStatus?.classList.remove('active');
  if (DOM.dictationConfidence) DOM.dictationConfidence.textContent = '';
}

function initAndStartRecognizer() {
  const SpeechCtrl = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechCtrl || !isDictating) return;

  speechRecognizer = new SpeechCtrl();
  speechRecognizer.continuous = true;
  speechRecognizer.interimResults = true;
  speechRecognizer.lang = 'en-US';

  speechRecognizer.onstart = () => {
    if (isDictating && DOM.dictationStatusMsg) {
      DOM.dictationStatusMsg.textContent = 'Listening... Zero-lag dictation active.';
    }
  };

  speechRecognizer.onresult = (event) => {
    if (!isDictating) return;
    let interim = '', final = '', conf = 0.96;

    for (let i = event.resultIndex; i < event.results.length; ++i) {
      const res = event.results[i][0];
      if (res.confidence) conf = res.confidence;
      event.results[i].isFinal ? final += res.transcript + ' ' : interim += res.transcript;
    }

    clearTimeout(pausePolishTimer);

    if (final) {
      clearInterimPreview();
      const proc = processVoiceMacros(final);
      if (proc) {
        appendFinalizedToChunk(proc);
        sessionWordCount += proc.trim().split(/\s+/).filter(Boolean).length;
      }
    }

    // Render live preview via CSS attribute (Zero DOM node creation/deletion)
    setInterimPreview(interim);

    // Queue micro-chunk on natural 1.8s speech pause
    if (DOM.aiVoiceFormat?.checked && currentChunkRawText.trim().split(/\s+/).length >= 5) {
      pausePolishTimer = setTimeout(() => {
        if (currentChunkSpan && currentChunkRawText.trim()) {
          enqueueChunkForPolish(currentChunkSpan, currentChunkRawText.trim());
          currentChunkSpan = null;
          currentChunkRawText = '';
        }
      }, 1800);
    }

    updateTelemetryHUD(interim, conf);
  };

  speechRecognizer.onerror = (e) => {
    if (!isDictating) return;
    if (['not-allowed', 'service-not-allowed'].includes(e.error)) {
      alert('Microphone access denied.');
      stopDictation();
      return;
    }
    safelyRestartDictation();
  };

  speechRecognizer.onend = () => {
    if (isDictating) safelyRestartDictation();
  };

  try { speechRecognizer.start(); } catch (e) {}
}

function safelyRestartDictation() {
  if (!isDictating) return;
  clearTimeout(restartDebounceTimer);
  restartDebounceTimer = setTimeout(() => {
    if (!isDictating) return;
    if (speechRecognizer) {
      speechRecognizer.onend = speechRecognizer.onerror = speechRecognizer.onresult = null;
      try { speechRecognizer.abort(); } catch (e) {}
      speechRecognizer = null;
    }
    initAndStartRecognizer();
  }, 220);
}

// -------------------------------------------------------------------------
// 2. ZERO-CORRUPTION DOM INSERTION (PSEUDO-ELEMENT PREVIEW)
// -------------------------------------------------------------------------

function ensureActiveChunkSpan() {
  if (!DOM.editor) return null;
  if (!currentChunkSpan || !DOM.editor.contains(currentChunkSpan)) {
    currentChunkSpan = document.createElement('span');
    currentChunkSpan.className = 'voice-chunk-active';
    currentChunkSpan.style.transition = 'background-color 0.35s ease';

    DOM.editor.focus();
    const sel = window.getSelection();
    if (savedRange && DOM.editor.contains(savedRange.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRange);
    } else {
      const r = document.createRange();
      r.selectNodeContents(DOM.editor);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }

    if (sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.collapse(false);
      range.insertNode(currentChunkSpan);
    } else {
      DOM.editor.appendChild(currentChunkSpan);
    }
  }
  return currentChunkSpan;
}

function appendFinalizedToChunk(text) {
  const span = ensureActiveChunkSpan();
  if (!span) return;

  span.textContent += text;
  currentChunkRawText += text;

  // Anchor caret cleanly outside the span to prevent any style inheritance
  const range = document.createRange();
  const sel = window.getSelection();
  range.setStartAfter(span);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  savedRange = range.cloneRange();

  updateWordCount();
}

function setInterimPreview(text) {
  if (!text) return clearInterimPreview();
  const span = ensureActiveChunkSpan();
  if (span) span.setAttribute('data-interim', text);
}

function clearInterimPreview() {
  if (currentChunkSpan) currentChunkSpan.removeAttribute('data-interim');
}

function updateTelemetryHUD(interim, conf) {
  if (!DOM.dictationConfidence) return;
  const elapsed = Math.max(0.1, (Date.now() - sessionStartTime) / 60000);
  DOM.dictationConfidence.textContent = `${Math.round(conf * 100)}% ACC | ${Math.round(sessionWordCount / elapsed)} WPM${interim ? ` // "${interim.slice(-28)}"` : ''}`;
}

function flashHUDMessage(msg) {
  if (!DOM.dictationStatusMsg) return;
  const prev = DOM.dictationStatusMsg.textContent;
  DOM.dictationStatusMsg.textContent = msg;
  setTimeout(() => { if (isDictating && DOM.dictationStatusMsg) DOM.dictationStatusMsg.textContent = prev; }, 1500);
}

// -------------------------------------------------------------------------
// 3. SINGLE-FLIGHT LOW-CPU OLLAMA MICRO-CHUNK QUEUE
// -------------------------------------------------------------------------

function enqueueChunkForPolish(span, rawText) {
  if (!span || !rawText) return;
  span.removeAttribute('data-interim');
  polishQueue.push({ span, rawText });
  if (!isPolishingQueue) processPolishQueue();
}

async function processPolishQueue() {
  if (isPolishingQueue) return;
  isPolishingQueue = true;

  while (polishQueue.length > 0) {
    const { span, rawText } = polishQueue.shift();
    if (!DOM.editor?.contains(span)) continue;

    // Fast 5-second timeout controller so slow/offline Ollama never hogs CPU
    const abortCtrl = new AbortController();
    const timeoutId = setTimeout(() => abortCtrl.abort(), 5000);

    try {
      const maxTokens = Math.min(256, rawText.split(/\s+/).length * 4 + 35);
      const data = await requestOllama('/api/chat', {
        model: currentModel,
        messages: [
          {
            role: 'system',
            content: 'Fix punctuation, capitalization, and COA/DSP terms ("cash"->"cache", "tag ram"->"tag RAM"). Keep exact words. Return JSON: {"segments":[{"text":"...","format":"paragraph"}]}'
          },
          { role: 'user', content: rawText }
        ],
        stream: false,
        format: 'json',
        keep_alive: '10m',
        options: { temperature: 0, num_predict: maxTokens }
      }, abortCtrl.signal);

      const segments = parseFormattedSegments(data?.message?.content);
      if (segments?.length > 0 && DOM.editor?.contains(span)) {
        span.textContent = renderFormattedSegments(segments) + ' ';
        span.style.backgroundColor = 'var(--accent-glow)';
        setTimeout(() => { if (span) span.style.backgroundColor = 'transparent'; }, 550);
        updateWordCount();
      }
    } catch (e) {
      // Silently retain local macro-corrected text if Ollama times out or is offline
    } finally {
      clearTimeout(timeoutId);
    }
  }

  isPolishingQueue = false;
}
