/* ==========================================================================
   Master JavaScript File - Chord & Lyrics Renderer
   ========================================================================== */

if (typeof window.songData === 'undefined') {
  window.songData = "";
}

let currentFontScale = 1.0;
let isScrolling = false;
let scrollSpeed = 0;
let scrollAnimationFrame = null;
let lastScrollTimestamp = null;
let currentScrollY = 0;
let transposeSteps = 0;
let activeMemberFilter = null;

function initApp() {
  if (typeof songData !== 'undefined' && songData) {
    injectLayout();
    buildLyrics();
    updateView();
    window.addEventListener('resize', fixChordCollisions);
  } else {
    setTimeout(initApp, 50);
  }
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  initApp();
} else {
  document.addEventListener('DOMContentLoaded', initApp);
}

function injectLayout() {
  if (!document.getElementById('headerContainer')) {
    const headerContainer = document.createElement('div');
    headerContainer.id = 'headerContainer';
    document.body.insertBefore(headerContainer, document.body.firstChild);
  }

  if (!document.getElementById('stickyFooter')) {
    const footer = document.createElement('div');
    footer.className = 'sticky-footer-toolbar';
    footer.id = 'stickyFooter';
    footer.innerHTML = `
      <button class="toggle-pill" id="scrollBtn" onclick="toggleAutoScroll()">SCROLL</button>
      <div class="toggle-pill">
        Speed: 
        <button onclick="changeScrollSpeed(-1)">-</button>
        <span id="scrollSpeedLabel">0</span>
        <button onclick="changeScrollSpeed(1)">+</button>
      </div>
    `;
    document.body.appendChild(footer);
  }
}

function changeFontSize(amount) {
  currentFontScale = Math.max(0.6, Math.min(2.0, currentFontScale + amount));
  document.documentElement.style.setProperty('--base-font-scale', currentFontScale);
  const label = document.getElementById('fontSizeLabel');
  if (label) label.textContent = Math.round(currentFontScale * 100) + '%';
  fixChordCollisions();
}

function toggleAutoScroll() {
  const btn = document.getElementById('scrollBtn');
  if (!btn) return;
  if (isScrolling) {
    if (scrollAnimationFrame) cancelAnimationFrame(scrollAnimationFrame);
    scrollAnimationFrame = null;
    lastScrollTimestamp = null;
    btn.textContent = "SCROLL";
    btn.classList.remove('active-stop');
    isScrolling = false;
  } else {
    btn.textContent = "STOP";
    btn.classList.add('active-stop');
    isScrolling = true;
    startScrollEngine();
  }
}

function getPixelsPerSecond(speed) {
  if (speed >= 1) return speed * 30;
  return Math.max(1.5, 20 + (speed * 3.7));
}

function startScrollEngine() {
  if (scrollAnimationFrame) cancelAnimationFrame(scrollAnimationFrame);
  currentScrollY = window.scrollY;

  function scrollStep(timestamp) {
    if (!isScrolling) return;
    if (!lastScrollTimestamp) lastScrollTimestamp = timestamp;
    const deltaTime = (timestamp - lastScrollTimestamp) / 1000;
    lastScrollTimestamp = timestamp;

    if (Math.abs(window.scrollY - currentScrollY) > 8) currentScrollY = window.scrollY;
    const pixelsPerSecond = getPixelsPerSecond(scrollSpeed);
    currentScrollY += pixelsPerSecond * deltaTime;
    window.scrollTo(0, currentScrollY);

    if ((window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 2) {
      toggleAutoScroll();
      return;
    }
    scrollAnimationFrame = requestAnimationFrame(scrollStep);
  }
  lastScrollTimestamp = performance.now();
  scrollAnimationFrame = requestAnimationFrame(scrollStep);
}

function changeScrollSpeed(amount) {
  scrollSpeed = Math.max(-5, Math.min(10, scrollSpeed + amount));
  const label = document.getElementById('scrollSpeedLabel');
  if (label) label.textContent = scrollSpeed;
}

const CHROMATIC_SCALE_SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const CHROMATIC_SCALE_FLATS  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

function transposeChordName(chordName, steps) {
  if (steps === 0) return chordName;
  const rootMatch = chordName.match(/^([A-G][b#]?)(.*)/);
  if (!rootMatch) return chordName;
  const root = rootMatch[1];
  const suffix = rootMatch[2];
  let index = CHROMATIC_SCALE_SHARPS.indexOf(root);
  if (index === -1) index = CHROMATIC_SCALE_FLATS.indexOf(root);
  if (index === -1) return chordName;
  let newIndex = (index + steps) % 12;
  if (newIndex < 0) newIndex += 12;
  const useFlats = root.includes('b') || chordName.includes('b');
  const scale = useFlats ? CHROMATIC_SCALE_FLATS : CHROMATIC_SCALE_SHARPS;
  return scale[newIndex] + suffix;
}

function transpose(stepsDelta) {
  transposeSteps += stepsDelta;
  const label = document.getElementById('transposeLabel');
  if (label) label.textContent = (transposeSteps > 0 ? '+' : '') + transposeSteps;
  document.querySelectorAll('.inline-chord').forEach(chordEl => {
    const orig = chordEl.getAttribute('data-original-chord');
    if (orig) chordEl.textContent = transposeChordName(orig, transposeSteps);
  });
  fixChordCollisions();
}

function isChordOnlyText(str) {
  if (!str) return true;
  const textWithoutChords = str.replace(/\[[^\]]*\]/g, '').trim();
  if (textWithoutChords === '') return true;
  return /^[\(\[\{]?\s*(x\d+\vert{}\d+x\vert{}x\s*\d+\vert{}riff\vert{}repeat\vert{}x2\vert{}x4\vert{}outro\vert{}intro\vert{}solo\vert{}instrumental\vert{}\d+)\s*[\)\]\}]?$/i.test(textWithoutChords);
}

function hasChordBrackets(str) {
  return Boolean(str && /\[[^\]]+\]/.test(str));
}

function processInlineChords(text) {
  if (!text) return "";

  let trailingExtra = "";
  const trailingMatch = text.match(/(\s*[\(\[\{]?\s*x\d+\s*[\)\]\}]?\s*)$/i);
  if (trailingMatch && !text.endsWith(']')) {
    trailingExtra = trailingMatch[1];
    text = text.substring(0, text.length - trailingMatch[1].length);
  }

  let processed = text.replace(/_/g, '\u00A0');

  if (!text.includes('[')) {
    return `<span class="lyric-text">${processed}</span>${trailingExtra ? `<span class="trailing-extra">${trailingExtra}</span>` : ''}`;
  }

  let result = '<span class="chord-line-wrapper">';
  const tokens = processed.split(/(\[[^\]]+\])/);

  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i];
    if (!token) continue;

    if (token.startsWith('[') && token.endsWith(']')) {
      const chord = token.slice(1, -1);
      const currentChord = transposeChordName(chord, transposeSteps);

      let fullNextToken = tokens[i + 1] || "";
      let chordText = "";

      if (fullNextToken.startsWith('\u00A0')) {
        chordText = '\u00A0';
        tokens[i + 1] = fullNextToken.substring(1);
      } else {
        const match = fullNextToken.match(/^(\s*\S+)([\s\S]*)$/);
        if (match) {
          chordText = match[1];
          tokens[i + 1] = match[2];
        } else {
          chordText = fullNextToken;
          tokens[i + 1] = "";
        }
      }

      let formattedText = chordText;
      if (chordText.length > 0) {
        const firstVisibleMatch = chordText.match(/^(\s*)(\S)/);
        if (firstVisibleMatch) {
          const before = firstVisibleMatch[1];
          const char = firstVisibleMatch[2];
          const after = chordText.substring(firstVisibleMatch[0].length);
          formattedText = `${before}<span class="chord-highlight">${char}</span>${after}`;
        }
      }

      result += `<span class="chord-segment"><span class="inline-chord" data-original-chord="${chord}">${currentChord}</span><span class="lyric-text">${formattedText}</span></span>`;
    } else {
      result += `<span class="lyric-text">${token}</span>`;
    }
  }

  result += `</span>`;
  if (trailingExtra) {
    result += `<span class="trailing-extra">${trailingExtra}</span>`;
  }
  return result;
}

function buildLyrics() {
  let headerContainer = document.getElementById('headerContainer');
  let lyricsContainer = document.getElementById('lyricsContainer');
  if (!lyricsContainer) {
    lyricsContainer = document.createElement('div');
    lyricsContainer.id = 'lyricsContainer';
    document.body.insertBefore(lyricsContainer, document.getElementById('stickyFooter'));
  }
  lyricsContainer.innerHTML = '';
  headerContainer.innerHTML = '';

  let keyString = "";
  let currentMember = "";
  let title = "", artist = "", language = "Korean";
  let isEnglishOnly = false;
  let hasSongChords = false;

  const blocks = songData.trim().split(/\n\s*\n/);

  blocks.forEach(blockStr => {
    const lines = blockStr.trim().split('\n');
    lines.forEach(l => {
      const line = l.trim();
      if (line.startsWith('Title:')) title = line.replace('Title:', '').trim();
      else if (line.startsWith('Artist:')) artist = line.replace('Artist:', '').trim();
      else if (line.startsWith('Language:') || line.startsWith('Lang:')) {
        const rawLang = line.replace(/^(Language:|Lang:)/, '').trim();
        if (rawLang.toLowerCase() === 'english') {
          isEnglishOnly = true;
          language = 'English';
        } else if (rawLang) {
          language = rawLang;
        }
      }
      else if (line.startsWith('Key:') || line.startsWith('K:')) keyString = line.replace(/^(Key:|K:)/, '').trim();
    });
  });

  const hasMemberKey = Boolean(keyString.trim());
  document.body.classList.toggle('no-member-key', !hasMemberKey);

  if (title) {
    const h1 = document.createElement('h1');
    h1.className = 'song-title';
    h1.textContent = title;
    headerContainer.appendChild(h1);
  }
  if (artist) {
    const h2 = document.createElement('h2');
    h2.className = 'song-artist';
    h2.textContent = artist;
    headerContainer.appendChild(h2);
  }

  const topPanel = document.createElement('div');
  topPanel.className = 'top-control-panel';

  if (hasMemberKey) {
    const keyContainer = document.createElement('div');
    keyContainer.className = 'member-key-container';
    keyContainer.id = 'memberKeyContainer';
    keyString.split(/[\|,;]/).forEach(item => {
      const trimmed = item.trim();
      if (!trimmed) return;
      const parts = trimmed.split('=');
      let emoji = parts.length === 2 ? parts[0].trim() : trimmed.split(/\s/)[0];
      let name = parts.length === 2 ? parts[1].trim() : trimmed.substring(emoji.length
