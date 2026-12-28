export interface ExtensionFile {
  name: string;
  content: string;
}

export function buildChromeExtensionFiles(apiOrigin: string): ExtensionFile[] {
  const cleanOrigin = apiOrigin.replace(/\/+$/, '');

  const manifest = {
    manifest_version: 3,
    name: 'QuillMark Cursor Pilot — Split Side Panel',
    version: '1.4.0',
    description:
      'Docks QuillMark as a 25% right side panel beside your 75% Chrome tab for fast assignment & optional Rated AI evaluation automation.',
    permissions: ['activeTab', 'scripting', 'storage', 'sidePanel', 'contextMenus'],
    host_permissions: ['<all_urls>'],
    background: {
      service_worker: 'background.js',
    },
    side_panel: {
      default_path: 'popup.html',
    },
    commands: {
      'open-quillmark-panel': {
        suggested_key: { default: 'Alt+Shift+Q' },
        description: 'Open QuillMark Side Panel',
      },
    },
    action: {
      default_title: 'Open QuillMark Side Panel (Alt+Shift+Q)',
      default_popup: 'popup.html',
    },
    content_scripts: [
      {
        matches: ['<all_urls>'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
  };

  const backgroundJs = `chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
  if (chrome.contextMenus) {
    chrome.contextMenus.create({
      id: 'quillmark-send-selection',
      title: 'Send selection to QuillMark Side Panel',
      contexts: ['selection'],
    });
  }
});

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'quillmark-send-selection' && info.selectionText) {
    chrome.storage?.local.set({ rubric: info.selectionText.slice(0, 1200) });
    if (tab?.id && chrome.sidePanel?.open) {
      chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
    }
  }
});

chrome.commands?.onCommand.addListener((command) => {
  if (command === 'open-quillmark-panel') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id && chrome.sidePanel?.open) {
        chrome.sidePanel.open({ tabId: tabs[0].id }).catch(() => {});
      }
    });
  }
});`;

  const popupHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; width: 100%; min-width: 280px; box-sizing: border-box; margin: 0; padding: 14px; color: #0f172a; background: #f8fafc; }
      h1 { font-size: 14px; margin: 0 0 3px; font-weight: 700; }
      p { font-size: 11px; color: #475569; line-height: 1.35; margin: 0 0 10px; }
      label { display: block; font-size: 11px; font-weight: 600; color: #334155; margin-bottom: 3px; }
      input[type="url"], input[type="text"], select, textarea { width: 100%; box-sizing: border-box; padding: 6px 8px; font-size: 11.5px; border: 1px solid #cbd5e1; border-radius: 6px; margin-bottom: 8px; background: #fff; font-family: inherit; }
      .row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .check { display: flex; align-items: center; gap: 7px; font-size: 11.5px; color: #334155; margin-bottom: 7px; cursor: pointer; font-weight: 500; }
      button { width: 100%; padding: 8px 12px; border: none; border-radius: 7px; font-size: 12.5px; font-weight: 600; cursor: pointer; background: #1d4ed8; color: #fff; margin-top: 2px; }
      button:hover { background: #1e40af; }
      button.secondary { background: #fff; color: #0f172a; border: 1px solid #cbd5e1; margin-top: 6px; }
      #status { font-size: 11px; color: #475569; margin-top: 8px; min-height: 16px; }
    </style>
  </head>
  <body>
    <h1>QuillMark Side Panel v1.4</h1>
    <p>Works with LMS quizzes, forms, and optional Rated AI rubrics. Shortcut: <strong>Alt+Shift+Q</strong>.</p>
    <label for="profile">Platform Profile</label>
    <select id="profile">
      <option value="general" selected>Quiz / LMS (MCQs &amp; Short Answers)</option>
      <option value="rated_ai">Rated AI Platform (Rubrics, Scales, A/B)</option>
    </select>
    <label for="apiBase">QuillMark Server URL</label>
    <input id="apiBase" type="url" value="${cleanOrigin}" />
    <div class="row">
      <div>
        <label for="modelId">AI Model</label>
        <select id="modelId">
          <option value="gemini-3.5-flash-lite">Flash-Lite</option>
          <option value="gemini-helium" selected>Helium</option>
          <option value="gemini-4-hydrogen">Hydrogen</option>
        </select>
      </div>
      <div>
        <label for="speed">Cursor Speed</label>
        <select id="speed">
          <option value="2">Fast (2x)</option>
          <option value="4" selected>Rapid (4x)</option>
          <option value="8">Turbo (8x)</option>
        </select>
      </div>
    </div>
    <div class="row">
      <div>
        <label for="submitLabel">Submit Button Match</label>
        <input id="submitLabel" type="text" value="submit" placeholder="submit, turn in..." />
      </div>
      <div>
        <label for="submitDelay">Pre-Submit Pause</label>
        <select id="submitDelay">
          <option value="400">0.4s</option>
          <option value="1200" selected>1.2s</option>
          <option value="2500">2.5s</option>
          <option value="4000">4.0s</option>
        </select>
      </div>
    </div>
    <label for="rubric">Custom Rubric / Guidelines (optional)</label>
    <textarea id="rubric" rows="2" placeholder="e.g. Penalize hallucinations heavily; favor concise step-by-step answers..."></textarea>
    <label class="check"><input id="autoSubmit" type="checkbox" checked /> Auto-submit each task</label>
    <label class="check"><input id="autoNext" type="checkbox" checked /> Auto-click Next task/page</label>
    <label class="check"><input id="fastMode" type="checkbox" checked /> Fast low-latency AI mode</label>
    <button id="runBtn">Run Auto-Cursor on Tab</button>
    <button id="stopBtn" class="secondary">Stop Cursor</button>
    <div id="status">Ready on this tab.</div>
    <script src="popup.js"></script>
  </body>
</html>`;

  const popupJs = `const DEFAULT_API = ${JSON.stringify(cleanOrigin)};
const profileEl = document.getElementById('profile');
const apiInput = document.getElementById('apiBase');
const modelEl = document.getElementById('modelId');
const speedSelect = document.getElementById('speed');
const submitLabelEl = document.getElementById('submitLabel');
const submitDelayEl = document.getElementById('submitDelay');
const rubricEl = document.getElementById('rubric');
const autoSubmitInput = document.getElementById('autoSubmit');
const autoNextInput = document.getElementById('autoNext');
const fastModeInput = document.getElementById('fastMode');
const statusEl = document.getElementById('status');

const keys = ['profile', 'apiBase', 'modelId', 'speed', 'submitLabel', 'submitDelay', 'rubric', 'autoSubmit', 'autoNext', 'fastMode'];
chrome.storage?.local.get(keys, (res) => {
  if (res.profile) profileEl.value = res.profile;
  apiInput.value = res.apiBase || DEFAULT_API;
  if (res.modelId) modelEl.value = res.modelId;
  if (res.speed) speedSelect.value = String(res.speed);
  if (res.submitLabel) submitLabelEl.value = res.submitLabel;
  if (res.submitDelay) submitDelayEl.value = String(res.submitDelay);
  if (res.rubric) rubricEl.value = res.rubric;
  if (typeof res.autoSubmit === 'boolean') autoSubmitInput.checked = res.autoSubmit;
  if (typeof res.autoNext === 'boolean') autoNextInput.checked = res.autoNext;
  if (typeof res.fastMode === 'boolean') fastModeInput.checked = res.fastMode;
});

document.getElementById('runBtn').addEventListener('click', async () => {
  const payload = {
    type: 'QUILLMARK_RUN',
    platformProfile: profileEl.value || 'rated_ai',
    apiBase: apiInput.value.trim().replace(/\\/+$/, '') || DEFAULT_API,
    modelId: modelEl.value || 'gemini-helium',
    speed: Number(speedSelect.value) || 4,
    submitLabel: submitLabelEl.value.trim().toLowerCase(),
    submitDelay: Number(submitDelayEl.value) || 1200,
    rubricGuidelines: rubricEl.value.trim(),
    autoSubmit: Boolean(autoSubmitInput.checked),
    autoNext: Boolean(autoNextInput.checked),
    fastMode: Boolean(fastModeInput.checked),
  };
  chrome.storage?.local.set({
    profile: payload.platformProfile,
    apiBase: payload.apiBase,
    modelId: payload.modelId,
    speed: payload.speed,
    submitLabel: payload.submitLabel,
    submitDelay: payload.submitDelay,
    rubric: payload.rubricGuidelines,
    autoSubmit: payload.autoSubmit,
    autoNext: payload.autoNext,
    fastMode: payload.fastMode,
  });
  statusEl.textContent = 'Scanning page controls...';

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    statusEl.textContent = 'No active tab detected.';
    return;
  }

  chrome.tabs.sendMessage(tab.id, payload, (resp) => {
    if (chrome.runtime.lastError) {
      statusEl.textContent = 'Reload the target tab and click again.';
      return;
    }
    statusEl.textContent = resp?.message || 'Cursor Pilot active.';
  });
});

document.getElementById('stopBtn').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id) chrome.tabs.sendMessage(tab.id, { type: 'QUILLMARK_STOP' });
  statusEl.textContent = 'Stopped.';
});`;

  const contentJs = `(() => {
  if (window.__quillmarkLoaded) return;
  window.__quillmarkLoaded = true;

  let stopRequested = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(12, ms)));

  function isVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && el.offsetParent !== null;
  }

  function ensureCursor() {
    let el = document.getElementById('qm-ai-cursor');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'qm-ai-cursor';
    el.style.cssText = 'position:fixed;top:32px;left:32px;z-index:2147483647;pointer-events:none;transition:transform 0.22s cubic-bezier(0.16,1,0.3,1);display:flex;align-items:flex-start;gap:6px;';
    el.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M4 3L19 11L11.5 13L9 20.5L4 3Z" fill="#1D4ED8" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/></svg><span id="qm-cursor-label" style="background:#0F172A;color:#FFF;font:600 11px/1.2 -apple-system,sans-serif;padding:3px 7px;border-radius:6px;white-space:nowrap;box-shadow:0 4px 12px rgba(15,23,42,0.22);">QuillMark</span>';
    document.body.appendChild(el);
    return el;
  }

  function setLabel(text) {
    const label = document.getElementById('qm-cursor-label');
    if (label) label.textContent = text;
  }

  async function moveTo(target, label, speed) {
    if (!target || stopRequested) return;
    target.scrollIntoView({ behavior: 'auto', block: 'center' });
    const rect = target.getBoundingClientRect();
    const x = Math.max(10, Math.min(window.innerWidth - 130, rect.left + Math.min(rect.width * 0.35, 70)));
    const y = Math.max(10, Math.min(window.innerHeight - 36, rect.top + rect.height / 2));
    const cursor = ensureCursor();
    cursor.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
    if (label) setLabel(label);
    await sleep(Math.round(250 / speed));
  }

  function labelTextForEl(el) {
    if (el.id) {
      try {
        const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (lbl && lbl.innerText) return lbl.innerText.trim();
      } catch {}
    }
    const parentLabel = el.closest('label');
    if (parentLabel && parentLabel.innerText) return parentLabel.innerText.trim();
    return (el.innerText || el.value || el.getAttribute('aria-label') || 'Option').trim();
  }

  function clickControl(el) {
    el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.click();
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function findActionButton(pattern, customSubstring) {
    const candidates = Array.from(document.querySelectorAll('button, a, input[type="button"], input[type="submit"], [role="button"]'));
    if (customSubstring) {
      const customHit = candidates.find((el) => {
        if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
        const text = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().toLowerCase();
        return text.includes(customSubstring);
      });
      if (customHit) return customHit;
    }
    return candidates.find((el) => {
      if (!isVisible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      const text = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().toLowerCase();
      return pattern.test(text);
    }) || null;
  }

  function findSubmitButton(customLabel) {
    return findActionButton(/^(submit|submit review|submit rating|submit task|submit & next|submit and next|save rating|save & next|turn in|check answer|complete task|finish)$/, customLabel) ||
      findActionButton(/submit|save rating|turn in/);
  }

  function findNextButton() {
    return findActionButton(/^(next|next task|next topic|next question|next page|continue)$/) ||
      findActionButton(/next task|next topic|next question/);
  }

  function collectQuestions() {
    const items = [];
    const targetMap = new Map();
    const seenEls = new Set();

    // 1. Native <input type="radio"> groups
    const radioGroups = new Map();
    document.querySelectorAll('input[type="radio"]').forEach((r) => {
      if (!r.name || !isVisible(r)) return;
      if (!radioGroups.has(r.name)) radioGroups.set(r.name, []);
      radioGroups.get(r.name).push(r);
      seenEls.add(r);
    });

    let mcqIdx = 1;
    radioGroups.forEach((radios, name) => {
      if (radios.length < 2) return;
      const container = radios[0].closest('fieldset, [role="radiogroup"], .question, article, li, section, div');
      const prompt = (container?.querySelector('legend, h1, h2, h3, h4, p')?.innerText || container?.innerText || name).trim().slice(0, 380);
      const options = radios.slice(0, 8).map((r) => labelTextForEl(r).slice(0, 140));
      const id = 'mcq-' + mcqIdx++;
      items.push({ id, type: 'mcq', prompt, options });
      targetMap.set(id, { type: 'mcq', els: radios.slice(0, 8) });
    });

    // 2. Modern React/ARIA [role="radiogroup"] (common on Rated AI platforms: 1-5 scales, A/B cards)
    document.querySelectorAll('[role="radiogroup"]').forEach((group) => {
      if (!isVisible(group)) return;
      const choices = Array.from(group.querySelectorAll('[role="radio"], button')).filter(
        (el) => isVisible(el) && !seenEls.has(el)
      );
      if (choices.length < 2) return;
      choices.forEach((c) => seenEls.add(c));
      const container = group.closest('fieldset, section, article, div');
      const prompt = (group.getAttribute('aria-label') || container?.querySelector('legend, h3, h4, label, p')?.innerText || 'Rating / Choice').trim().slice(0, 380);
      const options = choices.slice(0, 8).map((c) => labelTextForEl(c).slice(0, 120));
      const id = 'aria-mcq-' + mcqIdx++;
      items.push({ id, type: 'mcq', prompt, options });
      targetMap.set(id, { type: 'mcq', els: choices.slice(0, 8) });
    });

    // 3. Checkboxes / Issue Flag Groups (native + [role="checkbox"])
    const checkboxNodes = Array.from(
      document.querySelectorAll('input[type="checkbox"], [role="checkbox"]')
    ).filter((el) => isVisible(el) && !el.disabled);

    if (checkboxNodes.length >= 2) {
      const cbGroups = new Map();
      checkboxNodes.forEach((el) => {
        const keyEl = el.closest('fieldset, [role="group"], .issues, section, ul') || document.body;
        if (!cbGroups.has(keyEl)) cbGroups.set(keyEl, []);
        cbGroups.get(keyEl).push(el);
      });
      let cbIdx = 1;
      cbGroups.forEach((els, container) => {
        if (els.length < 2 || els.length > 14) return;
        const prompt = (container?.querySelector('legend, h3, h4, p')?.innerText || 'Issue flags / Check all that apply').trim().slice(0, 280);
        const options = els.map((e) => labelTextForEl(e).slice(0, 100));
        const id = 'cb-' + cbIdx++;
        items.push({ id, type: 'checkbox', prompt, options });
        targetMap.set(id, { type: 'checkbox', els });
      });
    }

    // 4. Textareas, text inputs, and contenteditable justification boxes
    let saIdx = 1;
    document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]').forEach((el) => {
      if (!isVisible(el) || el.readOnly || el.disabled) return;
      const hint = (el.placeholder || el.getAttribute('aria-label') || '').toLowerCase();
      if (hint.includes('search') || hint.includes('filter')) return;
      const container = el.closest('.question, article, fieldset, section, li, div');
      const prompt = (el.getAttribute('aria-label') || container?.querySelector('label, h3, h4, p')?.innerText || el.placeholder || 'Justification / Short answer').trim().slice(0, 380);
      const id = 'short-' + saIdx++;
      items.push({ id, type: 'short', prompt });
      targetMap.set(id, {
        type: 'short',
        input: el,
        isContentEditable: el.getAttribute('contenteditable') === 'true',
      });
    });

    const mainText = (document.querySelector('main, article, [role="main"]')?.innerText || document.body.innerText || '').trim().slice(0, 12000);
    return { topicContext: mainText, items, targetMap };
  }

  async function typeText(input, text, speed, isContentEditable) {
    input.focus();
    const chunk = speed >= 8 ? 12 : speed >= 4 ? 7 : 3;
    if (isContentEditable) {
      input.textContent = '';
      let built = '';
      for (let i = 0; i < text.length; i += chunk) {
        if (stopRequested) break;
        built += text.slice(i, i + chunk);
        input.textContent = built;
        input.dispatchEvent(new InputEvent('input', { bubbles: true, data: text.slice(i, i + chunk), inputType: 'insertText' }));
        await sleep(Math.round(30 / speed));
      }
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const nativeSetter = Object.getOwnPropertyDescriptor(
      input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype,
      'value'
    )?.set;
    let built = '';
    for (let i = 0; i < text.length; i += chunk) {
      if (stopRequested) break;
      built += text.slice(i, i + chunk);
      if (nativeSetter) nativeSetter.call(input, built);
      else input.value = built;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(Math.round(30 / speed));
    }
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function runPilot(cfg, pageCount = 0) {
    if (stopRequested || pageCount >= 15) return;
    const { topicContext, items, targetMap } = collectQuestions();
    if (items.length === 0) {
      setLabel('No controls found');
      return;
    }
    ensureCursor();
    setLabel(cfg.platformProfile === 'rated_ai' ? 'Reading rubric & A/B...' : 'Reading topic...');

    const res = await fetch(cfg.apiBase + '/api/solve-dom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topicContext,
        questions: items,
        modelId: cfg.modelId || 'gemini-helium',
        modelTier: 'economy',
        fastMode: cfg.fastMode !== false,
        platformProfile: cfg.platformProfile || 'rated_ai',
        rubricGuidelines: cfg.rubricGuidelines || '',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setLabel('Error: ' + (data.error || 'Failed'));
      return;
    }

    for (const ans of data.answers || []) {
      if (stopRequested) break;
      const target = targetMap.get(ans.id);
      if (!target) continue;

      if (target.type === 'mcq') {
        const idx = Math.max(0, Math.min(target.els.length - 1, Number(ans.selectedOptionIndex) || 0));
        const el = target.els[idx];
        await moveTo(el, 'Select #' + (idx + 1), cfg.speed);
        clickControl(el);
      } else if (target.type === 'checkbox') {
        const idxs = Array.isArray(ans.selectedOptionIndices) ? ans.selectedOptionIndices : [];
        for (const rawI of idxs) {
          if (stopRequested) break;
          const i = Number(rawI);
          if (!Number.isInteger(i) || i < 0 || i >= target.els.length) continue;
          const el = target.els[i];
          const alreadyChecked = el.checked || el.getAttribute('aria-checked') === 'true';
          if (!alreadyChecked) {
            await moveTo(el, 'Flag issue', cfg.speed);
            clickControl(el);
          }
        }
      } else if (target.type === 'short' && ans.textAnswer) {
        await moveTo(target.input, 'Typing rationale...', cfg.speed);
        await typeText(target.input, ans.textAnswer, cfg.speed, target.isContentEditable);
      }
    }

    if (!stopRequested && cfg.autoSubmit) {
      await sleep(cfg.submitDelay || 1200);
      const submitBtn = findSubmitButton(cfg.submitLabel);
      if (submitBtn) {
        await moveTo(submitBtn, 'Submitting...', cfg.speed);
        clickControl(submitBtn);
        await sleep(900);
      }
    }

    if (!stopRequested && cfg.autoNext) {
      const nextBtn = findNextButton();
      if (nextBtn) {
        await moveTo(nextBtn, 'Next task', cfg.speed);
        clickControl(nextBtn);
        await sleep(1000);
        await runPilot(cfg, pageCount + 1);
        return;
      }
    }
    setLabel(stopRequested ? 'Stopped' : 'Submitted & done');
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'QUILLMARK_STOP') {
      stopRequested = true;
      setLabel('Stopped');
      sendResponse({ message: 'Stopped.' });
      return;
    }
    if (msg?.type === 'QUILLMARK_RUN') {
      stopRequested = false;
      runPilot(msg).catch((err) => setLabel('Error: ' + (err?.message || 'Failed')));
      sendResponse({ message: 'Auto-cursor running (' + (msg.platformProfile || 'rated_ai') + ')...' });
    }
  });
})();`;

  const readme = `QuillMark Cursor Pilot v1.3 — 75% Chrome / 25% Side Panel (Manifest V3)
========================================================================

Install steps:
1. Unzip this archive.
2. Open Chrome -> chrome://extensions
3. Enable "Developer mode".
4. Click "Load unpacked" and select the unzipped folder.
5. Click the QuillMark extension icon to dock it as a right Side Panel (~25%) beside your full Chrome tab (~75%).

What's new in v1.4:
- Native Chrome Side Panel (openPanelOnActionClick) matching the 75% Chrome / 25% QuillMark split layout
- Global keyboard shortcut Alt+Shift+Q to open the Side Panel instantly
- Right-click "Send selection to QuillMark Side Panel" context menu
- Quiz / LMS set as default profile, with optional Rated AI evaluation support
- Configurable model selector, rubric guidelines, submit button match, pre-submit pause, and Auto-Submit & Next

Default API URL: ${cleanOrigin}
`;

  return [
    { name: 'manifest.json', content: JSON.stringify(manifest, null, 2) },
    { name: 'background.js', content: backgroundJs },
    { name: 'popup.html', content: popupHtml },
    { name: 'popup.js', content: popupJs },
    { name: 'content.js', content: contentJs },
    { name: 'README.txt', content: readme },
  ];
}

function crc32(bytes: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ -1) >>> 0;
}

export function downloadExtensionZip(apiOrigin: string): void {
  const files = buildChromeExtensionFiles(apiOrigin);
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const allParts: BlobPart[] = [
    ...localParts.map((u) => new Uint8Array(u)),
    ...centralParts.map((u) => new Uint8Array(u)),
    new Uint8Array(endRecord),
  ];

  const blob = new Blob(allParts, { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'quillmark-chrome-extension-v1.4.zip';
  a.click();
  URL.revokeObjectURL(url);
}
