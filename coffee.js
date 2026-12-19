/* One preset source in inert HTML templates; all visible and shared values derive from state. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const fields = Object.fromEntries(['coffee', 'water', 'ice', 'ratio', 'ice-ratio', 'temperature'].map(key => [key, $('brew-' + key)]));
  const picker = $('brew-preset');
  let source, defaults, state;
  let pictureFile = null;
  let pictureVersion = 0;
  let pictureTimer;
  let downloadUrl;
  let sharing = false;
  let copyFeedbackTimer;
  let urlTimer;
  let timerStart = null;
  let timerElapsed = 0;
  let timerTick;
  let currentStep = -1;
  const params = new URLSearchParams(location.search);
  const format = value => String(Math.round(value * 10) / 10);
  // Water, ice and pours are poured on a scale, so they show whole grams.
  const grams = value => String(Math.round(value));
  const precise = value => String(Math.round(value * 100) / 100);
  const value = key => source.querySelector(`[data-recipe-spec="${key}"] [data-recipe-value]`)?.dataset.recipeValue || '';
  const hasIce = () => state.iceRatio !== null;
  // Compare at link precision so float leftovers (249 / 16.6 * 16.6) do not count as a change.
  const same = (a, b) => typeof a === 'number' && typeof b === 'number' ? precise(a) === precise(b) : a === b;
  const dirty = () => Object.keys(defaults).some(key => !same(state[key], defaults[key]));
  const masses = () => ({coffee: state.coffee, water: state.coffee * state.ratio, ice: state.coffee * (state.iceRatio || 0)});

  function loadPreset() {
    source = $('preset-' + picker.value).content;
    const iceRatio = source.querySelector('[data-recipe-ice-value]')?.dataset.recipeIceValue;
    defaults = {coffee: 15, ratio: Number(value('ratio')), iceRatio: iceRatio ? Number(iceRatio) : null, temperature: value('temperature')};
    state = {...defaults};
    $('preset-description').textContent = source.querySelector('.tagline')?.textContent.trim() || '';
    $('brew-equipment').textContent = value('brewer');
    $('brew-grind').textContent = value('grind');
    $('grind-row').hidden = !value('grind');
    const note = source.querySelector('.recipe-note')?.textContent.trim().replace(/^note\s*/, '') || '';
    $('brew-note').textContent = note;
    $('brew-note').hidden = !note;
    $('ice-field').hidden = $('ice-ratio-field').hidden = !hasIce();
    fields.ice.disabled = fields['ice-ratio'].disabled = !hasIce();
    clearErrors();
    render();
  }

  function clearErrors() {
    Object.values(fields).forEach(input => { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); });
    $('brew-error').textContent = '';
    syncShareControls();
  }

  function render(skip) {
    const amounts = masses();
    const bloom = Math.min(amounts.water, amounts.coffee * 2.5);
    // Pours are scale readings: each names the running total to pour up to.
    const calculations = {
      bloom: `${grams(bloom)}g`,
      'second-pour': `${grams(bloom + (amounts.water - bloom) / 2)}g`,
      'total-water': `${grams(amounts.water)}g`,
      ice: `${grams(amounts.ice)}g`
    };
    const values = {...amounts, ratio: state.ratio, 'ice-ratio': state.iceRatio ?? 8, temperature: state.temperature};
    Object.entries(fields).forEach(([key, input]) => {
      if (input !== skip) input.value = key === 'temperature' ? values[key] : ['water', 'ice'].includes(key) ? grams(values[key]) : format(values[key]);
    });
    $('reset-brew').disabled = !dirty() && !Object.values(fields).some(field => field.hasAttribute('aria-invalid'));
    $('brew-summary').textContent = [`${format(amounts.coffee)}g\u00a0coffee`, `${grams(amounts.water)}g\u00a0water`, hasIce() && `${grams(amounts.ice)}g\u00a0ice`, `${state.temperature}°c`].filter(Boolean).join('\u00a0· ');
    // Replace original quantities in a single pass, preventing cascading replacements.
    const replacements = {[value('coffee') + 'g']: format(amounts.coffee) + 'g', [value('water') + 'g']: grams(amounts.water) + 'g', [value('temperature') + '℃']: state.temperature + '°c'};
    const steps = [...source.querySelectorAll('.recipe-method > li')].map(step => {
      const clone = step.cloneNode(true);
      const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) node.textContent = node.textContent.replace(/\d+(?:\.\d+)?(?:[–-]\d+(?:\.\d+)?)?(?:g|℃)/g, match => replacements[match] || match);
      // Fill calculated slots after substitution so a computed value is never replaced again.
      clone.querySelectorAll('[data-recipe-calculation]').forEach(slot => {
        slot.textContent = calculations[slot.dataset.recipeCalculation] || '';
      });
      return clone;
    });
    $('brew-method').replaceChildren(...steps);
    $('brew-method').classList.toggle('is-timed', steps.some(step => step.querySelector('.recipe-time')));
    syncTimer(false);
    preparePicture();
    $('share-feedback').textContent = '';
    clearDownload();
    syncUrl();
  }

  // The address holds the current recipe, so a reload keeps it and the link can be sent.
  const recipeKeys = ['preset', 'coffee', 'ratio', 'ice-ratio', 'temp'];
  // The address stays short for the untouched first preset; a shared link always names its preset.
  function recipeQuery(base = '', forSharing = false) {
    const query = new URLSearchParams(base);
    recipeKeys.forEach(key => query.delete(key));
    if (forSharing || picker.value !== picker.options[0].value || dirty()) query.set('preset', picker.value);
    if (dirty()) {
      query.set('coffee', precise(state.coffee));
      query.set('ratio', precise(state.ratio));
      if (hasIce()) query.set('ice-ratio', precise(state.iceRatio));
      query.set('temp', state.temperature.replace('–', '-'));
    }
    const text = query.toString();
    return text ? '?' + text : '';
  }

  function writeUrl() {
    clearTimeout(urlTimer);
    urlTimer = null;
    // Other parameters, such as campaign tags, stay in the address untouched.
    try { history.replaceState(history.state, '', location.pathname + recipeQuery(location.search) + location.hash); } catch (_) { /* the address stays as it was */ }
  }

  function syncUrl() {
    clearTimeout(urlTimer);
    // Debounced: Safari throws when replaceState runs too often while typing.
    urlTimer = setTimeout(writeUrl, 250);
  }

  function initialPreset() {
    const options = [...picker.options].map(option => option.value);
    let stored = null;
    try { stored = localStorage.getItem('coffee-preset'); } catch (_) { /* storage blocked */ }
    return [params.get('preset'), stored].find(key => options.includes(key)) || picker.value;
  }

  // Values from a shared link apply only alongside a valid preset; invalid ones keep the preset's value.
  function applyLinkValues() {
    if (params.get('preset') !== picker.value) return;
    const read = (name, max) => {
      const text = (params.get(name) || '').trim();
      // Links store two decimals, so allow the rounding a stored value can carry above the limit.
      return /^\d+(?:\.\d+)?$/.test(text) && Number(text) <= max + 0.005 ? Number(text) : null;
    };
    const ratio = read('ratio', Number(fields.ratio.max));
    const iceRatio = hasIce() ? read('ice-ratio', Number(fields['ice-ratio'].max)) : null;
    // A water or ice edit can push coffee past its own field limit, so allow what those limits imply.
    const waterRatio = ratio ?? state.ratio, meltRatio = iceRatio ?? state.iceRatio;
    const coffee = read('coffee', Math.max(Number(fields.coffee.max),
      waterRatio > 0 ? Number(fields.water.max) / waterRatio : 0,
      hasIce() && meltRatio > 0 ? Number(fields.ice.max) / meltRatio : 0));
    const temperature = (params.get('temp') || '').trim();
    if (coffee !== null) state.coffee = coffee;
    if (ratio !== null) state.ratio = ratio;
    if (iceRatio !== null) state.iceRatio = iceRatio;
    if (validTemperature(temperature)) state.temperature = temperature.replace(/\s*[–-]\s*/, '–');
    render();
  }

  // Brew timer: counts up from the first timed pour and follows the method's times.
  const elapsed = () => timerStart === null ? timerElapsed : (performance.now() - timerStart) / 1000;
  const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const stepSeconds = text => text.split(':').reduce((total, part) => total * 60 + Number(part), 0);

  function syncTimer(announce) {
    const list = $('brew-method');
    const timed = list.classList.contains('is-timed');
    const running = timerStart !== null;
    const following = running || timerElapsed > 0;
    $('brew-timer').hidden = !timed;
    $('timer-toggle').textContent = running ? 'stop' : following ? 'reset timer' : 'start timer';
    $('brew-clock').textContent = clock(elapsed());
    $('brew-clock').classList.toggle('is-running', running);
    list.classList.toggle('is-following', timed && following);
    let current = -1;
    if (timed && following) {
      [...list.children].forEach((step, index) => {
        const time = step.querySelector('.recipe-time');
        if (time && stepSeconds(time.textContent) <= elapsed()) current = index;
      });
    }
    [...list.children].forEach((step, index) => {
      step.classList.toggle('is-current', index === current);
      if (index === current) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    });
    // Only announcing calls record the step, so an edit landing between ticks cannot swallow an announcement.
    if (!announce) return;
    if (current !== currentStep && current >= 0) {
      const step = list.children[current].cloneNode(true);
      step.querySelector('.recipe-time')?.append(' ');
      $('brew-feedback').textContent = step.textContent.trim();
    }
    currentStep = current;
  }

  function stopTicking() {
    clearInterval(timerTick);
    timerTick = null;
  }

  function toggleTimer() {
    if (timerStart !== null) {
      timerElapsed = elapsed();
      timerStart = null;
      stopTicking();
    } else if (timerElapsed > 0) {
      timerElapsed = 0;
    } else {
      timerStart = performance.now();
      // On a phone the method sits below the fold; bring the clock and every step into view.
      if ($('brew-method').getBoundingClientRect().bottom > window.innerHeight) $('brew-timer').scrollIntoView({block: 'start'});
      timerTick = setInterval(() => syncTimer(true), 250);
    }
    syncTimer(true);
  }

  function resetTimer() {
    stopTicking();
    timerStart = null;
    timerElapsed = 0;
    currentStep = -1;
  }

  function validTemperature(text) {
    if (!/^\d+(?:\.\d+)?(?:\s*[–-]\s*\d+(?:\.\d+)?)?$/.test(text)) return false;
    const parts = text.split(/[–-]/).map(Number);
    return parts.every(n => n >= 0 && n <= 100) && (parts.length === 1 || parts[0] <= parts[1]);
  }

  function update(key, input) {
    const text = input.value.trim();
    const number = Number(text);
    const zeroRatioConflict = (key === 'water' && state.ratio === 0 && number !== 0) ||
      (key === 'ice' && state.iceRatio === 0 && number !== 0);
    const valid = key === 'temperature' ? validTemperature(text) :
      text !== '' && Number.isFinite(number) && number >= 0 && number <= Number(input.max) && !zeroRatioConflict;
    if (!valid) {
      input.setAttribute('aria-invalid', 'true');
      if (key !== 'temperature') input.setAttribute('aria-describedby', 'brew-error');
      $('brew-error').textContent = key === 'temperature' ? '' : zeroRatioConflict ?
        `${key} must be 0 when its ratio is 0.` : `enter a value from 0 to ${input.max}.`;
      syncShareControls();
      $('reset-brew').disabled = false;
      return;
    }
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    if (!Object.values(fields).some(field => field.hasAttribute('aria-invalid'))) clearErrors();
    if (key === 'coffee') state.coffee = number;
    if (key === 'water') state.coffee = state.ratio === 0 ? 0 : number / state.ratio;
    if (key === 'ice') state.coffee = state.iceRatio === 0 ? 0 : number / state.iceRatio;
    if (key === 'ratio') state.ratio = number;
    if (key === 'ice-ratio') state.iceRatio = number;
    if (key === 'temperature') state.temperature = text.replace(/\s*[–-]\s*/, '–');
    // Keep a different field's unfinished input intact until it is corrected.
    const invalidValues = Object.values(fields).filter(field => field.hasAttribute('aria-invalid')).map(field => [field, field.value]);
    render(input);
    invalidValues.forEach(([field, val]) => { field.value = val; });
  }

  function recipeText(shortLink = false) {
    const amounts = masses();
    const lines = [source.querySelector('.heading').textContent.trim(), '', `brewer: ${value('brewer')}`, `coffee: ${format(amounts.coffee)}g`, `water: ${grams(amounts.water)}g`];
    if (hasIce()) lines.push(`ice: ${grams(amounts.ice)}g`);
    lines.push(`ratio: 1:${format(state.ratio)}${hasIce() ? ':' + format(state.iceRatio) : ''}`, `water temperature: ${state.temperature}°c`);
    if (value('grind')) lines.push(`grind: ${value('grind')}`);
    lines.push('', 'method');
    $('brew-method').querySelectorAll('li').forEach((step, i) => {
      const clone = step.cloneNode(true);
      const time = clone.querySelector('.recipe-time');
      if (time) time.append(' ');
      lines.push(`${i + 1}. ${clone.textContent.trim()}`);
    });
    if ($('brew-note').textContent) lines.push('', 'note: ' + $('brew-note').textContent);
    lines.push('', 'from: alex-markin.com/coffee' + (shortLink ? '' : recipeQuery('', true)));
    return lines.join('\n') + '\n';
  }

  function syncShareControls() {
    const invalid = Object.values(fields).some(field => field.hasAttribute('aria-invalid'));
    $('copy-text').disabled = invalid || sharing;
    // Keep the invoking element active while the native share sheet is open so
    // browsers can retain it as the popover anchor instead of falling back.
    $('share-picture').disabled = invalid || !pictureFile;
  }

  function clearDownload() {
    $('save-share').hidden = true;
    $('save-share').removeAttribute('href');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = null;
  }

  // Prepare the PNG before the choice is clicked. Native share must be called
  // directly from that click, without waiting for fonts or canvas encoding.
  function preparePicture() {
    pictureFile = null;
    const version = ++pictureVersion;
    clearTimeout(pictureTimer);
    syncShareControls();
    pictureTimer = setTimeout(async () => {
      try {
        await document.fonts.ready;
        if (version !== pictureVersion) return;
        const text = recipeText(true);
        const key = picker.value;
        const blob = await recipePicture(text);
        if (version !== pictureVersion) return;
        pictureFile = new File([blob], `coffee-${key}.png`, {type: 'image/png'});
        syncShareControls();
      } catch (_) {
        if (version === pictureVersion) {
          $('share-feedback').textContent = 'picture unavailable. you can still copy as text.';
        }
      }
    }, 120);
  }

  function recipePicture(text) {
    const style = getComputedStyle(document.body);
    const token = name => style.getPropertyValue(name).trim();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.reject(new Error('canvas unavailable'));
    const width = 1080, padding = 72;
    const mono = token('--mono'), serif = token('--serif');
    // A 2x rendering of the site's type scale, laid out independently of viewport.
    const font = (role, family, weight = 400) => `${weight} ${parseFloat(token(role)) * (token(role).endsWith('rem') ? parseFloat(getComputedStyle(document.documentElement).fontSize) : 1) * 2}px ${family}`;
    const bodyFont = font('--fs-body', serif);
    const titleFont = font('--fs-body', mono, 500);
    const metaFont = font('--fs-heading', mono, 500);
    const bodySize = parseFloat(bodyFont.split(' ')[1]);
    const lineHeight = bodySize * 1.55;
    const layout = [];
    let y = padding;
    function addWrapped(line, face, color, gap = 0) {
      ctx.font = face;
      let current = '';
      for (const word of line.split(/\s+/)) {
        const candidate = current ? current + ' ' + word : word;
        if (current && ctx.measureText(candidate).width > width - padding * 2) {
          layout.push({text: current, y, face, color});
          y += lineHeight;
          current = word;
        } else current = candidate;
      }
      if (current) { layout.push({text: current, y, face, color}); y += lineHeight; }
      y += gap;
    }
    addWrapped('coffee calculator', metaFont, token('--accent'), 16);
    const lines = text.trim().split('\n');
    lines.forEach((line, index) => {
      if (!line) { y += 24; return; }
      const annotation = line === 'method' || line.startsWith('from:');
      addWrapped(line.replace(/^from: /, ''), index === 0 ? titleFont : annotation ? metaFont : bodyFont,
        index === 0 ? token('--ink-bright') : annotation ? token('--accent') : token('--ink'), /^\d+\./.test(line) ? 10 : 0);
    });
    canvas.width = width;
    canvas.height = Math.ceil(y + padding);
    ctx.fillStyle = token('--bg');
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = 'top';
    layout.forEach(line => {
      ctx.font = line.face;
      ctx.fillStyle = line.color;
      ctx.fillText(line.text, padding, line.y);
    });
    // Drop the uncompressed backing store as soon as encoding completes,
    // including failures. Only the small PNG/File needs to stay share-ready.
    return new Promise((resolve, reject) => {
      const release = () => { canvas.width = canvas.height = 0; };
      try {
        canvas.toBlob(blob => {
          release();
          if (blob) resolve(blob);
          else reject(new Error('image encoding failed'));
        }, 'image/png');
      } catch (error) {
        release();
        reject(error);
      }
    });
  }

  function offerDownload(file, message, startDownload = false) {
    clearDownload();
    downloadUrl = URL.createObjectURL(file);
    const link = $('save-share');
    link.href = downloadUrl;
    link.download = file.name;
    link.textContent = 'save picture';
    link.hidden = false;
    $('share-feedback').textContent = message;
    if (startDownload) link.click();
  }

  async function copyRecipeText() {
    if ($('copy-text').disabled) return;
    const text = recipeText();
    clearDownload();
    $('share-feedback').textContent = '';
    sharing = true;
    syncShareControls();
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        try { await navigator.clipboard.writeText(text); copied = true; }
        catch (_) { /* try the browser's legacy clipboard path below */ }
      }
      if (!copied) {
        const area = document.createElement('textarea');
        area.value = text;
        area.className = 'sr-only';
        document.body.append(area);
        try {
          area.focus({preventScroll: true});
          area.select();
          copied = document.execCommand('copy');
        } finally { area.remove(); }
      }
      if (copied) {
        const button = $('copy-text');
        clearTimeout(copyFeedbackTimer);
        $('copy-text-label').textContent = 'copied';
        copyFeedbackTimer = setTimeout(() => { $('copy-text-label').textContent = 'copy as text'; }, 1000);
      } else {
        $('share-feedback').textContent = 'copy unavailable. select and copy the recipe text on this page.';
      }
    } catch (_) {
      $('share-feedback').textContent = 'copy unavailable. select and copy the recipe text on this page.';
    } finally {
      sharing = false;
      syncShareControls();
      $('copy-text').focus({preventScroll: true});
    }
  }

  async function shareRecipePicture() {
    if (sharing || $('share-picture').disabled || !pictureFile) return;
    const title = source.querySelector('.heading').textContent.trim();
    const file = pictureFile;
    const data = {title, files: [file]};
    const supported = typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' && navigator.canShare({files: [file]});
    clearDownload();
    $('share-feedback').textContent = '';
    if (!supported) {
      offerDownload(file, 'native sharing is unavailable here. your recipe is ready to save.', true);
      return;
    }
    sharing = true;
    try {
      syncShareControls();
      await navigator.share(data);
    } catch (error) {
      if (error.name !== 'AbortError') offerDownload(file, 'sharing could not open. try again or save your recipe.');
    } finally {
      sharing = false;
      syncShareControls();
      $('share-picture').focus({preventScroll: true});
    }
  }

  Object.entries(fields).forEach(([key, input]) => {
    input.addEventListener('input', () => update(key, input));
    if (key === 'temperature') return;
    input.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const increment = (event.shiftKey ? {coffee: 0.1, water: 1, ice: 1, ratio: 0.1, 'ice-ratio': 0.1} :
        {coffee: 1, water: 25, ice: 25, ratio: 0.5, 'ice-ratio': 0.5})[key];
      const next = Math.round((Number(input.value) + (event.key === 'ArrowUp' ? increment : -increment)) * 10) / 10;
      if (next >= 0 && next <= Number(input.max)) {
        input.value = format(next);
        update(key, input);
      }
    });
  });
  picker.addEventListener('change', () => {
    try { localStorage.setItem('coffee-preset', picker.value); } catch (_) { /* storage blocked: nothing to remember */ }
    resetTimer();
    loadPreset();
  });
  $('timer-toggle').addEventListener('click', toggleTimer);
  $('reset-brew').addEventListener('click', () => {
    loadPreset();
    $('brew-feedback').textContent = 'preset restored';
  });
  $('copy-text').addEventListener('click', copyRecipeText);
  $('share-picture').addEventListener('click', shareRecipePicture);
  window.addEventListener('pagehide', () => {
    if (urlTimer) writeUrl(); // Keep an edit made just before leaving.
    clearDownload();
    clearTimeout(pictureTimer);
    clearTimeout(copyFeedbackTimer);
    ++pictureVersion; // An encoder finishing after departure cannot publish stale state.
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    $('copy-text-label').textContent = 'copy as text';
    if (!pictureFile) preparePicture();
  });
  // Keep the screen on while the recipe is visible; browsers release the lock when the tab hides.
  async function keepAwake() {
    if (document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    try { await navigator.wakeLock.request('screen'); } catch (_) { /* unsupported or denied: the screen sleeps as usual */ }
  }
  document.addEventListener('visibilitychange', keepAwake);
  keepAwake();
  picker.value = initialPreset();
  loadPreset();
  applyLinkValues();
  $('coffee-app').hidden = false;
})();
