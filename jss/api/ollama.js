/* =========================================================================
   MODULE 2: COMPACT OLLAMA TELEMETRY & CHAT API CLIENT (js/api/ollama.js)
   ========================================================================= */

let uploadedNoteSourceText = '', uploadedNoteFileName = '', noteGenAbortController = null;

function setOllamaStatus(state, detail = '') {
  const labels = { online: 'Ollama Active', starting: 'Starting Ollama...', offline: 'Ollama Offline', error: 'Ollama Error' };
  DOM.aiDot?.classList.remove('online', 'starting', 'error');
  if (state) DOM.aiDot?.classList.add(state);
  if (DOM.aiText) DOM.aiText.textContent = labels[state] || 'Ollama Offline';
  if (DOM.aiDetail) DOM.aiDetail.textContent = detail;
  if (DOM.btnStartOllama) {
    DOM.btnStartOllama.disabled = state === 'starting';
    DOM.btnStartOllama.textContent = state === 'online' ? 'Ollama Running' : state === 'starting' ? 'Starting...' : 'Start Ollama';
  }
}

async function checkAIStatus() {
  const host = ollamaHost.replace(/\/+$/, '');
  setOllamaStatus('starting', 'Checking local server...');
  const ctrl = new AbortController(), tid = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(`${host}/api/version`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json().catch(() => ({}));
    setOllamaStatus('online', data.version ? `Version ${data.version}` : 'Server reachable');
  } catch {
    setOllamaStatus('offline', 'Server is not reachable');
  } finally { clearTimeout(tid); }
}

DOM.btnStartOllama?.addEventListener('click', () => {
  setOllamaStatus('starting', 'Run `ollama serve` in terminal or open start.bat');
  setTimeout(checkAIStatus, 1500);
});

async function requestOllama(path, payload, externalSignal) {
  const ctrl = new AbortController(), tid = setTimeout(() => ctrl.abort(), 900000);
  const onAbort = () => ctrl.abort();
  if (externalSignal) externalSignal.aborted ? ctrl.abort() : externalSignal.addEventListener('abort', onAbort);
  const host = ollamaHost.replace(/\/+$/, '');
  try {
    const res = await fetch(`${host}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: ctrl.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Ollama request failed: ${data?.error || `HTTP ${res.status}`}`);
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('The request was cancelled or timed out.');
    if (err?.name === 'TypeError') throw new Error(`Cannot connect to ${host}. Start Ollama and check host URL.`);
    throw err;
  } finally {
    clearTimeout(tid);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

async function correctSpelling() {
  if (!DOM.editor) return;
  const sel = window.getSelection();
  const hasRange = sel?.rangeCount > 0 && !sel.isCollapsed && DOM.editor.contains(sel.getRangeAt(0).commonAncestorContainer);
  const targetRange = hasRange && sel.toString().trim() ? sel.getRangeAt(0).cloneRange() : null;
  const textToCorrect = targetRange ? targetRange.toString() : DOM.editor.innerText;
  if (!textToCorrect.trim()) return alert('Please enter or highlight text in your notes to correct spelling.');

  const btn = document.getElementById('btnSpellCheck'), orig = btn?.innerHTML || 'Spell Check';
  if (btn) { btn.disabled = true; btn.innerHTML = '⏳ Correcting...'; }
  try {
    const data = await requestOllama('/api/chat', {
      model: currentModel, stream: false, options: { temperature: 0 },
      messages: [
        { role: 'system', content: 'You are a strict spelling correction assistant. Fix ONLY misspelled words and typographical mistakes. Do NOT alter grammar, sentence structure, punctuation, tone, or word choice. Return ONLY the raw corrected text with no extra commentary or markdown backticks.' },
        { role: 'user', content: `Correct only the spelling mistakes in this text and alter absolutely nothing else:\n\n${textToCorrect}` }
      ]
    });
    const corrected = data?.message?.content?.replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/i, '').trim();
    if (!corrected) throw new Error('Received an empty response from Ollama.');
    if (targetRange) { sel.removeAllRanges(); sel.addRange(targetRange); document.execCommand('insertText', false, corrected); }
    else DOM.editor.innerText = corrected;
    updateWordCount();
  } catch (err) { alert(`Spelling correction failed: ${err.message || 'Check Ollama server.'}`); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = orig; } }
}

function appendChatBubble(role, text) {
  const container = document.getElementById('chatMessages');
  if (!container) return null;
  const bubble = document.createElement('div'), sender = document.createElement('div'), content = document.createElement('div');
  bubble.className = `chat-bubble chat-bubble-${role}`;
  sender.className = 'chat-bubble-sender'; sender.textContent = role === 'user' ? 'You' : 'AI Assistant';
  content.className = 'chat-bubble-content'; content.textContent = text;
  bubble.append(sender, content); container.appendChild(bubble); container.scrollTop = container.scrollHeight;
  return bubble;
}

async function sendChatMessage() {
  const input = document.getElementById('chatInput'), msg = input?.value.trim();
  if (!msg) return;
  const btn = document.getElementById('btnSendChat'), container = document.getElementById('chatMessages');
  appendChatBubble('user', msg); input.value = ''; if (btn) btn.disabled = true;

  const messages = [
    { role: 'system', content: 'You are an intelligent, concise, and rigorous academic study tutor. Answer technical queries with clear logic, formulas, and explanations.' },
    ...chatHistory.slice(-8), { role: 'user', content: msg }
  ];
  chatHistory.push({ role: 'user', content: msg });
  const contentDiv = appendChatBubble('ai', 'Thinking...')?.querySelector('.chat-bubble-content');

  try {
    const data = await requestOllama('/api/chat', { model: currentModel, messages, stream: false });
    const reply = data?.message?.content?.trim() || 'No response returned.';
    if (contentDiv) contentDiv.textContent = reply;
    chatHistory.push({ role: 'assistant', content: reply });
  } catch (err) {
    if (contentDiv) { contentDiv.textContent = `Error: ${err.message || 'Could not connect to Ollama.'}`; contentDiv.style.color = 'var(--warning)'; }
  } finally {
    if (btn) btn.disabled = false;
    if (container) container.scrollTop = container.scrollHeight;
  }
}

function handleChatKey(e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChatMessage(); } }

function clearChatHistory() {
  chatHistory = [];
  const container = document.getElementById('chatMessages');
  if (container) container.innerHTML = `<div class="chat-bubble chat-bubble-ai"><div class="chat-bubble-sender">AI Assistant</div><div class="chat-bubble-content">Chat history cleared. How can I help with your studies today?</div></div>`;
}

const cleanMarkdown = (text) => String(text || '').replace(/(\*\*\*|___)(.*?)\1/g, '$2').replace(/(\*\*|__)(.*?)\1/g, '$2').replace(/^#+\s+/gm, '').replace(/`([^`]+)`/g, '$1').replace(/^>\s+/gm, '').trim();

// -------------------------------------------------------------------------
// REVISED WORKBENCH NOTE GENERATION & FILE DROPZONE ACTIONS
// -------------------------------------------------------------------------

function handleNoteFileDrag(e, isOver) {
  e.preventDefault();
  document.getElementById('noteGenDropzone')?.classList.toggle('dragover', isOver);
}

function handleNoteFileDrop(e) {
  e.preventDefault(); handleNoteFileDrag(e, false);
  const file = e.dataTransfer?.files?.[0];
  if (file) readNoteGenSourceFile(file);
}

function handleNoteGenFileUpload(e) {
  const file = e.target.files?.[0];
  if (file) readNoteGenSourceFile(file);
}

function readNoteGenSourceFile(file) {
  const reader = new FileReader();
  reader.onload = (evt) => {
    uploadedNoteSourceText = String(evt.target.result || '').trim();
    uploadedNoteFileName = file.name;
    const badge = document.getElementById('noteGenFileBadge'), dropText = document.getElementById('noteGenDropText'), clearBtn = document.getElementById('btnClearNoteFile');
    if (badge) badge.textContent = `📎 ${file.name} (${uploadedNoteSourceText.length.toLocaleString()} chars)`;
    if (dropText) dropText.innerHTML = `<strong>✅ Loaded: ${file.name}</strong><p style="font-size:0.72rem;color:var(--text-secondary);">File buffered successfully</p>`;
    if (clearBtn) clearBtn.style.display = 'inline-flex';
  };
  reader.readAsText(file);
}

function clearNoteGenFile(e) {
  if (e) e.stopPropagation();
  uploadedNoteSourceText = uploadedNoteFileName = '';
  const input = document.getElementById('noteGenFileInput'), badge = document.getElementById('noteGenFileBadge'), dropText = document.getElementById('noteGenDropText'), clearBtn = document.getElementById('btnClearNoteFile');
  if (input) input.value = '';
  if (badge) badge.textContent = 'No file attached';
  if (dropText) dropText.innerHTML = `<strong>📂 Click or Drag & Drop a Source File</strong><p style="font-size:0.75rem;color:var(--text-muted);margin-top:0.25rem;">Supports .txt, .md, .csv, .json, code files, or transcripts</p>`;
  if (clearBtn) clearBtn.style.display = 'none';
}

async function generateAINotes() {
  const topic = document.getElementById('noteGenTopic')?.value.trim() || '';
  const style = document.getElementById('noteGenStyle')?.value || 'detailed';
  const btn = document.getElementById('btnGenNotes'), cancelBtn = document.getElementById('noteGenCancelBtn'), output = document.getElementById('noteGenOutput');

  if (!topic && !uploadedNoteSourceText) return alert('Please enter instructions/topics or upload a file first.');

  if (btn) { btn.disabled = true; btn.innerText = '⏳ Generating...'; }
  if (cancelBtn) cancelBtn.style.display = 'inline-flex';
  if (output) output.value = 'Synthesizing study notes with local AI...';
  noteGenAbortController = new AbortController();

  const styleMap = {
    detailed: 'comprehensive, structured academic study notes with clear section headings and examples',
    bullet: 'concise, high-yield bullet points and key takeaways',
    exam: 'exam preparation guide focusing on core formulas, definitions, and common pitfalls',
    flashcards: 'active recall Q&A flashcards (Question: ... / Answer: ...)'
  };

  const sourceBlock = uploadedNoteSourceText ? `\n\nSOURCE TEXT CONTENT (${uploadedNoteFileName}):\n"""\n${uploadedNoteSourceText.slice(0, 18000)}\n"""` : '';
  const userPrompt = `Generate ${styleMap[style] || styleMap.detailed}.\n${topic ? `Instructions/Topic: "${topic}"` : 'Structure and synthesize all key concepts.'}\nOutput strictly as clean plain text without markdown asterisks or hashtags.${sourceBlock}`;

  try {
    const data = await requestOllama('/api/chat', {
      model: currentModel, stream: false,
      messages: [
        { role: 'system', content: 'You are an expert academic professor and note synthesizer. Produce clear, accurate, well-organized plain text notes.' },
        { role: 'user', content: userPrompt }
      ]
    }, noteGenAbortController.signal);
    if (output) output.value = cleanMarkdown(data?.message?.content) || 'No content returned.';
  } catch (err) {
    if (output) output.value = noteGenAbortController?.signal.aborted ? 'Generation cancelled.' : `Error: ${err.message}`;
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = '⚡ Generate Notes'; }
    if (cancelBtn) cancelBtn.style.display = 'none';
    noteGenAbortController = null;
  }
}

function cancelNoteGen() { noteGenAbortController?.abort(); }

function sendGeneratedToEditor() {
  const output = document.getElementById('noteGenOutput')?.value.trim();
  if (!output || output.startsWith('Synthesizing') || output.startsWith('Error:')) return alert('No notes available to insert.');
  const navNotesBtn = document.querySelector('.sidebar-nav .nav-btn');
  switchView('notes', navNotesBtn);
  insertAtCursor((DOM.editor?.innerText.trim() ? '\n\n' : '') + output + '\n');
}

function copyNoteGenOutput() {
  const val = document.getElementById('noteGenOutput')?.value.trim();
  if (!val) return alert('Nothing to copy.');
  navigator.clipboard.writeText(val).then(() => alert('Copied!'));
}

// -------------------------------------------------------------------------
// SYSTEM REFORMATTING TAB METHODS
// -------------------------------------------------------------------------

function parseFormattedSegments(content) {
  let raw = String(content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim(), data;
  try { data = JSON.parse(raw); } catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return [];
    try { data = JSON.parse(m[0]); } catch { return []; }
  }
  if (!Array.isArray(data?.segments)) return [];
  return data.segments.filter(s => s && typeof s.text === 'string' && s.text.trim())
    .map(s => ({ text: s.text.trim(), format: s.format === 'bullet' ? 'bullet' : 'paragraph' }));
}

const normalizeForComparison = (t) => String(t || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}'\s]/gu, '').replace(/\s+/g, ' ').trim();

function areSourceFaithful(segments, sourceText) {
  const src = normalizeForComparison(sourceText);
  return segments.length > 0 && src.length > 0 && segments.map(s => normalizeForComparison(s.text)).join(' ') === src;
}

const renderFormattedSegments = (segments) => segments.map(s => s.format === 'bullet' ? `- ${s.text}` : s.text).join('\n\n');

async function formatText() {
  const input = document.getElementById('formatInput')?.value.trim();
  const style = document.getElementById('formatStyle')?.value || 'friendly';
  const btn = document.querySelector('.format-actions .btn-primary-action'), cancelBtn = document.getElementById('formatCancelBtn'), output = document.getElementById('formatOutput');
  if (!input) return alert('Please enter text to format.');
  if (btn) { btn.disabled = true; btn.innerText = 'Formatting...'; }
  if (output) output.value = '';
  if (cancelBtn) cancelBtn.style.display = 'inline-flex';
  formatAbortController = new AbortController();

  const runReq = (asJson) => requestOllama('/api/chat', {
    model: currentModel, stream: false, ...(asJson ? { format: 'json' } : {}), options: { temperature: 0 },
    messages: [
      { role: 'system', content: asJson ? `You are a lossless text formatter. Reformat the supplied text into ${formatStylePrompts[style]}. Return only valid JSON: {"segments":[{"text":"exact words","format":"paragraph"|"bullet"}]}.` : `Reformat the supplied text into ${formatStylePrompts[style]}. Return only the reformatted text.` },
      { role: 'user', content: input }
    ]
  }, formatAbortController.signal);

  try {
    let data = await runReq(true).catch(async () => {
      if (formatAbortController.signal.aborted) throw new Error('aborted');
      return await runReq(false);
    });
    const segments = parseFormattedSegments(data?.message?.content);
    if (output) output.value = segments.length ? renderFormattedSegments(segments) : input;
  } catch {
    if (output) output.value = formatAbortController?.signal.aborted ? 'Formatting cancelled.' : input;
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = 'Format Text'; }
    if (cancelBtn) cancelBtn.style.display = 'none';
    formatAbortController = null;
  }
}

function cancelFormatting() { formatAbortController?.abort(); }

function copyFormatOutput() {
  const val = document.getElementById('formatOutput')?.value;
  if (!val) return alert('No formatted text to copy.');
  navigator.clipboard.writeText(val).then(() => alert('Copied to clipboard!')).catch(() => alert('Could not copy automatically.'));
}

function saveSettings() {
  currentModel = document.getElementById('modelName')?.value.trim() || 'llama3.2:1b';
  ollamaHost = (document.getElementById('ollamaHost')?.value.trim() || 'http://localhost:11434').replace(/\/+$/, '');
  localStorage.setItem('ollamaModel', currentModel); localStorage.setItem('ollamaHost', ollamaHost);
  alert('Settings saved.'); checkAIStatus();
}
