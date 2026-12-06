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
  if (typeof songData === 'string' && songData.trim().length > 0) {
    try {
      injectLayout();
      buildLyrics();
      updateView();
      window.removeEventListener('resize', fixChordCollisions);
      window.addEventListener('resize', fixChordCollisions);
    } catch (err) {
      console.error("Lyrics renderer error:", err);
    }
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
      <div class="toggle-pill" id="fontWidget">
        Font: 
        <button onclick="changeFontSize(-0.1)">-</button>
        <span id="fontSizeLabel">100%</span>
        <button onclick="changeFontSize(0.1)">+</button>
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
  return /^[\(\[\{]?\s*(x\d+|\d+x|x\s*\d+|riff|repeat|x2|x4|outro|intro|solo|instrumental|\d+)\s*[\)\]\}]?$/i.test(textWithoutChords);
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

function formatCreditRoleLabel(rawRole) {
  const cleaned = rawRole.replace(/\s+by$/i, '').trim();
  if (/^lyrics?$/i.test(cleaned)) return 'Lyricist';
  if (/^(composed|composer)$/i.test(cleaned)) return 'Composer';
  if (/^(arranged|arranger)$/i.test(cleaned)) return 'Arranger';
  if (/^(produced|producer)$/i.test(cleaned)) return 'Producer';
  return cleaned;
}

function addCreditAssignment(creditsMap, personName, roleLabel) {
  const name = personName.trim();
  const role = roleLabel.trim();
  if (!name) return;

  if (!creditsMap.has(name)) {
    creditsMap.set(name, []);
  }
  const roles = creditsMap.get(name);
  if (role && !roles.includes(role)) {
    roles.push(role);
  }
}

function parseCreditLine(line, creditsMap) {
  const creditMatch = line.match(/^(Credits?|Lyrics|Composed(?:\s+by)?|Composer|Arranged(?:\s+by)?|Arranger|Produced(?:\s+by)?|Producer|Main\s+Artist|Artist\s+Credits?):\s*(.+)$/i);
  if (!creditMatch) return false;

  const rawRole = creditMatch[1].trim();
  const content = creditMatch[2].trim();
  if (!content) return true;

  if (/^credits?$/i.test(rawRole)) {
    content.split('|').forEach(part => {
      const segment = part.trim();
      if (!segment) return;
      const subMatch = segment.match(/^([^:]+):\s*(.+)$/);
      if (subMatch) {
        const roleLabel = formatCreditRoleLabel(subMatch[1]);
        subMatch[2].split(/,(?![^()]*\))/).forEach(person => {
          addCreditAssignment(creditsMap, person, roleLabel);
        });
      } else {
        segment.split(/,(?![^()]*\))/).forEach(person => {
          addCreditAssignment(creditsMap, person, '');
        });
      }
    });
  } else {
    const roleLabel = formatCreditRoleLabel(rawRole);
    content.split(/,(?![^()]*\))/).forEach(person => {
      addCreditAssignment(creditsMap, person, roleLabel);
    });
  }

  return true;
}

function toggleCreditsCard(btnEl) {
  const card = btnEl ? btnEl.closest('.song-credits-card') : document.querySelector('.song-credits-card');
  if (!card) return;
  const isCollapsed = card.classList.toggle('collapsed');
  btnEl.setAttribute('aria-expanded', String(!isCollapsed));
}

function toggleSettingsPanel(btnEl) {
  const panel = btnEl ? btnEl.closest('.top-control-panel') : document.querySelector('.top-control-panel');
  if (!panel) return;
  const isCollapsed = panel.classList.toggle('collapsed');
  btnEl.setAttribute('aria-expanded', String(!isCollapsed));
  if (!isCollapsed) {
    fixChordCollisions();
  }
}

function renderCreditsCard(creditsMap, container) {
  if (!creditsMap || creditsMap.size === 0 || !container) return;

  const card = document.createElement('section');
  card.className = 'song-credits-card collapsed';
  card.setAttribute('aria-label', 'Song Credits');

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'dropdown-toggle-btn song-credits-toggle';
  toggleBtn.setAttribute('aria-expanded', 'false');
  toggleBtn.onclick = function() { toggleCreditsCard(this); };
  toggleBtn.innerHTML = `<span>Song Credits</span><span class="dropdown-chevron" aria-hidden="true">▾</span>`;
  card.appendChild(toggleBtn);

  const list = document.createElement('div');
  list.className = 'song-credits-list';

  creditsMap.forEach((roles, personName) => {
    const row = document.createElement('div');
    row.className = 'song-credit-person-entry';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'song-credit-name';
    nameSpan.textContent = personName;
    row.appendChild(nameSpan);

    if (roles && roles.length > 0) {
      const rolesSpan = document.createElement('span');
      rolesSpan.className = 'song-credit-roles';
      rolesSpan.textContent = roles.join(' • ');
      row.appendChild(rolesSpan);
    }

    list.appendChild(row);
  });

  card.appendChild(list);
  container.appendChild(card);
}

function buildLyrics() {
  let headerContainer = document.getElementById('headerContainer');
  if (!headerContainer) {
    headerContainer = document.createElement('div');
    headerContainer.id = 'headerContainer';
    document.body.insertBefore(headerContainer, document.body.firstChild);
  }

  let lyricsContainer = document.getElementById('lyricsContainer');
  if (!lyricsContainer) {
    lyricsContainer = document.createElement('div');
    lyricsContainer.id = 'lyricsContainer';
    const footer = document.getElementById('stickyFooter');
    if (footer && footer.parentNode === document.body) {
      document.body.insertBefore(lyricsContainer, footer);
    } else {
      document.body.appendChild(lyricsContainer);
    }
  }

  lyricsContainer.innerHTML = '';
  headerContainer.innerHTML = '';

  let keyString = "";
  let title = "", artist = "", language = "Korean";
  let isEnglishOnly = false;
  let hasSongChords = false;
  const creditsMap = new Map();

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
      } else if (line.startsWith('Key:') || line.startsWith('K:')) {
        keyString = line.replace(/^(Key:|K:)/, '').trim();
      } else {
        parseCreditLine(line, creditsMap);
      }
    });

    if (!lineIsHeaderOrKey(lines)) {
      blockStr.trim().split('\n').forEach(l => {
        const line = l.trim();
        let val = "";
        if (line.startsWith('C:')) val = line.replace('C:', '').trim();
        else if (line.startsWith('H:')) val = line.replace('H:', '').trim();
        else if (line.startsWith('R:')) val = line.replace('R:', '').trim();
        else if (line.startsWith('E:')) val = line.replace('E:', '').trim();
        else if (line && !line.includes(':')) val = line;
        if (hasChordBrackets(val)) hasSongChords = true;
      });
    }
  });

  const hasMemberKey = Boolean(keyString.trim());
  const hasCredits = creditsMap.size > 0;
  const hasAnySettings = !isEnglishOnly || hasMemberKey || hasSongChords;
  const visibleDropdownCount = (hasCredits ? 1 : 0) + (hasAnySettings ? 1 : 0);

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

  if (visibleDropdownCount > 0) {
    const dropdownsRow = document.createElement('div');
    dropdownsRow.className = 'header-dropdowns-row' +
      (hasCredits && hasAnySettings ? ' has-credits' : '') +
      (visibleDropdownCount === 1 ? ' has-single-dropdown' : '');

    renderCreditsCard(creditsMap, dropdownsRow);

    if (hasAnySettings) {
      const topPanel = document.createElement('div');
      topPanel.className = 'top-control-panel collapsed';
      topPanel.setAttribute('aria-label', 'Song Settings');

      const settingsToggleBtn = document.createElement('button');
      settingsToggleBtn.type = 'button';
      settingsToggleBtn.className = 'dropdown-toggle-btn settings-toggle';
      settingsToggleBtn.setAttribute('aria-expanded', 'false');
      settingsToggleBtn.onclick = function() { toggleSettingsPanel(this); };
      settingsToggleBtn.innerHTML = `<span>Settings</span><span class="dropdown-chevron" aria-hidden="true">▾</span>`;
      topPanel.appendChild(settingsToggleBtn);

      const settingsBody = document.createElement('div');
      settingsBody.className = 'settings-panel-body';

      // 1. Lyrics section
      if (!isEnglishOnly) {
        const lyricsSection = document.createElement('div');
        lyricsSection.className = 'settings-section';
        lyricsSection.innerHTML = `
          <div class="settings-section-header">
            <span class="settings-section-title">Lyrics</span>
          </div>
          <div class="song-toolbar">
            <label class="toggle-pill"><input type="checkbox" id="showHangul" checked onchange="updateView()"> ${language}</label>
            <label class="toggle-pill"><input type="checkbox" id="showRoman" checked onchange="updateView()"> Romanized</label>
            <label class="toggle-pill"><input type="checkbox" id="showEnglish" checked onchange="updateView()"> English</label>
          </div>
        `;
        settingsBody.appendChild(lyricsSection);
      }

      // 2. Members section (tick box in section header + member key filter pills)
      if (hasMemberKey) {
        const membersSection = document.createElement('div');
        membersSection.className = 'settings-section';

        const membersHeader = document.createElement('div');
        membersHeader.className = 'settings-section-header';
        membersHeader.innerHTML = `
          <span class="settings-section-title">Members</span>
          <label class="header-checkbox-toggle">
            <input type="checkbox" id="showMember" checked onchange="updateView()">
            <span>Show</span>
          </label>
        `;
        membersSection.appendChild(membersHeader);

        const keyContainer = document.createElement('div');
        keyContainer.className = 'member-key-container';
        keyContainer.id = 'memberKeyContainer';

        keyString.split(/[\|,;]/).forEach(item => {
          const trimmed = item.trim();
          if (!trimmed) return;
          const parts = trimmed.split('=');
          let emoji = parts.length === 2 ? parts[0].trim() : trimmed.split(/\s/)[0];
          let name = parts.length === 2 ? parts[1].trim() : trimmed.substring(emoji.length).trim();

          const keyItem = document.createElement('span');
          keyItem.className = 'member-key-item';
          keyItem.setAttribute('data-emoji', emoji);
          keyItem.onclick = function() { toggleMemberFilter(emoji); };
          keyItem.innerHTML = `<span class="member-key-emoji">${emoji}</span> ${name}`;
          keyContainer.appendChild(keyItem);
        });

        membersSection.appendChild(keyContainer);
        settingsBody.appendChild(membersSection);
      }

      // 3. Chords section (tick box in section header + Transpose control)
      if (hasSongChords) {
        const chordsSection = document.createElement('div');
        chordsSection.className = 'settings-section';
        chordsSection.innerHTML = `
          <div class="settings-section-header">
            <span class="settings-section-title">Chords</span>
            <label class="header-checkbox-toggle">
              <input type="checkbox" id="showChords" checked onchange="updateView()">
              <span>Show</span>
            </label>
          </div>
          <div class="chord-subbar" id="chordSubbar">
            <div class="toggle-pill" id="transposeWidget">
              Transpose: 
              <button onclick="transpose(-1)">-</button>
              <span id="transposeLabel">0</span>
              <button onclick="transpose(1)">+</button>
            </div>
          </div>
        `;
        settingsBody.appendChild(chordsSection);
      }

      topPanel.appendChild(settingsBody);
      dropdownsRow.appendChild(topPanel);
    }

    headerContainer.appendChild(dropdownsRow);
  }

  let currentMember = "";

  blocks.forEach(blockStr => {
    const lines = blockStr.trim().split('\n');
    let section = "", member = "";
    let hangul = "", roman = "", english = "", chordOnly = "";

    lines.forEach(l => {
      const line = l.trim();
      if (line.startsWith('S:')) section = line.replace('S:', '').trim();
      else if (line.startsWith('M:')) member = line.replace('M:', '').trim();
      else if (line.startsWith('C:')) chordOnly = line.replace('C:', '').trim();
      else if (line.startsWith('H:')) hangul = line.replace('H:', '').trim();
      else if (line.startsWith('R:')) roman = line.replace('R:', '').trim();
      else if (line.startsWith('E:')) english = line.replace('E:', '').trim();
      else if (line && !line.includes(':')) {
        if (!hangul) hangul = line;
        else if (!roman) roman = line;
        else if (!english) english = line;
      }
    });

    if (lineIsHeaderOrKey(lines)) return;

    if (section) {
      const sectionDiv = document.createElement('div');
      sectionDiv.className = 'section-header';
      sectionDiv.textContent = section;
      lyricsContainer.appendChild(sectionDiv);
    }

    if (member) currentMember = member;
    else if (hangul || roman || english || chordOnly) member = currentMember;

    const isChordOnlyBlock = Boolean(chordOnly) || ((hangul || roman || english) && isChordOnlyText(hangul) && isChordOnlyText(roman) && isChordOnlyText(english));

    if (member || hangul || roman || english || chordOnly) {
      const blockDiv = document.createElement('div');
      blockDiv.className = 'line-block';
      if (member) blockDiv.setAttribute('data-member', member);
      if (isChordOnlyBlock) blockDiv.setAttribute('data-chord-only', 'true');

      blockDiv.innerHTML = `
        <div class="member-col"></div>
        <div class="content-col">
          ${chordOnly ? `<div class="lyric-line chord-only-line">${processInlineChords(chordOnly)}</div>` : ''}
          ${hangul ? `<div class="lyric-line hangul">${processInlineChords(hangul)}</div>` : ''}
          ${roman ? `<div class="lyric-line romanized">${processInlineChords(roman)}</div>` : ''}
          ${english ? `<div class="lyric-line english">${processInlineChords(english)}</div>` : ''}
        </div>
      `;
      lyricsContainer.appendChild(blockDiv);
    }
  });
}

function lineIsHeaderOrKey(lines) {
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^(Title:|Artist:|Key:|K:|Language:|Lang:|Credits?:|Lyrics?:|Composed(\s+by)?:|Composer:|Arranged(\s+by)?:|Arranger:|Produced(\s+by)?:|Producer:|Main\s+Artist:|Artist\s+Credits?:)/i.test(l)) {
      return true;
    }
  }
  return false;
}

function toggleMemberFilter(emoji) {
  activeMemberFilter = (activeMemberFilter === emoji) ? null : emoji;
  document.querySelectorAll('.member-key-item').forEach(item => {
    if (item.getAttribute('data-emoji') === emoji && activeMemberFilter) item.classList.add('active');
    else item.classList.remove('active');
  });
  document.querySelectorAll('.line-block').forEach(block => {
    block.style.opacity = (!activeMemberFilter || block.getAttribute('data-member') === activeMemberFilter) ? '1' : '0.35';
  });
  fixChordCollisions();
}

function updateMemberColumn(showMember) {
  if (document.body.classList.contains('no-member-key')) return;

  let lastMemberSeen = null;
  document.querySelectorAll('.line-block').forEach(block => {
    const col = block.querySelector('.member-col');
    if (!col) return;
    const member = block.getAttribute('data-member') || '';
    if (showMember) {
      col.style.display = 'block';
      if (member && member !== lastMemberSeen) {
        col.innerHTML = `<span class="member-prefix">${member}:</span>`;
        lastMemberSeen = member;
      } else {
        col.innerHTML = '';
      }
    } else {
      col.style.display = 'none';
      col.innerHTML = '';
      if (member) lastMemberSeen = member;
    }
  });
}

function normalizeLyricForCompare(el) {
  if (!el) return "";
  const clone = el.cloneNode(true);
  clone.querySelectorAll('.inline-chord').forEach(c => c.remove());
  return clone.textContent.replace(/[\s\u00A0_]+/g, ' ').trim().toLowerCase();
}

function updateView() {
  const memberOn = document.getElementById('showMember') ? document.getElementById('showMember').checked : true;
  const chordsOn = document.getElementById('showChords') ? document.getElementById('showChords').checked : true;
  const hangulOn = document.getElementById('showHangul') ? document.getElementById('showHangul').checked : true;
  const romanOn = document.getElementById('showRoman') ? document.getElementById('showRoman').checked : true;
  const englishOn = document.getElementById('showEnglish') ? document.getElementById('showEnglish').checked : true;

  document.body.classList.toggle('chords-disabled', !chordsOn);

  const keyContainer = document.getElementById('memberKeyContainer');
  if (keyContainer) keyContainer.classList.toggle('hidden', !memberOn);

  const chordSubbar = document.getElementById('chordSubbar');
  if (chordSubbar) chordSubbar.classList.toggle('hidden', !chordsOn);

  document.querySelectorAll('.line-block').forEach(block => {
    const isChordOnly = block.getAttribute('data-chord-only') === 'true';
    if (isChordOnly) {
      block.classList.toggle('hidden', !chordsOn);
      return;
    }

    const hangulEl = block.querySelector('.hangul');
    const romanEl = block.querySelector('.romanized');
    const englishEl = block.querySelector('.english');

    if (hangulEl) { hangulEl.classList.toggle('hidden', !hangulOn); hangulEl.classList.remove('primary-lyric'); }
    if (romanEl) { romanEl.classList.toggle('hidden', !romanOn); romanEl.classList.remove('primary-lyric'); }
    if (englishEl) { englishEl.classList.toggle('hidden', !englishOn); englishEl.classList.remove('primary-lyric'); }

    const checkedLines = [hangulEl, romanEl, englishEl].filter(el => el && !el.classList.contains('hidden'));
    const seenTexts = new Set();
    const visibleLines = [];

    checkedLines.forEach(el => {
      const normalized = normalizeLyricForCompare(el);
      if (normalized && seenTexts.has(normalized)) {
        el.classList.add('hidden');
      } else {
        if (normalized) seenTexts.add(normalized);
        visibleLines.push(el);
      }
    });

    if (visibleLines.length > 0) {
      visibleLines[0].classList.add('primary-lyric');
    }

    let chordRowAssigned = false;
    visibleLines.forEach(el => {
      const inlineChords = el.querySelectorAll('.inline-chord');
      if (chordsOn && !chordRowAssigned && inlineChords.length > 0) {
        inlineChords.forEach(c => c.classList.remove('hidden'));
        chordRowAssigned = true;
      } else {
        inlineChords.forEach(c => c.classList.add('hidden'));
      }
    });

    const blockVisibleLines = block.querySelectorAll('.lyric-line:not(.hidden)');
    block.classList.toggle('hidden', blockVisibleLines.length === 0);
  });

  updateMemberColumn(memberOn);
  fixChordCollisions();
}

function fixChordCollisions() {
  setTimeout(() => {
    const lines = document.querySelectorAll('.lyric-line');
    const minSpacing = 6;

    lines.forEach(line => {
      const chords = line.querySelectorAll('.inline-chord');
      chords.forEach(chord => {
        chord.style.transform = 'none';
      });
    });

    lines.forEach(line => {
      let lastChordRightEdge = -9999;
      let lastChordTop = -9999;
      const activeChords = line.querySelectorAll('.inline-chord:not(.hidden)');

      activeChords.forEach(chord => {
        const rect = chord.getBoundingClientRect();

        if (Math.abs(rect.top - lastChordTop) > 12) {
          lastChordRightEdge = -9999;
          lastChordTop = rect.top;
        }

        if (rect.left < lastChordRightEdge) {
          const shiftAmount = lastChordRightEdge - rect.left;
          chord.style.transform = `translateX(${shiftAmount}px)`;
          lastChordRightEdge = rect.right + shiftAmount + minSpacing;
        } else {
          lastChordRightEdge = rect.right + minSpacing;
        }
      });
    });
  }, 25);
}
