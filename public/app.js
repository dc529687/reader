import { LOCAL_CORPUS, VOCAB_LEVELS } from "./corpus.js";

const STORAGE_KEY = "reader.settings.v1";

const DEFAULT_SETTINGS = {
  wpm: 300,
  wordsPerChunk: 12,
  level: 3,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      wpm: clamp(Number(parsed.wpm) || DEFAULT_SETTINGS.wpm, 100, 1200),
      wordsPerChunk: clamp(
        Number(parsed.wordsPerChunk) || DEFAULT_SETTINGS.wordsPerChunk,
        1,
        100
      ),
      level: clamp(Math.round(Number(parsed.level) || DEFAULT_SETTINGS.level), 1, 5),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private-browsing failures
  }
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// DOM references
const appEl = document.getElementById("app");
const stageEl = document.getElementById("stage");
const textSurfaceEl = document.getElementById("textSurface");
const pacerDotEl = document.getElementById("pacerDot");

const hudEl = document.getElementById("hud");
const hudHintEl = document.getElementById("hudHint");
const playToggleBtn = document.getElementById("playToggleBtn");
const iconPlayEl = document.getElementById("iconPlay");
const iconPauseEl = document.getElementById("iconPause");
const playLabelEl = document.getElementById("playLabel");
const freshBtn = document.getElementById("freshBtn");
const settingsToggleBtn = document.getElementById("settingsToggleBtn");

const readoutWpmEl = document.getElementById("readoutWpm");
const readoutWordsEl = document.getElementById("readoutWords");
const readoutLevelEl = document.getElementById("readoutLevel");

const settingsDrawerEl = document.getElementById("settingsDrawer");
const settingsCloseBtn = document.getElementById("settingsCloseBtn");
const wpmSliderEl = document.getElementById("wpmSlider");
const wpmValueEl = document.getElementById("wpmValue");
const wordsSliderEl = document.getElementById("wordsSlider");
const wordsValueEl = document.getElementById("wordsValue");
const levelPillsEl = document.getElementById("levelPills");
const levelValueEl = document.getElementById("levelValue");
const levelDescEl = document.getElementById("levelDesc");
const wordsReadStatEl = document.getElementById("wordsReadStat");
const sourceStatEl = document.getElementById("sourceStat");

// Application state
const settings = loadSettings();

const state = {
  isPlaying: false,
  hasStartedOnce: false,
  settingsOpen: false,
  hudHovered: false,
  wordsRead: 0,
  levelEpoch: 0,
  paragraphCounter: 0,

  // Text buffer & source status
  wordQueue: [], // Array<{ text: string, paragraphId: number }>
  localBags: {}, // Per-level shuffled bags so local passages don't repeat prematurely
  aiInFlight: false,
  aiBackoffUntil: 0,
  textSource: "warming", // "warming" | "ai" | "local"
  activeModel: "",

  // Active chunk & pacer geometry
  currentChunk: [],
  lines: [], // Array<{ startX, endX, y, startProgress, endProgress }>
  chunkProgress: 0, // [0, 1]
  activeLineIndex: -1,
  stageOffsetY: 0,
  swapTimer: null,
  hopTimer: null,
  hudHideTimer: null,
  rafId: null,
  lastFrameTime: 0,
};

function getLevelMeta(levelId) {
  return VOCAB_LEVELS.find((l) => l.id === levelId) || VOCAB_LEVELS[2];
}

function nextLocalParagraph(level) {
  let bag = state.localBags[level];
  if (!bag || bag.length === 0) {
    bag = shuffle(LOCAL_CORPUS[level] || LOCAL_CORPUS[3]);
    state.localBags[level] = bag;
  }
  return bag.pop();
}

function paragraphsToWordTokens(paragraphs) {
  const tokens = [];
  for (const para of paragraphs) {
    const clean = String(para || "").trim();
    if (!clean) continue;
    state.paragraphCounter += 1;
    const pid = state.paragraphCounter;
    const words = clean.split(/\s+/).filter(Boolean);
    for (const word of words) {
      tokens.push({ text: word, paragraphId: pid });
    }
  }
  return tokens;
}

function enqueueLocalParagraphs(count = 2) {
  const list = [];
  for (let i = 0; i < count; i++) {
    list.push(nextLocalParagraph(settings.level));
  }
  state.wordQueue.push(...paragraphsToWordTokens(list));
}

function updateSourceDisplay() {
  if (state.textSource === "ai") {
    sourceStatEl.textContent = "Live AI prose";
  } else if (state.textSource === "local") {
    sourceStatEl.textContent = "Local library";
  } else {
    sourceStatEl.textContent = "Warming AI…";
  }
}

async function prefetchAIParagraphs({ swapIfIdle = false } = {}) {
  if (state.aiInFlight) return;
  if (Date.now() < state.aiBackoffUntil) {
    if (state.textSource === "warming") {
      state.textSource = "local";
      updateSourceDisplay();
    }
    return;
  }

  const epochAtStart = state.levelEpoch;
  const levelAtStart = settings.level;
  state.aiInFlight = true;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ level: levelAtStart, paragraphs: 3 }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (epochAtStart !== state.levelEpoch) return;

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    if (epochAtStart !== state.levelEpoch) return;

    if (data && data.source === "ai" && Array.isArray(data.paragraphs) && data.paragraphs.length > 0) {
      const tokens = paragraphsToWordTokens(data.paragraphs);
      state.textSource = "ai";
      state.activeModel = data.model || "";
      updateSourceDisplay();

      if (swapIfIdle && !state.isPlaying && !state.hasStartedOnce) {
        // Replace initial preview seamlessly with freshly generated AI prose before the user starts
        state.wordQueue = tokens;
        loadNextChunk({ immediate: true });
      } else {
        // Put fresh AI prose at the front of the queue so the very next chunk uses it
        state.wordQueue.unshift(...tokens);
      }
    } else {
      state.aiBackoffUntil = Date.now() + 30000;
      if (state.textSource !== "ai") {
        state.textSource = "local";
        updateSourceDisplay();
      }
    }
  } catch {
    if (epochAtStart !== state.levelEpoch) return;
    state.aiBackoffUntil = Date.now() + 30000;
    if (state.textSource !== "ai") {
      state.textSource = "local";
      updateSourceDisplay();
    }
  } finally {
    state.aiInFlight = false;
  }
}

function ensureBuffer() {
  const minRequired = Math.max(settings.wordsPerChunk * 2, 120);
  const aiTriggerThreshold = Math.max(settings.wordsPerChunk * 4, 240);

  if (state.wordQueue.length < aiTriggerThreshold) {
    prefetchAIParagraphs();
  }

  while (state.wordQueue.length < minRequired) {
    enqueueLocalParagraphs(2);
  }
}

function takeNextChunkWords(count) {
  ensureBuffer();
  return state.wordQueue.splice(0, count);
}

// Render chunk words into DOM and measure exact visual line geometry
function renderChunk(chunkTokens) {
  state.currentChunk = chunkTokens;
  textSurfaceEl.innerHTML = "";

  if (!chunkTokens.length) {
    state.lines = [];
    updateStageVerticalOffset(0, { immediate: true });
    return;
  }

  const fragment = document.createDocumentFragment();
  let currentPid = null;
  let currentParagraphEl = null;

  chunkTokens.forEach((token, idx) => {
    if (token.paragraphId !== currentPid) {
      currentPid = token.paragraphId;
      currentParagraphEl = document.createElement("p");
      currentParagraphEl.className = "chunk-paragraph";
      fragment.appendChild(currentParagraphEl);
    } else {
      currentParagraphEl.appendChild(document.createTextNode(" "));
    }

    const span = document.createElement("span");
    span.className = "word";
    span.dataset.index = String(idx);
    span.textContent = token.text;
    currentParagraphEl.appendChild(span);
  });

  textSurfaceEl.appendChild(fragment);
  state.lines = measureVisualLines();
  updateStageVerticalOffset(0, { immediate: true });
}

function measureVisualLines() {
  const wordEls = textSurfaceEl.querySelectorAll(".word");
  if (!wordEls.length) return [];

  const stageRect = stageEl.getBoundingClientRect();
  const rawLines = [];

  for (const el of wordEls) {
    // Use getClientRects() so even a long word wrapped across lines on a very narrow
    // screen is tracked cleanly on each individual visual line.
    const rects = Array.from(el.getClientRects()).filter(
      (r) => r.width >= 0.5 && r.height >= 0.5
    );
    if (!rects.length) continue;

    const wordShare = 1 / rects.length;

    for (const rect of rects) {
      const left = rect.left - stageRect.left;
      const right = rect.right - stageRect.left;
      const top = rect.top - stageRect.top;

      const prevLine = rawLines[rawLines.length - 1];
      if (prevLine && Math.abs(top - prevLine.top) <= 10) {
        prevLine.endX = Math.max(prevLine.endX, right);
        prevLine.startX = Math.min(prevLine.startX, left);
        prevLine.top = Math.min(prevLine.top, top);
        prevLine.wordCount += wordShare;
      } else {
        rawLines.push({
          startX: left,
          endX: right,
          top,
          wordCount: wordShare,
        });
      }
    }
  }

  if (!rawLines.length) return [];

  // Ensure even a 1-letter single word has a smooth horizontal travel span
  const processed = rawLines.map((line) => {
    const rawSpan = line.endX - line.startX;
    let startX = line.startX;
    let endX = line.endX;
    if (rawSpan < 18) {
      const mid = (startX + endX) / 2;
      startX = mid - 9;
      endX = mid + 9;
    }
    return {
      startX,
      endX,
      width: endX - startX,
      y: line.top - 5,
      wordCount: line.wordCount,
    };
  });

  // Blend word count and pixel width so horizontal glide speed feels uniform across lines
  // while preserving exact total duration = (totalWords / WPM) * 60s
  const totalWords = processed.reduce((s, l) => s + l.wordCount, 0) || 1;
  const totalWidth = processed.reduce((s, l) => s + l.width, 0) || 1;

  const weights = processed.map(
    (l) => 0.55 * (l.wordCount / totalWords) + 0.45 * (l.width / totalWidth)
  );
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;

  let cursor = 0;
  return processed.map((line, i) => {
    const share = weights[i] / totalWeight;
    const startProgress = cursor;
    const endProgress = i === processed.length - 1 ? 1 : cursor + share;
    cursor = endProgress;
    return {
      startX: line.startX,
      endX: line.endX,
      y: line.y,
      startProgress,
      endProgress,
    };
  });
}

// Keep the active line comfortably centered vertically if a multi-line chunk exceeds a small viewport
function updateStageVerticalOffset(lineIndex, { immediate = false } = {}) {
  const H = appEl.clientHeight;
  const S = stageEl.offsetHeight;
  const topPad = Math.min(48, Math.max(24, Math.round(H * 0.12)));
  const bottomPad = Math.min(72, Math.max(32, Math.round(H * 0.16)));

  let offsetY = 0;
  const isOverflowing = S > H - (topPad + bottomPad) && state.lines.length > 0;
  appEl.classList.toggle("stage-overflowing", isOverflowing);

  if (isOverflowing) {
    const clampedIdx = clamp(lineIndex, 0, state.lines.length - 1);
    const lineCenterY = state.lines[clampedIdx].y + 20;
    const baseStageTop = (H - S) / 2;
    const desired = S / 2 - lineCenterY;
    const maxOffset = topPad - baseStageTop;
    const minOffset = H - bottomPad - (baseStageTop + S);
    offsetY = clamp(desired, minOffset, maxOffset);
  }

  if (Math.abs(offsetY - state.stageOffsetY) < 0.5 && !immediate) {
    return;
  }

  state.stageOffsetY = offsetY;

  if (immediate) {
    stageEl.classList.add("no-scroll-transition");
    stageEl.style.transform =
      offsetY === 0 ? "" : `translate3d(0, ${offsetY.toFixed(1)}px, 0)`;
    // Force style flush so subsequent line-change transitions animate smoothly
    void stageEl.offsetHeight;
    stageEl.classList.remove("no-scroll-transition");
  } else {
    stageEl.style.transform =
      offsetY === 0 ? "" : `translate3d(0, ${offsetY.toFixed(1)}px, 0)`;
  }
}

function positionDotAtProgress(progress, { allowHopBlink = true } = {}) {
  const lines = state.lines;
  if (!lines.length) {
    pacerDotEl.classList.remove("visible");
    return;
  }

  const p = clamp(progress, 0, 1);
  let lineIndex = lines.length - 1;
  for (let i = 0; i < lines.length; i++) {
    if (p <= lines[i].endProgress || i === lines.length - 1) {
      lineIndex = i;
      break;
    }
  }

  const line = lines[lineIndex];
  const span = Math.max(0.0001, line.endProgress - line.startProgress);
  const localT = clamp((p - line.startProgress) / span, 0, 1);
  const x = line.startX + (line.endX - line.startX) * localT;
  const y = line.y;

  const lineChanged = state.activeLineIndex !== lineIndex;

  // Brief crisp opacity dip when wrapping to a new line so there's no diagonal smear
  if (allowHopBlink && state.activeLineIndex !== -1 && lineChanged) {
    pacerDotEl.classList.add("blink-hop");
    clearTimeout(state.hopTimer);
    state.hopTimer = setTimeout(() => {
      pacerDotEl.classList.remove("blink-hop");
    }, 45);
  }

  state.activeLineIndex = lineIndex;
  if (lineChanged) {
    updateStageVerticalOffset(lineIndex, { immediate: !allowHopBlink });
  }
  pacerDotEl.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
  pacerDotEl.classList.add("visible");
}

function clearPendingSwap() {
  if (state.swapTimer !== null) {
    clearTimeout(state.swapTimer);
    state.swapTimer = null;
  }
}

function loadNextChunk({ immediate = false } = {}) {
  clearPendingSwap();

  const applySwap = () => {
    const words = takeNextChunkWords(settings.wordsPerChunk);
    renderChunk(words);
    state.chunkProgress = 0;
    state.activeLineIndex = -1;
    positionDotAtProgress(0, { allowHopBlink: false });
    textSurfaceEl.classList.remove("vanish");
    state.lastFrameTime = performance.now();
  };

  if (immediate) {
    applySwap();
    return;
  }

  // Quick vanish before replacing with fresh text — scales down at high WPM
  const vanishMs = clamp(Math.round((60000 / settings.wpm) * 0.24), 20, 75);
  textSurfaceEl.classList.add("vanish");
  pacerDotEl.classList.remove("visible");

  state.swapTimer = setTimeout(() => {
    state.swapTimer = null;
    applySwap();
  }, vanishMs);
}

// Re-slice current chunk cleanly when user adjusts "words at a time"
function resizeCurrentChunk(newWordCount) {
  clearPendingSwap();
  textSurfaceEl.classList.remove("vanish");

  const current = state.currentChunk;
  let updated;

  if (newWordCount === current.length) {
    return;
  } else if (newWordCount < current.length) {
    const overflow = current.slice(newWordCount);
    state.wordQueue.unshift(...overflow);
    updated = current.slice(0, newWordCount);
  } else {
    const needed = newWordCount - current.length;
    const extra = takeNextChunkWords(needed);
    updated = [...current, ...extra];
  }

  renderChunk(updated);
  state.chunkProgress = state.isPlaying ? Math.min(state.chunkProgress, 0.98) : 0;
  state.activeLineIndex = -1;
  positionDotAtProgress(state.chunkProgress, { allowHopBlink: false });
}

function resetTextStream({ preservePlayback = true } = {}) {
  clearPendingSwap();
  state.levelEpoch += 1;
  state.wordQueue = [];
  state.aiInFlight = false;
  state.aiBackoffUntil = 0;
  state.textSource = "warming";
  updateSourceDisplay();

  enqueueLocalParagraphs(3);
  loadNextChunk({ immediate: true });
  prefetchAIParagraphs({ swapIfIdle: !preservePlayback || !state.isPlaying });
}

// Main 60/120fps smooth animation loop
function tick(now) {
  if (!state.isPlaying) {
    state.rafId = null;
    return;
  }

  if (state.swapTimer === null && state.currentChunk.length > 0) {
    const dtMs = Math.min(80, Math.max(0, now - state.lastFrameTime));
    state.lastFrameTime = now;

    const totalChunkMs = (state.currentChunk.length / settings.wpm) * 60000;
    state.chunkProgress += dtMs / Math.max(40, totalChunkMs);

    if (state.chunkProgress >= 1) {
      state.wordsRead += state.currentChunk.length;
      updateWordsReadStat();
      loadNextChunk({ immediate: false });
    } else {
      positionDotAtProgress(state.chunkProgress, { allowHopBlink: true });
    }
  } else {
    state.lastFrameTime = now;
  }

  state.rafId = requestAnimationFrame(tick);
}

// Playback control
function setPlaying(shouldPlay) {
  if (state.isPlaying === shouldPlay) return;

  state.isPlaying = shouldPlay;
  if (shouldPlay) {
    state.hasStartedOnce = true;
    state.lastFrameTime = performance.now();
    if (!state.currentChunk.length) {
      loadNextChunk({ immediate: true });
    }
    if (state.rafId === null) {
      state.rafId = requestAnimationFrame(tick);
    }
    scheduleHudHide(1100);
  } else {
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    clearPendingSwap();
    textSurfaceEl.classList.remove("vanish");
    positionDotAtProgress(state.chunkProgress, { allowHopBlink: false });
    showHud();
  }

  syncPlaybackUI();
}

function togglePlay() {
  setPlaying(!state.isPlaying);
}

// Auto-hiding HUD logic
function showHud() {
  clearTimeout(state.hudHideTimer);
  hudEl.classList.remove("hidden-hud");
  appEl.classList.remove("reading-immersive");
}

function scheduleHudHide(delayMs = 1400) {
  clearTimeout(state.hudHideTimer);
  if (!state.isPlaying || state.settingsOpen || state.hudHovered) {
    showHud();
    return;
  }
  state.hudHideTimer = setTimeout(() => {
    if (state.isPlaying && !state.settingsOpen && !state.hudHovered) {
      hudEl.classList.add("hidden-hud");
      appEl.classList.add("reading-immersive");
    }
  }, delayMs);
}

function wakeHudTemporarily() {
  showHud();
  if (state.isPlaying && !state.settingsOpen) {
    scheduleHudHide(1600);
  }
}

function setSettingsOpen(open) {
  state.settingsOpen = open;
  settingsDrawerEl.hidden = !open;
  settingsToggleBtn.setAttribute("aria-expanded", String(open));
  settingsToggleBtn.classList.toggle("active", open);
  if (open) {
    showHud();
  } else if (state.isPlaying) {
    scheduleHudHide(900);
  }
}

// UI synchronization
function updateWordsReadStat() {
  const n = state.wordsRead;
  wordsReadStatEl.textContent = `${n.toLocaleString()} ${n === 1 ? "word" : "words"} read`;
}

function syncPlaybackUI() {
  iconPlayEl.toggleAttribute("hidden", state.isPlaying);
  iconPauseEl.toggleAttribute("hidden", !state.isPlaying);
  playLabelEl.textContent = state.isPlaying
    ? "Pause"
    : state.hasStartedOnce
      ? "Resume"
      : "Start";
  hudHintEl.textContent = state.isPlaying
    ? "Space to pause · S for settings · ↑↓ speed · ←→ words"
    : "Space to start · S for settings · ↑↓ speed · ←→ words";
}

function syncSettingsUI() {
  const levelMeta = getLevelMeta(settings.level);

  wpmSliderEl.value = String(settings.wpm);
  wpmValueEl.textContent = String(settings.wpm);
  readoutWpmEl.textContent = `${settings.wpm} WPM`;

  wordsSliderEl.value = String(settings.wordsPerChunk);
  wordsValueEl.textContent = String(settings.wordsPerChunk);
  readoutWordsEl.textContent = `${settings.wordsPerChunk} ${
    settings.wordsPerChunk === 1 ? "word" : "words"
  }`;

  levelValueEl.textContent = levelMeta.name;
  levelDescEl.textContent = levelMeta.description;
  readoutLevelEl.textContent = levelMeta.name;

  document.querySelectorAll('.preset-row[data-target="wpm"] .preset-btn').forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.value) === settings.wpm);
  });

  document.querySelectorAll('.preset-row[data-target="words"] .preset-btn').forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.value) === settings.wordsPerChunk);
  });

  levelPillsEl.querySelectorAll(".level-pill").forEach((pill) => {
    const active = Number(pill.dataset.level) === settings.level;
    pill.classList.toggle("active", active);
    pill.setAttribute("aria-checked", String(active));
  });
}

function setWpm(nextWpm) {
  const clamped = clamp(Math.round(nextWpm / 5) * 5, 100, 1200);
  if (clamped === settings.wpm) return;
  settings.wpm = clamped;
  saveSettings(settings);
  syncSettingsUI();
}

function setWordsPerChunk(nextWords) {
  const clamped = clamp(Math.round(nextWords), 1, 100);
  if (clamped === settings.wordsPerChunk) return;
  settings.wordsPerChunk = clamped;
  saveSettings(settings);
  syncSettingsUI();
  resizeCurrentChunk(clamped);
}

function setLevel(nextLevel) {
  const clamped = clamp(Math.round(nextLevel), 1, 5);
  if (clamped === settings.level) return;
  settings.level = clamped;
  saveSettings(settings);
  syncSettingsUI();
  resetTextStream({ preservePlayback: true });
}

function buildLevelPills() {
  levelPillsEl.innerHTML = "";
  for (const level of VOCAB_LEVELS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "level-pill";
    btn.role = "radio";
    btn.dataset.level = String(level.id);
    btn.textContent = level.short;
    btn.title = `${level.name}: ${level.description}`;
    btn.addEventListener("click", () => setLevel(level.id));
    levelPillsEl.appendChild(btn);
  }
}

// Wire events
function bindEvents() {
  playToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!state.isPlaying) {
      // Allow HUD to auto-hide even if cursor stays parked on the Start button
      state.hudHovered = false;
    }
    togglePlay();
  });

  freshBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    resetTextStream({ preservePlayback: true });
  });

  settingsToggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(!state.settingsOpen);
  });

  settingsCloseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(false);
  });

  wpmSliderEl.addEventListener("input", () => {
    setWpm(Number(wpmSliderEl.value));
  });

  wordsSliderEl.addEventListener("input", () => {
    setWordsPerChunk(Number(wordsSliderEl.value));
  });

  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.closest(".preset-row")?.dataset.target;
      const val = Number(btn.dataset.value);
      if (target === "wpm") setWpm(val);
      if (target === "words") setWordsPerChunk(val);
    });
  });

  // Hovering HUD keeps it visible
  hudEl.addEventListener("pointerenter", () => {
    state.hudHovered = true;
    showHud();
  });

  hudEl.addEventListener("pointerleave", () => {
    state.hudHovered = false;
    if (state.isPlaying && !state.settingsOpen) {
      scheduleHudHide(900);
    }
  });

  // Clicking on the blank black stage toggles playback (or closes settings first)
  appEl.addEventListener("click", (e) => {
    if (hudEl.contains(e.target) || settingsDrawerEl.contains(e.target)) {
      return;
    }
    if (state.settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    togglePlay();
  });

  // Wake HUD smoothly on pointer movement or touch
  let lastPointerWake = 0;
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      const now = performance.now();
      if (now - lastPointerWake > 120) {
        lastPointerWake = now;
        wakeHudTemporarily();
      }
    },
    { passive: true }
  );

  window.addEventListener(
    "touchstart",
    () => {
      wakeHudTemporarily();
    },
    { passive: true }
  );

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    const tag = e.target?.tagName;
    const isRangeInput = tag === "INPUT" && e.target?.type === "range";

    if (e.code === "Space") {
      e.preventDefault();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      togglePlay();
      return;
    }

    if (e.key === "Escape" && state.settingsOpen) {
      e.preventDefault();
      setSettingsOpen(false);
      return;
    }

    if (isRangeInput) return;

    if (e.key === "s" || e.key === "S") {
      e.preventDefault();
      setSettingsOpen(!state.settingsOpen);
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      resetTextStream({ preservePlayback: true });
      wakeHudTemporarily();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setWpm(settings.wpm + 25);
      wakeHudTemporarily();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setWpm(settings.wpm - 25);
      wakeHudTemporarily();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      const step = settings.wordsPerChunk >= 20 ? 5 : 1;
      setWordsPerChunk(settings.wordsPerChunk + step);
      wakeHudTemporarily();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const step = settings.wordsPerChunk > 20 ? 5 : 1;
      setWordsPerChunk(settings.wordsPerChunk - step);
      wakeHudTemporarily();
    }
  });

  // Keep dot pixel-aligned and stage centered across any viewport/container resize or late font load
  let remeasureRaf = null;
  const remeasure = () => {
    if (remeasureRaf !== null) return;
    remeasureRaf = requestAnimationFrame(() => {
      remeasureRaf = null;
      if (!state.currentChunk.length) return;
      state.lines = measureVisualLines();
      state.activeLineIndex = -1;
      positionDotAtProgress(state.chunkProgress, { allowHopBlink: false });
    });
  };

  window.addEventListener("resize", remeasure, { passive: true });

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(remeasure);
    ro.observe(appEl);
    ro.observe(stageEl);
  }

  if (document.fonts && typeof document.fonts.addEventListener === "function") {
    document.fonts.addEventListener("loadingdone", remeasure);
  }

  // Pause cleanly if browser tab goes hidden so user never misses text
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state.isPlaying) {
      setPlaying(false);
    }
  });
}

async function init() {
  buildLevelPills();
  syncSettingsUI();
  syncPlaybackUI();
  updateWordsReadStat();
  updateSourceDisplay();
  bindEvents();

  // Wait for Libertinus Serif to finish loading (with a short safety timeout) so geometry is exact
  if (document.fonts && document.fonts.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]);
  }

  enqueueLocalParagraphs(3);
  loadNextChunk({ immediate: true });

  // Immediately warm fresh AI prose in the background
  prefetchAIParagraphs({ swapIfIdle: true });
}

init();
