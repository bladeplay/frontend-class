/* =========================================================================
   MODULE 5: COMPACT UI OPERATIONS & SYSTEM BOOTSTRAPPER (js/ui/editor.js)
   ========================================================================= */

function saveSelection() {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && DOM.editor) {
    const range = sel.getRangeAt(0);
    if (DOM.editor.contains(range.commonAncestorContainer)) savedRange = range.cloneRange();
  }
}

function insertAtCursor(text) {
  if (!DOM.editor) return;
  DOM.editor.focus();
  const sel = window.getSelection();
  if (savedRange && DOM.editor.contains(savedRange.commonAncestorContainer)) {
    sel.removeAllRanges();
    sel.addRange(savedRange);
  } else {
    const range = document.createRange();
    range.selectNodeContents(DOM.editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  try {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.setEndAfter(node);
    sel.removeAllRanges();
    sel.addRange(range);
    savedRange = range.cloneRange();
  } catch (e) {
    DOM.editor.innerHTML += text;
  }
  updateWordCount();
}

function toggleSidebar() {
  if (!DOM.sidebar) return;
  DOM.sidebar.classList.toggle('collapsed');
  localStorage.setItem('sidebarCollapsed', DOM.sidebar.classList.contains('collapsed'));
}

function switchView(viewName, btn) {
  document.querySelectorAll('.view-panel').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(el => el.classList.remove('active'));
  document.getElementById(`${viewName}-view`)?.classList.add('active');
  btn?.classList.add('active');
}

// NOTE: Top-level switchTheme function is intentionally removed from this file.
// All theme switching is managed exclusively by window.switchTheme in state.js
// to avoid call-stack recursion.

function updateFormattingButtons() {
  ['bold', 'italic', 'underline'].forEach(cmd => {
    const btn = document.querySelector(`.btn-tool[data-format="${cmd}"]`);
    if (!btn) return;
    let active = false;
    try {
      active = document.queryCommandState(cmd);
    } catch (e) {}
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function execCmd(cmd, val = null) {
  document.execCommand(cmd, false, val);
  DOM.editor?.focus();
  updateWordCount();
  updateFormattingButtons();
}

function transformCase(type) {
  const sel = window.getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return;
  document.execCommand(
    'insertText',
    false,
    type === 'upper' ? sel.toString().toUpperCase() : sel.toString().toLowerCase()
  );
  DOM.editor?.focus();
}

function updateWordCount() {
  if (!DOM.editor) return;
  const text = DOM.editor.innerText.trim();
  const count = text ? text.split(/\s+/).length : 0;
  if (DOM.wordCount) DOM.wordCount.innerText = `${count} words`;
  localStorage.setItem('notesBody', DOM.editor.innerHTML);
}

const debouncedUpdateWordCount = debounce(updateWordCount, 300);
const debouncedSaveSelection = debounce(saveSelection, 250);
const debouncedFormatButtons = debounce(updateFormattingButtons, 150);

if (DOM.editor) {
  ['input', 'keyup', 'mouseup', 'focus'].forEach(ev => {
    DOM.editor.addEventListener(ev, () => {
      if (ev !== 'input') debouncedSaveSelection();
      else debouncedUpdateWordCount();
      debouncedFormatButtons();
    });
  });
  DOM.editor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      saveSelection();
      insertAtCursor('    ');
      debouncedFormatButtons();
    }
  });
}

document.addEventListener('selectionchange', () => {
  const sel = window.getSelection();
  if (DOM.editor && sel?.rangeCount && DOM.editor.contains(sel.anchorNode)) {
    debouncedFormatButtons();
  }
});

DOM.title?.addEventListener('input', debounce(() => localStorage.setItem('notesTitle', DOM.title.value), 400));

function clearNotes() {
  if (confirm('Clear all note content?')) {
    if (DOM.editor) DOM.editor.innerHTML = '';
    if (DOM.title) DOM.title.value = '';
    localStorage.removeItem('notesBody');
    localStorage.removeItem('notesTitle');
    updateWordCount();
  }
}

function exportNotes() {
  if (!DOM.editor) return;
  const noteTitleVal = DOM.title ? DOM.title.value.trim() : 'notes';
  const fileName = `${noteTitleVal.replace(/[/?%*:|"<>]/g, '_')}.txt`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([DOM.editor.innerText], { type: 'text/plain' }));
  a.download = fileName;
  a.click();
}

function importFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (DOM.title) DOM.title.value = file.name.replace(/\.[^/.]+$/, '');
  const reader = new FileReader();
  reader.onload = (evt) => {
    if (DOM.editor) DOM.editor.innerText = evt.target.result;
    updateWordCount();
  };
  reader.readAsText(file);
}

function openSymbolModal() {
  saveSelection();
  const container = document.getElementById('symbolModalBody');
  if (container && !container.innerHTML) {
    symbolLibrary.forEach(cat => {
      const title = Object.assign(document.createElement('div'), {
        className: 'symbol-category-title',
        innerText: cat.category
      });
      const grid = Object.assign(document.createElement('div'), { className: 'symbol-grid' });
      cat.symbols.forEach(sym => {
        const btn = Object.assign(document.createElement('button'), {
          className: 'btn-sym',
          innerText: sym,
          onclick: () => {
            insertAtCursor(sym + ' ');
            closeSymbolModal();
          }
        });
        grid.appendChild(btn);
      });
      container.append(title, grid);
    });
  }
  document.getElementById('symbolModal')?.classList.add('show');
}

const closeSymbolModal = () => document.getElementById('symbolModal')?.classList.remove('show');

// Note Gen Trigger: Switches views straight to the Note Gen Workbench Tab
const openNoteGenModal = () => {
  saveSelection();
  switchView('notegen', document.getElementById('navBtnNoteGen'));
};

(function init() {
  if (DOM.editor) DOM.editor.innerHTML = localStorage.getItem('notesBody') || '';
  if (DOM.title) DOM.title.value = localStorage.getItem('notesTitle') || '';
  if (document.getElementById('modelName')) document.getElementById('modelName').value = currentModel;
  if (document.getElementById('ollamaHost')) document.getElementById('ollamaHost').value = ollamaHost;
  if (localStorage.getItem('sidebarCollapsed') === 'true') DOM.sidebar?.classList.add('collapsed');

  // Load preserved theme preference cleanly through window.switchTheme
  const savedTheme = localStorage.getItem('workspaceTheme') || 'gilbert';
  if (typeof window.switchTheme === 'function') {
    window.switchTheme(savedTheme);
  }

  if (typeof vizState !== 'undefined' && typeof switchVizMode === 'function') {
    switchVizMode(vizState.mode);
  }
  updateWordCount();
  if (typeof checkAIStatus === 'function') checkAIStatus();
  if (typeof lucide !== 'undefined') lucide.createIcons();
})();
