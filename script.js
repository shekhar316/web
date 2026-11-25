/* ==========================================================================
   Interactive Questionnaire — application logic
   --------------------------------------------------------------------------
   Everything the user sees (questions, options, titles, button labels) is read
   from questions.json. This file contains NO question-specific logic.

   Sections
     1. Constants & defaults
     2. Small DOM helpers
     3. Configuration loading + validation
     4. Application state
     5. Screen transitions
     6. Option behaviors (normal / runaway / disabled / changeText)
     7. Screen renderers (welcome / question / completion / error)
     8. Navigation & answer handling
     9. Bootstrap
   ========================================================================== */

(() => {
  'use strict';

  /* ======================================================================
     1. Constants & defaults
     ====================================================================== */

  const CONFIG_URL = 'questions.json';

  /** Delay between choosing an answer and moving on (lets the user see the selection). */
  const ANSWER_DELAY_MS = 450;

  /** Transition names that have matching CSS rules in style.css. */
  const TRANSITIONS = ['slide', 'fade', 'zoom', 'flip', 'none'];

  /** Fallback values used whenever a field is missing or invalid in questions.json. */
  const DEFAULTS = {
    websiteTitle: 'Questionnaire',
    welcomeTitle: 'Welcome',
    welcomeDescription: '',
    startButtonText: 'Start',
    backButtonText: 'Back',
    questionCounterText: 'Question {current} of {total}',
    progressIndicator: true,
    fallingHearts: false, // decorative hearts dropping in the background (opt-in via JSON)
    transition: 'slide',
    transitionDuration: 260, // ms, applied to both the "leave" and "enter" halves
    completion: {
      title: 'Completed',
      description: '',
      buttonText: 'Restart',
    },
    // Shown only when the configuration cannot be loaded at all
    error: {
      title: 'Unable to load the questionnaire',
      description: 'The configuration file could not be loaded or contains no valid questions.',
      fileHint: 'Opening index.html directly from disk blocks file loading in most browsers. Serve the folder with a local web server (see README.md).',
      retryButtonText: 'Try again',
    },
  };

  /* ======================================================================
     2. Small DOM helpers
     ====================================================================== */

  /**
   * Create an element. Text is always inserted with textContent (never innerHTML),
   * so JSON content can never inject markup.
   */
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === false || value == null) continue;
      if (key === 'text') node.textContent = value;
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of [].concat(children)) {
      if (child) node.append(child);
    }
    return node;
  }

  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const rectsOverlap = (a, b, pad = 0) =>
    a.left < b.right + pad && a.right > b.left - pad &&
    a.top < b.bottom + pad && a.bottom > b.top - pad;

  /** Distance from a point to a rectangle (0 when the point is inside). */
  function distanceToRect(x, y, r) {
    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    return Math.hypot(dx, dy);
  }

  /* ======================================================================
     3. Configuration loading + validation
     ====================================================================== */

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = (v, fallback) => (typeof v === 'string' && v.trim() !== '' ? v : fallback);

  /** Fetch questions.json and return a fully validated config object. */
  async function loadConfig() {
    const response = await fetch(CONFIG_URL, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status} while loading ${CONFIG_URL}`);
    return normalizeConfig(await response.json());
  }

  /**
   * Turn whatever the JSON contained into a safe, complete config.
   * Missing/invalid fields fall back to DEFAULTS; invalid questions/options are
   * skipped with a console warning. Throws only if no usable question remains.
   */
  function normalizeConfig(raw) {
    const src = isObject(raw) ? raw : {};
    const comp = isObject(src.completion) ? src.completion : {};

    const duration = Number(src.transitionDuration);
    const usedQuestionIds = new Set();

    const questions = (Array.isArray(src.questions) ? src.questions : [])
      .map((q, qi) => normalizeQuestion(q, qi, usedQuestionIds))
      .filter(Boolean);

    if (questions.length === 0) throw new Error('questions.json contains no valid questions');

    return {
      websiteTitle: text(src.websiteTitle, DEFAULTS.websiteTitle),
      welcomeTitle: text(src.welcomeTitle, DEFAULTS.welcomeTitle),
      welcomeDescription: text(src.welcomeDescription, DEFAULTS.welcomeDescription),
      startButtonText: text(src.startButtonText, DEFAULTS.startButtonText),
      backButtonText: text(src.backButtonText, DEFAULTS.backButtonText),
      questionCounterText: text(src.questionCounterText, DEFAULTS.questionCounterText),
      progressIndicator: typeof src.progressIndicator === 'boolean' ? src.progressIndicator : DEFAULTS.progressIndicator,
      fallingHearts: typeof src.fallingHearts === 'boolean' ? src.fallingHearts : DEFAULTS.fallingHearts,
      transition: TRANSITIONS.includes(src.transition) ? src.transition : DEFAULTS.transition,
      transitionDuration: Number.isFinite(duration) ? Math.min(Math.max(duration, 0), 1500) : DEFAULTS.transitionDuration,
      questions,
      completion: {
        title: text(comp.title, DEFAULTS.completion.title),
        description: text(comp.description, DEFAULTS.completion.description),
        buttonText: text(comp.buttonText, DEFAULTS.completion.buttonText),
      },
    };
  }

  function normalizeQuestion(q, index, usedIds) {
    if (!isObject(q) || !text(q.question)) {
      console.warn(`[questionnaire] Skipping question #${index + 1}: missing "question" text.`);
      return null;
    }

    // Question ids must be unique because answers are stored by id.
    let id = String(q.id ?? index + 1);
    while (usedIds.has(id)) id += '_';
    usedIds.add(id);

    if (q.type !== undefined && q.type !== 'single-choice') {
      console.warn(`[questionnaire] Question "${id}": unsupported type "${q.type}", using "single-choice".`);
    }

    const usedOptionIds = new Set();
    const options = (Array.isArray(q.options) ? q.options : [])
      .map((o, oi) => normalizeOption(o, oi, id, usedOptionIds))
      .filter(Boolean);

    if (options.length === 0) {
      console.warn(`[questionnaire] Skipping question "${id}": no valid options.`);
      return null;
    }

    // Safety net: if every option is disabled the user could never continue.
    if (options.every((o) => o.behavior === 'disabled')) {
      console.warn(`[questionnaire] Question "${id}": all options are disabled; enabling them.`);
      options.forEach((o) => { o.behavior = 'normal'; });
    }

    return { id, question: q.question, type: 'single-choice', options };
  }

  function normalizeOption(o, index, questionId, usedIds) {
    if (!isObject(o) || !text(o.text)) {
      console.warn(`[questionnaire] Question "${questionId}": skipping option #${index + 1} without "text".`);
      return null;
    }

    let id = String(o.id ?? String.fromCharCode(65 + (index % 26)) + (index >= 26 ? index : ''));
    while (usedIds.has(id)) id += '_';
    usedIds.add(id);

    let behavior = o.behavior === undefined ? 'normal' : o.behavior;
    if (!Object.hasOwn(BEHAVIORS, behavior)) {
      console.warn(`[questionnaire] Option "${id}" in question "${questionId}": unknown behavior "${behavior}", using "normal".`);
      behavior = 'normal';
    }

    const alternateTexts = Array.isArray(o.alternateTexts)
      ? o.alternateTexts.filter((t) => typeof t === 'string' && t.trim() !== '')
      : [];
    if (behavior === 'changeText' && alternateTexts.length === 0) {
      console.warn(`[questionnaire] Option "${id}" in question "${questionId}": "changeText" needs a non-empty "alternateTexts" array.`);
    }

    // Optional popup for runaway buttons: { afterClicks, title, text, buttonText }
    let alertCfg = null;
    if (isObject(o.alert) && (text(o.alert.title) || text(o.alert.text))) {
      const afterClicks = Math.floor(Number(o.alert.afterClicks));
      alertCfg = {
        afterClicks: Number.isFinite(afterClicks) && afterClicks >= 1 ? afterClicks : 5,
        title: text(o.alert.title, ''),
        text: text(o.alert.text, ''),
        buttonText: text(o.alert.buttonText, 'OK'),
      };
    }

    const maxEscapes = Number(o.maxEscapes);
    return {
      id,
      text: o.text,
      behavior,
      alert: alertCfg,
      alternateTexts,
      maxEscapes: Number.isFinite(maxEscapes) && maxEscapes >= 1 ? Math.floor(maxEscapes) : undefined,
    };
  }

  /* ======================================================================
     4. Application state
     ====================================================================== */

  const app = document.getElementById('app');

  const state = {
    config: null,
    view: 'loading',     // 'loading' | 'welcome' | 'question' | 'complete' | 'error'
    index: 0,            // index of the current question
    answers: {},         // { [questionId]: optionId }  <- the stored result
    busy: false,         // true during transitions / answer submission (blocks double input)
    cleanups: [],        // teardown callbacks for the current screen (listeners, etc.)
  };

  const runCleanups = () => {
    state.cleanups.forEach((fn) => fn());
    state.cleanups = [];
  };

  /* ======================================================================
     5. Screen transitions
     ====================================================================== */

  /**
   * Replace the current screen with `screen`.
   * 1. The old screen plays its "leaving" animation.
   * 2. The new screen is mounted and plays its "entering" animation.
   * `direction` ('forward' | 'back') lets directional transitions (slide, flip) reverse.
   * The animation style comes from <html data-transition> and CSS (see style.css §7).
   */
  function swapScreen(screen, direction = 'forward') {
    state.busy = true;

    const duration = prefersReducedMotion() || state.config?.transition === 'none'
      ? 0
      : (state.config?.transitionDuration ?? DEFAULTS.transitionDuration);

    const old = app.querySelector('.screen');

    const enter = () => {
      app.replaceChildren(screen);
      if (duration > 0) screen.classList.add('entering', direction);
      // Move focus to the heading so screen readers announce the new screen.
      const heading = screen.querySelector('[data-autofocus]');
      if (heading) heading.focus({ preventScroll: true });

      window.setTimeout(() => {
        screen.classList.remove('entering', direction);
        state.busy = false;
      }, duration);
    };

    if (old && duration > 0) {
      old.classList.add('leaving', direction);
      window.setTimeout(enter, duration);
    } else {
      enter();
    }
  }

  /* ======================================================================
     6. Option behaviors
     --------------------------------------------------------------------
     A behavior is a function:  (context) => { beforeSelect?(event) => boolean }
       context = { button, slot, option, screen, addCleanup }
     `beforeSelect` runs on click; returning false cancels the selection.
     To add a new behavior, add one entry to BEHAVIORS (and use its name in JSON).
     ====================================================================== */

  // Runaway tuning (all distances in px)
  const RUNAWAY = {
    defaultMaxEscapes: Infinity, // by default the button NEVER gives up (set "maxEscapes" on an option to opt in)
    triggerDistance: 70,    // mouse closer than this triggers an escape
    cooldown: 520,          // min. time between escapes (>= CSS transition so measurements are stable)
    clickGrace: 600,        // clicks right after an escape belong to the same gesture; ignore them
    viewportMargin: 12,
    obstaclePadding: 10,
    minMove: 120,           // new position must be at least this far from the old one
    minPointerDistance: 140,// ...and at least this far from the pointer
    attempts: 50,           // random positions tried per escape
  };

  const BEHAVIORS = {
    /** Plain clickable button. */
    normal: () => ({}),

    /** Never selectable. The native `disabled` attribute also removes it from tab order. */
    disabled: ({ button }) => {
      button.disabled = true;
      return { beforeSelect: () => false };
    },

    runaway: createRunawayBehavior,
    changeText: createChangeTextBehavior,
  };

  /**
   * runaway — the button jumps to a random free spot in the viewport when the mouse
   * approaches, or when the user presses/taps/activates it.
   *
   * Movement is done by translating the option's slot (CSS transition animates it),
   * so layout never changes and the sibling options stay where they are.
   * It can never be selected, unless the option sets "maxEscapes" in the JSON; then it
   * returns home and becomes a normal button after that many escapes.
   *
   * Optional "alert" in the JSON ({ afterClicks, title, text, buttonText }) shows a popup
   * on every Nth click/tap attempt on the button.
   */
  function createRunawayBehavior({ button, slot, option, screen, addCleanup }) {
    const maxEscapes = option.maxEscapes ?? RUNAWAY.defaultMaxEscapes;
    let tx = 0;
    let ty = 0;
    let escapes = 0;
    let lastEscape = 0;
    let tamed = false;
    let attempts = 0; // click / tap / keyboard attempts on this button

    slot.classList.add('is-runaway');

    const setOffset = (x, y) => {
      tx = x;
      ty = y;
      slot.style.transform = x || y ? `translate(${x}px, ${y}px)` : '';
      slot.classList.toggle('is-displaced', Boolean(x || y));
    };

    /** Stop running: go home and behave like a normal button. */
    const tame = () => {
      tamed = true;
      setOffset(0, 0);
      slot.classList.remove('is-displaced');
      button.classList.add('is-tamed');
    };

    /** Find a random on-screen position that overlaps nothing important. */
    function pickPosition(pointer) {
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const m = RUNAWAY.viewportMargin;
      const rect = button.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      const maxX = Math.max(m, vw - w - m);
      const maxY = Math.max(m, vh - h - m);

      // Things the button must not land on: sibling options, the title, header and progress bar.
      const obstacles = [...screen.querySelectorAll('.option, .question-title, .question-header, .progress')]
        .filter((n) => n !== button)
        .map((n) => n.getBoundingClientRect());

      for (let i = 0; i < RUNAWAY.attempts; i += 1) {
        const x = m + Math.random() * (maxX - m);
        const y = m + Math.random() * (maxY - m);
        const candidate = { left: x, top: y, right: x + w, bottom: y + h };

        if (obstacles.some((o) => rectsOverlap(candidate, o, RUNAWAY.obstaclePadding))) continue;
        if (Math.hypot(x - rect.left, y - rect.top) < RUNAWAY.minMove) continue;
        if (pointer && distanceToRect(pointer.x, pointer.y, candidate) < RUNAWAY.minPointerDistance) continue;

        return { x, y, rect };
      }
      return null;
    }

    /** Try to escape. Returns true if the button reacted. */
    function flee(pointer) {
      const now = performance.now();
      if (tamed || now - lastEscape < RUNAWAY.cooldown) return false;
      lastEscape = now;

      // Fallback 1: escaped often enough -> let the user have it.
      if (escapes >= maxEscapes) { tame(); return true; }
      escapes += 1;

      const target = pickPosition(pointer);
      // No free spot right now (tiny viewport): stay put and try again on the next attempt.
      // The button is still not selectable, so it never "comes back" as clickable.
      if (!target) return true;

      // Offset = desired viewport position - position the button would have at home.
      const home = slot.getBoundingClientRect();
      const homeLeft = home.left - tx;
      const homeTop = home.top - ty;
      setOffset(target.x - homeLeft, target.y - homeTop);
      return true;
    }

    /** Keep a displaced button inside the viewport after scrolling/resizing. */
    function clampToViewport() {
      if (tamed || (!tx && !ty)) return;
      const m = RUNAWAY.viewportMargin;
      const r = button.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      let dx = 0;
      let dy = 0;
      if (r.left < m) dx = m - r.left;
      else if (r.right > vw - m) dx = vw - m - r.right;
      if (r.top < m) dy = m - r.top;
      else if (r.bottom > vh - m) dy = vh - m - r.bottom;
      if (dx || dy) setOffset(tx + dx, ty + dy);
    }

    /** Count one click/tap attempt and show the configured popup on every Nth one. */
    function registerAttempt() {
      attempts += 1;
      const alertCfg = option.alert;
      if (alertCfg && attempts % alertCfg.afterClicks === 0) showAlert(alertCfg);
    }

    // Mouse approaching (touch has no hover, so only mouse pointers are tracked).
    const onPointerMove = (e) => {
      if (e.pointerType !== 'mouse' || tamed) return;
      const dist = distanceToRect(e.clientX, e.clientY, button.getBoundingClientRect());
      if (dist < RUNAWAY.triggerDistance) flee({ x: e.clientX, y: e.clientY });
    };
    // Pressing/tapping on or right next to it (mouse, touch, pen) counts as a click attempt and
    // makes it run. Listening on the document (not the button) matters for mouse users: the
    // button usually dodges before the press lands exactly on it.
    const onPointerDown = (e) => {
      if (tamed || document.body.classList.contains('swal2-shown')) return; // ignore presses on the popup
      const dist = distanceToRect(e.clientX, e.clientY, button.getBoundingClientRect());
      if (dist > RUNAWAY.triggerDistance) return;
      registerAttempt();
      flee({ x: e.clientX, y: e.clientY });
    };
    // Resizing / mobile address-bar changes must NOT send the button home: just keep it on screen.
    const onViewportChange = () => clampToViewport();

    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, { passive: true });
    addCleanup(() => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange);
    });

    return {
      beforeSelect(event) {
        // Mouse/touch clicks (detail >= 1) were already counted on pointerdown.
        // Keyboard activation (Enter/Space has detail 0) is counted here.
        if (event && event.detail === 0) registerAttempt();
        if (tamed) return true; // only possible when the JSON sets "maxEscapes"
        // A click right after an escape is the tail of the same gesture.
        if (performance.now() - lastEscape >= RUNAWAY.clickGrace) flee(null);
        return false; // never selectable while running away
      },
    };
  }

  /**
   * Show a popup using SweetAlert2 (loaded from a CDN in index.html).
   * Falls back to the browser's native alert() if the library could not be loaded (offline).
   */
  function showAlert({ title, text, buttonText }) {
    // The popup is triggered by a press on the page. The click/tap that follows that press would
    // otherwise land on the freshly opened popup's backdrop (or OK button) and close it at once.
    // So: wait until the gesture is over, and only allow closing through the OK button / Esc.
    window.setTimeout(() => {
      if (window.Swal) {
        if (window.Swal.isVisible()) return; // never stack popups
        window.Swal.fire({
          title,
          text,
          confirmButtonText: buttonText,
          confirmButtonColor: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#6a5ae0',
          allowOutsideClick: false, // stays until the user clicks the button
          allowEscapeKey: true,
          returnFocus: false,       // don't re-focus the runaway button afterwards
        });
      } else {
        window.alert([title, text].filter(Boolean).join('\n'));
      }
    }, 350);
  }

  /**
   * changeText — the label cycles through [text, ...alternateTexts].
   * Mouse: changes on hover; click selects.
   * Keyboard: changes when the button receives keyboard focus; Enter/Space selects.
   * Touch (no hover): the first tap changes the text, the next tap selects.
   */
  function createChangeTextBehavior({ button, option }) {
    const labels = [option.text, ...option.alternateTexts];
    let current = 0;
    let pointerType = '';
    let tappedOnce = false;

    button.setAttribute('aria-live', 'polite');

    const advance = () => {
      if (labels.length < 2) return;
      current = (current + 1) % labels.length;
      button.textContent = labels[current];
      // Restart the small "pulse" animation
      button.classList.remove('text-changed');
      void button.offsetWidth;
      button.classList.add('text-changed');
    };

    button.addEventListener('pointerdown', (e) => { pointerType = e.pointerType; });
    button.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') advance(); });
    button.addEventListener('focus', () => {
      if (button.matches(':focus-visible') && pointerType === '') advance();
    });
    button.addEventListener('blur', () => { pointerType = ''; });

    return {
      beforeSelect() {
        const touch = pointerType === 'touch' || pointerType === 'pen';
        pointerType = '';
        if (touch && !tappedOnce && labels.length > 1) {
          tappedOnce = true;
          advance();
          return false;
        }
        return true;
      },
    };
  }

  /* ======================================================================
     7. Screen renderers
     ====================================================================== */

  /** Heading that receives focus whenever its screen appears. */
  const focusableHeading = (tag, className, textContent, id) =>
    el(tag, { class: className, id, tabindex: '-1', 'data-autofocus': true, text: textContent });

  function renderWelcome() {
    const { config } = state;
    return el('section', { class: 'screen welcome-screen', 'aria-labelledby': 'screen-title' }, [
      el('div', { class: 'badge', 'aria-hidden': 'true' }),
      focusableHeading('h1', 'screen-title', config.welcomeTitle, 'screen-title'),
      config.welcomeDescription && el('p', { class: 'screen-text', text: config.welcomeDescription }),
      el('button', {
        class: 'btn btn-primary',
        type: 'button',
        text: config.startButtonText,
        'data-action': 'start',
      }),
    ]);
  }

  function renderQuestion(index) {
    const { config } = state;
    const question = config.questions[index];
    const total = config.questions.length;
    const counterText = config.questionCounterText
      .replace('{current}', index + 1)
      .replace('{total}', total);

    const titleId = 'question-title';
    const screen = el('section', { class: 'screen question-screen', 'aria-labelledby': titleId });

    // Header: back button + question counter
    screen.append(el('div', { class: 'question-header' }, [
      el('button', { class: 'btn btn-back', type: 'button', 'data-action': 'back' }, [
        el('span', { 'aria-hidden': 'true', text: '\u2190 ' }),
        el('span', { text: config.backButtonText }),
      ]),
      el('span', { class: 'question-counter', text: counterText }),
    ]));

    // Progress bar (optional)
    if (config.progressIndicator) {
      const percent = ((index + 1) / total) * 100;
      const bar = el('div', {
        class: 'progress',
        role: 'progressbar',
        'aria-label': counterText,
        'aria-valuemin': '1',
        'aria-valuemax': String(total),
        'aria-valuenow': String(index + 1),
      }, [el('div', { class: 'progress-fill' })]);
      screen.append(bar);
      // Start at the previous value, then animate to the new one
      const fill = bar.firstElementChild;
      fill.style.setProperty('--progress', `${(index / total) * 100}%`);
      requestAnimationFrame(() => requestAnimationFrame(() => fill.style.setProperty('--progress', `${percent}%`)));
    }

    screen.append(focusableHeading('h2', 'question-title', question.question, titleId));

    // Options
    const optionsEl = el('div', { class: 'options', role: 'group', 'aria-labelledby': titleId });
    const selectedId = state.answers[question.id]; // restore earlier answer when navigating back

    question.options.forEach((option, i) => {
      const button = el('button', {
        class: 'btn option',
        type: 'button',
        text: option.text,
        'data-option-id': option.id,
        'aria-pressed': String(option.id === selectedId),
      });
      if (option.id === selectedId) button.classList.add('is-selected');

      const slot = el('div', { class: 'option-slot', style: `--i:${i}` }, [button]);
      optionsEl.append(slot);

      // Attach the configured behavior
      const behavior = BEHAVIORS[option.behavior]({
        button,
        slot,
        option,
        screen,
        addCleanup: (fn) => state.cleanups.push(fn),
      }) || {};

      button.addEventListener('click', (event) => {
        if (behavior.beforeSelect && !behavior.beforeSelect(event)) return;
        handleAnswer(question, option, button, optionsEl);
      });
    });

    screen.append(optionsEl);
    return screen;
  }

  function renderCompletion() {
    const { completion } = state.config;
    return el('section', { class: 'screen completion-screen', 'aria-labelledby': 'screen-title' }, [
      el('div', { class: 'badge', 'aria-hidden': 'true' }),
      focusableHeading('h2', 'screen-title', completion.title, 'screen-title'),
      completion.description && el('p', { class: 'screen-text', text: completion.description }),
      el('button', {
        class: 'btn btn-primary',
        type: 'button',
        text: completion.buttonText,
        'data-action': 'restart',
      }),
    ]);
  }

  function renderError(message) {
    const d = DEFAULTS.error;
    const hint = location.protocol === 'file:' ? d.fileHint : '';
    console.error('[questionnaire]', message);
    return el('section', { class: 'screen error-screen', 'aria-labelledby': 'screen-title', role: 'alert' }, [
      focusableHeading('h2', 'screen-title', d.title, 'screen-title'),
      el('p', { class: 'screen-text', text: [d.description, hint].filter(Boolean).join(' ') }),
      el('button', { class: 'btn btn-primary', type: 'button', text: d.retryButtonText, 'data-action': 'retry' }),
    ]);
  }

  /* ======================================================================
     8. Navigation & answer handling
     ====================================================================== */

  // NOTE: each show*() calls runCleanups() BEFORE rendering, because rendering a
  // screen registers its own cleanups (e.g. runaway listeners) that must survive.
  function showWelcome(direction = 'forward') {
    runCleanups();
    state.view = 'welcome';
    swapScreen(renderWelcome(), direction);
  }

  function showQuestion(index, direction = 'forward') {
    runCleanups();
    state.view = 'question';
    state.index = index;
    swapScreen(renderQuestion(index), direction);
  }

  function showCompletion() {
    runCleanups();
    state.view = 'complete';
    swapScreen(renderCompletion(), 'forward');
    // Let host pages react to the result without touching this file.
    document.dispatchEvent(new CustomEvent('questionnaire:complete', { detail: { answers: { ...state.answers } } }));
  }

  /** Go to the next question, or to the completion screen after the last one. */
  function next() {
    if (state.index + 1 < state.config.questions.length) showQuestion(state.index + 1, 'forward');
    else showCompletion();
  }

  /** Go to the previous question (or back to the welcome screen from the first). */
  function back() {
    if (state.busy) return;
    if (state.index > 0) showQuestion(state.index - 1, 'back');
    else showWelcome('back');
  }

  function restart() {
    if (state.busy) return;
    state.answers = {};   // reset all answers...
    state.index = 0;      // ...and progress
    showWelcome('back');
  }

  /**
   * Store the chosen option and move on after a short delay.
   * `state.busy` makes sure rapid double clicks can't submit twice or skip questions.
   */
  function handleAnswer(question, option, button, optionsEl) {
    if (state.busy) return;
    state.busy = true;

    state.answers[question.id] = option.id;

    optionsEl.classList.add('is-locked');
    optionsEl.querySelectorAll('.option').forEach((b) => {
      const selected = b === button;
      b.classList.toggle('is-selected', selected);
      b.setAttribute('aria-pressed', String(selected));
    });

    window.setTimeout(() => {
      state.busy = false; // swapScreen() will set it again for the transition
      next();
    }, ANSWER_DELAY_MS);
  }

  /** One delegated listener for the static buttons (start / back / restart / retry). */
  app.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || state.busy) return;
    switch (target.dataset.action) {
      case 'start':   showQuestion(0, 'forward'); break;
      case 'back':    back(); break;
      case 'restart': restart(); break;
      case 'retry':   init(); break;
      default: break;
    }
  });

  /* ======================================================================
     9. Bootstrap
     ====================================================================== */

  /** Fill the background with slowly dropping hearts (purely decorative, see style.css). */
  function setupFallingHearts(enabled) {
    const layer = document.getElementById('hearts');
    if (!layer) return;
    layer.replaceChildren();
    if (!enabled || prefersReducedMotion()) return;

    const count = window.innerWidth < 600 ? 14 : 24;
    for (let i = 0; i < count; i += 1) {
      const heart = el('span', { class: 'heart', text: '\u2665' });
      heart.style.setProperty('--x', `${Math.random() * 100}%`);
      heart.style.setProperty('--size', `${14 + Math.random() * 26}px`);
      heart.style.setProperty('--dur', `${9 + Math.random() * 9}s`);
      heart.style.setProperty('--delay', `${-Math.random() * 18}s`); // negative: already mid-fall on load
      heart.style.setProperty('--sway', `${20 + Math.random() * 50}px`);
      heart.dataset.hue = String(Math.floor(Math.random() * 4)); // picks one of 4 pinks in CSS
      layer.append(heart);
    }
  }

  function showLoading() {
    app.replaceChildren(el('div', { class: 'screen loading', role: 'status' }, [
      el('div', { class: 'spinner', 'aria-hidden': 'true' }),
      el('span', { class: 'sr-only', text: 'Loading\u2026' }),
    ]));
  }

  async function init() {
    state.busy = false;
    runCleanups();
    showLoading();
    try {
      state.config = await loadConfig();
    } catch (error) {
      state.view = 'error';
      swapScreen(renderError(error.message || error), 'forward');
      return;
    }

    // Apply global settings from the configuration
    const { config } = state;
    document.title = config.websiteTitle;
    document.documentElement.dataset.transition = config.transition;
    document.documentElement.style.setProperty('--transition-duration', `${config.transitionDuration}ms`);
    setupFallingHearts(config.fallingHearts);

    state.answers = {};
    state.index = 0;
    showWelcome();
  }

  init();
})();
