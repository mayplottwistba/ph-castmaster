(() => {
  'use strict';

  // =========================================
  // PELIKWHOLA? — GAME CONFIGURATION
  // =========================================

  const GAME_SECONDS = 15;
  const BASE_POINTS = 100;

  const MULTIPLIER_START = 1.5;
  const MULTIPLIER_FLOOR = 1.0;
  const MULTIPLIER_STEP_SECONDS = 1;

  const BEST_KEY = 'ffs-best-score-v1';
  const MAX_SUGGESTIONS = 10;

  const CATEGORY_WEIGHTS = {
    mainstream: 60,
    independent: 15,
    unclassified: 25
  };

  const MIN_RUNTIME = 60;
  const MIN_YEAR = 1970;
  const MIN_RATING = 4;
  const MIN_POPULARITY = 0.7;

  // =========================================
  // HTML ELEMENTS
  // =========================================

  const $ = id => document.getElementById(id);

  const screens = {
    intro: $('introScreen'),
    game: $('gameScreen'),
    over: $('gameOverScreen')
  };

  const ui = {
    start: $('startButton'),
    quit: $('quitButton'),
    again: $('playAgainButton'),
    home: $('homeButton'),
    pass: $('passButton'),

    score: $('scoreValue'),
    rounds: $('roundValue'),
    strikes: $('strikeIcons'),

    year: $('filmYear'),
    origin: $('filmOrigin'),
    companies: $('companies'),
    title: $('filmTitle'),

    input: $('castInput'),
    suggestions: $('suggestions'),
    form: $('answerForm'),
    submit: $('submitButton'),

    panel: document.querySelector('.film-title-panel'),
    feedback: $('feedback'),

    timer: $('timerValue'),
    timerBar: $('timerBar'),

    multiplier: $('multiplierValue'),
    multiplierBar: $('multiplierBar'),

    finalScore: $('finalScore'),
    best: $('bestScore'),
    filmsAnswered: $('filmsAnswered'),
    longestStreak: $('longestStreak'),
    resultDots: $('resultDots'),
    shareButton: $('shareButton'),
    shareTextPreview: $('shareTextPreview'),
    shareFeedback: $('shareFeedback'),
    streakNotice: $('streakNotice')
  };

  // =========================================
  // VALIDATE REQUIRED HTML ELEMENTS
  // =========================================

  const requiredElements = [
    'start',
    'quit',
    'again',
    'home',
    'pass',
    'score',
    'rounds',
    'strikes',
    'year',
    'origin',
    'companies',
    'title',
    'input',
    'suggestions',
    'form',
    'submit',
    'panel',
    'feedback',
    'timer',
    'timerBar',
    'multiplier',
    'multiplierBar',
    'finalScore',
    'best',
    'filmsAnswered',
    'longestStreak',
    'resultDots',
    'shareButton',
    'shareTextPreview',
    'shareFeedback',
    'streakNotice'
  ];

  const missingElements = requiredElements.filter(
    key => !ui[key]
  );

  if (
    missingElements.length ||
    !screens.intro ||
    !screens.game ||
    !screens.over
  ) {
    console.error(
      'Missing HTML elements:',
      missingElements
    );
    return;
  }

  // =========================================
  // GAME VARIABLES
  // =========================================

  let films = [];
  let allCast = [];
  let pool = [];

  let currentFilm = null;

  let score = 0;
  let rounds = 0;
  let strikes = 0;

  let filmsAnswered = 0;
  let currentStreak = 0;
  let longestStreak = 0;
  let roundResults = [];

  let remaining = GAME_SECONDS;

  let timerId = null;
  let deadline = 0;

  let selectedCast = null;
  let suggestionItems = [];
  let activeSuggestion = -1;

  let answered = false;
  let loading = false;

  let transitionId = null;
  let streakNoticeTimer = null;

  // =========================================
  // SCREEN MANAGEMENT
  // =========================================

  function showScreen(name) {
    Object.entries(screens).forEach(([key, element]) => {
      element.classList.toggle(
        'hidden',
        key !== name
      );
    });

    window.scrollTo({
      top: 0,
      left: 0,
      behavior: 'instant'
    });
  }

  // =========================================
  // TEXT NORMALIZATION
  // =========================================

  function normalize(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  // =========================================
  // RANDOMIZATION
  // =========================================

  function shuffle(array) {
    const copy = array.slice();

    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(
        Math.random() * (i + 1)
      );

      [copy[i], copy[j]] = [
        copy[j],
        copy[i]
      ];
    }

    return copy;
  }

  function randomItem(array) {
    if (!array.length) return null;

    return array[
      Math.floor(Math.random() * array.length)
    ];
  }

  // =========================================
  // FILM CATEGORY
  // =========================================

  function filmCategory(film) {
    const value = normalize(
      film.category ||
      film.classification ||
      film.market ||
      ''
    );

    if (
      [
        'independent',
        'indie',
        'festival',
        'arthouse',
        'art house'
      ].includes(value)
    ) {
      return 'independent';
    }

    if (
      [
        'mainstream',
        'commercial',
        'studio'
      ].includes(value)
    ) {
      return 'mainstream';
    }

    return 'unclassified';
  }

  // =========================================
  // FILM ELIGIBILITY FILTER
  // =========================================

  



function isEligibleFeature(film) {
  const type = normalize(film.type || '');

  const originalLanguage = normalize(
    film.originalLanguage ??
    film.original_language ??
    ''
  );

  // Get additional spoken languages
  const spokenLanguages =
    film.spokenLanguages ||
    film.spoken_languages ||
    film.languages ||
    [];

  const hasTagalog = Array.isArray(spokenLanguages) &&
    spokenLanguages.some(language => {
      const code = typeof language === 'string'
        ? language
        : language?.iso_639_1 ||
          language?.iso639_1 ||
          language?.code ||
          '';

      return normalize(code) === 'tl';
    });

  // Language eligibility:
  // Accept Tagalog original language
  // Accept English only if Tagalog is also spoken
  if (
    originalLanguage !== 'tl' &&
    !(originalLanguage === 'en' && hasTagalog)
  ) {
    return false;
  }

  const year = Number(film.year || 0);
  const runtime = Number(film.runtime || 0);

  const rating = Number(
    film.rating ??
    film.vote_average ??
    0
  );

  const voteCount = Number(
    film.voteCount ??
    film.vote_count ??
    0
  );

  const popularity = Number(
    film.popularity || 0
  );

  const category = filmCategory(film);

  const currentYear = new Date().getFullYear();

  const companies =
    film.companies ||
    film.productionCompanies ||
    film.production_companies ||
    [];

  // Must be a movie or film
  if (!['movie', 'film'].includes(type)) {
    return false;
  }

  // Must have at least one production company
  if (
    !Array.isArray(companies) ||
    companies.length === 0 ||
    !companies.some(company => {
      const name = typeof company === 'string'
        ? company
        : company?.name;

      return Boolean(
        name && String(name).trim()
      );
    })
  ) {
    return false;
  }

  // Runtime must be greater than 60 minutes
  if (runtime <= MIN_RUNTIME) {
    return false;
  }

  // Only films released after 1970
  if (year <= MIN_YEAR) {
    return false;
  }

  // Current-year mainstream exception
  if (
    category === 'mainstream' &&
    year === currentYear &&
    rating === 0 &&
    voteCount === 0 &&
    popularity > 0.2
  ) {
    return true;
  }

  // Unclassified films exception
  if (category === 'unclassified') {
    if (
      rating === 0 &&
      voteCount === 0 &&
      popularity >= 4
    ) {
      return true;
    }
  }

  // Standard rating requirements
  if (rating < MIN_RATING) {
    return false;
  }

  if (popularity <= MIN_POPULARITY) {
    return false;
  }

  return true;
}



  // =========================================
  // VIVAMAX DETECTION
  // =========================================

  function isVivamaxFilm(film) {
    const companies = film.companies || [];

    const companyNames = companies.map(company =>
      typeof company === 'string'
        ? company
        : company.name || ''
    );

    const text = [
      ...companyNames,
      film.distributor || '',
      film.productionCompany || ''
    ].join(' ').toLowerCase();

    return (
      text.includes('vivamax') ||
      text.includes('viva films')
    );
  }

  // =========================================
  // WEIGHTED FILM SELECTION
  // =========================================

  function chooseWeightedFilm(available) {
    if (!available.length) return null;

    const vivamaxFilms = available.filter(
      isVivamaxFilm
    );

    const regularFilms = available.filter(
      film => !isVivamaxFilm(film)
    );

    if (
      vivamaxFilms.length &&
      Math.random() < 0.05
    ) {
      return randomItem(vivamaxFilms);
    }

    if (!regularFilms.length) {
      return randomItem(vivamaxFilms);
    }

    const categories = {
      mainstream: regularFilms.filter(
        film => film.category === 'mainstream'
      ),

      independent: regularFilms.filter(
        film => film.category === 'independent'
      ),

      unclassified: regularFilms.filter(
        film => film.category === 'unclassified'
      )
    };

    const availableCategories = Object.keys(
      categories
    ).filter(category =>
      categories[category].length > 0
    );

    const totalWeight = availableCategories.reduce(
      (total, category) =>
        total + CATEGORY_WEIGHTS[category],
      0
    );

    let roll = Math.random() * totalWeight;

    for (const category of availableCategories) {
      roll -= CATEGORY_WEIGHTS[category];

      if (roll < 0) {
        return randomItem(categories[category]);
      }
    }

    return randomItem(
      categories[
        availableCategories[
          availableCategories.length - 1
        ]
      ]
    );
  }

  // =========================================
  // PICK FILM
  // =========================================

  function pickFilm() {
    if (!pool.length) return null;

    const selected = chooseWeightedFilm(pool);

    if (!selected) return null;

    pool = pool.filter(film =>
      !(
        film.id === selected.id &&
        film.source === selected.source
      )
    );

    return selected;
  }

  // =========================================
  // STREAK LIFE REWARD + ROUND PROGRESS
  // =========================================

  function showStreakNotice() {
    if (!ui.streakNotice) return;

    if (streakNoticeTimer !== null) {
      clearTimeout(streakNoticeTimer);
    }

    ui.streakNotice.textContent = 'STR3AK! +1 LIFE';
    ui.streakNotice.classList.remove('hidden');
    ui.streakNotice.classList.remove('streak-pop');

    void ui.streakNotice.offsetWidth;

    ui.streakNotice.classList.add('streak-pop');

    streakNoticeTimer = window.setTimeout(() => {
      hideStreakNotice();
    }, 2400);
  }

  function hideStreakNotice() {
    if (streakNoticeTimer !== null) {
      clearTimeout(streakNoticeTimer);
      streakNoticeTimer = null;
    }

    if (ui.streakNotice) {
      ui.streakNotice.classList.add('hidden');
      ui.streakNotice.classList.remove('streak-pop');
    }
  }

  function renderProgressDots() {
    const container = $('progressDots');

    if (!container) return;

    container.replaceChildren();

    roundResults.forEach((correct, index) => {
      const dot = document.createElement('span');

      dot.className = correct ? 'correct' : 'missed';

      dot.title = `Question ${index + 1}: ${correct ? 'Correct' : 'Missed / passed'}`;

      container.appendChild(dot);
    });
  }

  // =========================================
  // SHARE RESULT
  // =========================================

  function buildShareText() {
    const date = new Date().toLocaleDateString('en-PH', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    const circles = roundResults
      .map(correct => correct ? '🟢' : '⚪')
      .join('');

    return `PelikuLARO | PelikWHOla? - ${date}

${circles}

Scored ${score.toLocaleString()} in ${roundResults.length} rounds.
Streak: ${longestStreak}

${window.location.href}`;
  }

  async function copyShareResult() {
    const shareText = buildShareText();

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareText);
      } else {
        const field = document.createElement('textarea');

        field.value = shareText;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';

        document.body.appendChild(field);

        field.select();

        const copied = document.execCommand('copy');

        field.remove();

        if (!copied) {
          throw new Error('Clipboard copy failed');
        }
      }

      ui.shareFeedback.textContent = 'RESULT COPIED!';
      ui.shareFeedback.classList.add('visible');
      ui.shareButton.textContent = 'COPIED ✓';

    } catch (error) {
      console.error('Could not copy result:', error);

      ui.shareFeedback.textContent =
        'COPY FAILED. PLEASE COPY THE TEXT ABOVE.';

      ui.shareFeedback.classList.add('visible');
    }
  }

  // =========================================
  // UPDATE SCOREBOARD
  // =========================================

  function updateStats() {
    ui.score.textContent =
      score.toLocaleString();

    ui.rounds.textContent =
      rounds.toLocaleString();

    [...ui.strikes.children].forEach(
      (node, index) => {
        node.classList.toggle(
          'active',
          index < strikes
        );
      }
    );
  }

  // =========================================
  // FEEDBACK MESSAGE
  // =========================================

  function setFeedback(message, type = '') {
    ui.feedback.textContent = message;

    ui.feedback.className =
      `feedback ${type}`.trim();
  }

  // =========================================
  // SPEED MULTIPLIER
  // =========================================

  function getMultiplier(elapsed) {
    const drops = Math.floor(
      Math.max(0, elapsed) /
      MULTIPLIER_STEP_SECONDS
    );

    return Math.max(
      MULTIPLIER_FLOOR,
      MULTIPLIER_START - drops * 0.1
    );
  }

  // =========================================
  // TIMER UPDATE
  // =========================================

  function updateClock() {
    if (answered || !currentFilm) return;

    remaining = Math.max(
      0,
      (deadline - Date.now()) / 1000
    );

    const elapsed = GAME_SECONDS - remaining;

    const multiplier = getMultiplier(elapsed);

    const points = Math.round(
      BASE_POINTS * multiplier
    );

    ui.timer.textContent =
      remaining.toFixed(1);

    ui.timerBar.style.width =
      `${(remaining / GAME_SECONDS) * 100}%`;

    ui.timerBar.classList.toggle(
      'warning',
      remaining <= 3
    );

    ui.timer.classList.toggle(
      'warning',
      remaining <= 3
    );

    ui.multiplier.textContent =
      `${points} points`;

    const multiplierProgress =
      (multiplier - MULTIPLIER_FLOOR) /
      (MULTIPLIER_START - MULTIPLIER_FLOOR);

    ui.multiplierBar.style.width =
      `${Math.max(0, multiplierProgress) * 100}%`;

    if (remaining <= 0) {
      resolveAnswer(
        false,
        'Time is up!',
        null
      );
    }
  }

  // =========================================
  // STOP TIMER
  // =========================================

  function stopClock() {
    if (timerId !== null) {
      clearInterval(timerId);
    }

    timerId = null;
  }

  // =========================================
  // START TIMER
  // =========================================

  function startClock() {
    stopClock();

    remaining = GAME_SECONDS;

    deadline =
      Date.now() + GAME_SECONDS * 1000;

    updateClock();

    timerId = setInterval(
      updateClock,
      50
    );
  }

  // =========================================
  // HIDE AUTOCOMPLETE
  // =========================================

  function hideSuggestions() {
    ui.suggestions.classList.add('hidden');

    ui.suggestions.replaceChildren();

    suggestionItems = [];
    activeSuggestion = -1;
  }

  // =========================================
  // GLOBAL CAST AUTOCOMPLETE
  // =========================================

  function renderSuggestions() {
    const query = normalize(ui.input.value);

    selectedCast = null;
    ui.submit.disabled = true;

    if (
      !query ||
      !currentFilm ||
      answered
    ) {
      hideSuggestions();
      return;
    }

    const matches = allCast
      .filter(person =>
        person.searchName.includes(query)
      )
      .slice(0, MAX_SUGGESTIONS);

    suggestionItems = matches;
    activeSuggestion = -1;

    ui.suggestions.replaceChildren();

    if (!matches.length) {
      hideSuggestions();
      return;
    }

    matches.forEach((person, index) => {
      const button = document.createElement('button');

      button.type = 'button';
      button.className = 'suggestion';

      button.setAttribute('role', 'option');

      button.textContent = person.name;

      button.addEventListener(
        'mousedown',
        event => {
          event.preventDefault();
        }
      );

      button.addEventListener(
        'click',
        () => {
          chooseSuggestion(index);
        }
      );

      ui.suggestions.appendChild(button);
    });

    ui.suggestions.classList.remove('hidden');
  }

  // =========================================
  // FIND ACTOR IN CURRENT FILM
  // =========================================

  function findCurrentFilmCastMatch(person) {
    if (!person || !currentFilm) {
      return null;
    }

    return currentFilm.cast.find(candidate => {
      const sameId =
        candidate.id &&
        person.id &&
        String(candidate.id) === String(person.id);

      const sameName =
        normalize(candidate.name) ===
        normalize(person.name);

      return sameId || sameName;
    }) || null;
  }

  // =========================================
  // SELECT AUTOCOMPLETE SUGGESTION
  // =========================================

  function chooseSuggestion(index) {
    const person = suggestionItems[index];

    if (!person || answered) return;

    selectedCast = person;

    ui.input.value = person.name;

    hideSuggestions();

    const match =
      findCurrentFilmCastMatch(person);

    if (match) {
      resolveAnswer(true, '', match);
    } else {
      resolveAnswer(
        false,
        `WRONG ANSWER! ${person.name} is not in this film's cast.`,
        null
      );
    }
  }

  // =========================================
  // LOAD NEXT FILM QUESTION
  // =========================================

  function loadQuestion() {
    currentFilm = pickFilm();

    if (!currentFilm) {
      endGame('No more films available!');
      return;
    }

    ui.panel.classList.remove(
      'correct',
      'wrong'
    );

    answered = false;
    selectedCast = null;

    ui.input.value = '';
    ui.input.disabled = false;

    ui.submit.disabled = true;
    ui.pass.disabled = false;

    ui.companies.textContent = (
      currentFilm.companies || []
    )
      .map(company =>
        typeof company === 'string'
          ? company
          : company.name || ''
      )
      .filter(Boolean)
      .join(', ');

    ui.year.textContent =
      currentFilm.year || 'YEAR UNKNOWN';

    ui.origin.textContent = 'PHILIPPINES';

    ui.title.textContent =
      currentFilm.originalTitle ||
      currentFilm.title ||
      'UNTITLED FILM';

    setFeedback('');

    hideSuggestions();

    startClock();

    ui.input.focus({
      preventScroll: true
    });
  }

  // =========================================
  // START GAME
  // =========================================

  function startGame() {
    if (!films.length || loading) return;

    if (transitionId !== null) {
      clearTimeout(transitionId);
      transitionId = null;
    }

    stopClock();

    score = 0;
    rounds = 0;
    strikes = 0;

    filmsAnswered = 0;
    currentStreak = 0;
    longestStreak = 0;
    roundResults = [];

    hideStreakNotice();
    renderProgressDots();

    pool = shuffle(films);

    answered = false;

    updateStats();

    showScreen('game');

    loadQuestion();
  }

  // =========================================
  // RESOLVE ANSWER
  // =========================================

  function resolveAnswer(correct, message, person) {
    if (answered) return;

    answered = true;

    ui.panel.classList.remove(
      'correct',
      'wrong'
    );

    ui.panel.classList.add(
      correct ? 'correct' : 'wrong'
    );

    stopClock();

    hideSuggestions();

    ui.input.disabled = true;
    ui.submit.disabled = true;
    ui.pass.disabled = true;

    roundResults.push(Boolean(correct));

    if (correct) {
      filmsAnswered += 1;
      currentStreak += 1;

      longestStreak = Math.max(
        longestStreak,
        currentStreak
      );

      // Every three consecutive correct answers trigger a life reward.
      // A life removes one existing mistake.
      // Strikes can never go below zero.
      if (currentStreak === 3) {
        if (strikes > 0) {
          strikes = Math.max(0, strikes - 1);
          showStreakNotice();
        }

        // Reset even if there are no strikes.
        // Another reward requires another three consecutive correct answers.
        currentStreak = 0;
      }

      const elapsed =
        GAME_SECONDS -
        Math.max(
          0,
          (deadline - Date.now()) / 1000
        );

      const multiplier =
        getMultiplier(elapsed);

      const earned = Math.round(
        BASE_POINTS * multiplier
      );

      score += earned;
      rounds += 1;

      setFeedback(
        `Tama!! +${earned} points (${multiplier.toFixed(1)}×).`,
        'success'
      );

    } else {
      currentStreak = 0;
      strikes += 1;

      setFeedback(
        message || 'WRONG ANSWER!',
        'error'
      );
    }

    updateStats();
    renderProgressDots();

    if (strikes >= 3) {
      transitionId = window.setTimeout(
        () => {
          transitionId = null;
          endGame();
        },
        1050
      );

    } else {
      transitionId = window.setTimeout(
        () => {
          transitionId = null;
          loadQuestion();
        },
        correct ? 650 : 1250
      );
    }
  }

  // =========================================
  // SUBMIT ANSWER
  // =========================================

  function submitAnswer(event) {
    event.preventDefault();

    if (answered || !currentFilm) return;

    if (!selectedCast) {
      setFeedback(
        'Choose an actor from the suggestions first.',
        'error'
      );

      return;
    }

    const match =
      findCurrentFilmCastMatch(selectedCast);

    if (match) {
      resolveAnswer(true, '', match);

    } else {
      resolveAnswer(
        false,
        `WRONG ANSWER! ${selectedCast.name} is not in this film's cast.`,
        null
      );
    }
  }

  // =========================================
  // PASS QUESTION
  // =========================================

  function passQuestion() {
    if (answered) return;

    resolveAnswer(
      false,
      'PASSED! That counts as one strike.',
      null
    );
  }

  // =========================================
  // END GAME
  // =========================================

  function endGame(reason = '') {
    stopClock();

    hideSuggestions();

    answered = true;

    if (reason) {
      setFeedback(reason);
    }

    let previousBest = 0;

    try {
      previousBest = Number(
        localStorage.getItem(BEST_KEY) || 0
      );
    } catch (error) {
      console.warn(
        'Could not retrieve high score:',
        error
      );
    }

    const best = Math.max(
      previousBest,
      score
    );

    try {
      localStorage.setItem(
        BEST_KEY,
        String(best)
      );
    } catch (error) {
      console.warn(
        'Could not save high score:',
        error
      );
    }

    ui.finalScore.textContent =
      score.toLocaleString();

    ui.best.textContent =
      best.toLocaleString();

    ui.filmsAnswered.textContent =
      filmsAnswered.toLocaleString();

    ui.longestStreak.textContent =
      longestStreak.toLocaleString();

    ui.resultDots.replaceChildren();

    roundResults.forEach(correct => {
      const dot = document.createElement('span');

      dot.className = correct ? 'correct' : 'missed';
      dot.title = correct ? 'Correct' : 'Missed or passed';

      ui.resultDots.appendChild(dot);
    });

    ui.shareTextPreview.textContent =
      buildShareText();

    ui.shareFeedback.textContent = '';
    ui.shareFeedback.classList.remove('visible');

    ui.shareButton.textContent = 'COPY RESULT ↗';

    showScreen('over');
  }

  // =========================================
  // BUILD GLOBAL CAST INDEX
  // =========================================

  function buildGlobalCastIndex(filmList) {
    const people = new Map();

    filmList.forEach(film => {
      film.cast.forEach(person => {
        const key = person.id
          ? `id:${person.id}`
          : `name:${normalize(person.name)}`;

        if (!people.has(key)) {
          people.set(key, {
            id: person.id,
            name: person.name,
            searchName: normalize(person.name)
          });
        }
      });
    });

    return [...people.values()].sort(
      (a, b) => a.name.localeCompare(b.name)
    );
  }

  // =========================================
  // LOAD FILM DATABASE
  // =========================================

  
async function loadDatabase() {
  loading = true;

  ui.start.disabled = true;

  ui.start.textContent =
    'LOADING FILM DATABASE…';

  setFeedback('Loading film database...');

  try {
    const response = await fetch(
      './data/films.json',
      {
        cache: 'no-store'
      }
    );

    if (!response.ok) {
      throw new Error(
        `Could not load data/films.json (${response.status}).`
      );
    }

    const data = await response.json();

    const source = Array.isArray(data)
      ? data
      : data.films;

    if (!Array.isArray(source)) {
      throw new Error(
        'Invalid database format. Expected an array of films or an object containing a films array.'
      );
    }

    // =====================================
    // NORMALIZE FILM DATABASE
    // =====================================

    films = source
      .filter(film =>
        film && typeof film === 'object'
      )
      .map((film, index) => {

        const originalTitle = String(
          film.originalTitle ||
          film.original_title ||
          ''
        ).trim();

        const regularTitle = String(
          film.title || ''
        ).trim();

        const companies =
          film.companies ||
          film.productionCompanies ||
          film.production_companies ||
          [];

        const filmId = String(
          film.id ??
          film.tmdb_id ??
          film.imdb_id ??
          `film-${index}`
        );

        const runtime = Number(
          film.runtime ||
          film.runtimeMinutes ||
          film.duration ||
          0
        );

        const rating = Number(
          film.rating ??
          film.vote_average ??
          0
        );

        const popularity = Number(
          film.popularity ?? 0
        );

        // ORIGINAL LANGUAGE
        const originalLanguage = String(
          film.originalLanguage ??
          film.original_language ??
          ''
        ).toLowerCase().trim();

        // SPOKEN LANGUAGES
        const spokenLanguages =
          Array.isArray(
            film.spokenLanguages ??
            film.spoken_languages ??
            film.languages
          )
            ? (
                film.spokenLanguages ??
                film.spoken_languages ??
                film.languages
              )
            : [];

        // CAST
        const cast = (
          Array.isArray(film.cast)
            ? film.cast
            : []
        )
          .filter(person =>
            person &&
            person.name &&
            String(person.name).trim()
          )
          .map(person => ({
            id: String(
              person.id ||
              normalize(person.name)
            ),

            name: String(
              person.name
            ).trim()
          }));

        return {
          id: filmId,

          source: normalize(
            film.source || 'movie'
          ),

          title:
            originalTitle || regularTitle,

          originalTitle,

          year:
            Number(film.year) || null,

          runtime,

          rating,

          voteCount: Number(
            film.voteCount ??
            film.vote_count ??
            0
          ),

          popularity,

          companies,

          distributor:
            film.distributor || '',

          productionCompany:
            film.productionCompany ||
            film.production_company ||
            '',

          type: normalize(
            film.type || 'movie'
          ),

          category: filmCategory(film),

          // NEW: LANGUAGE FIELDS
          originalLanguage,

          spokenLanguages,

          cast
        };
      })

      // =====================================
      // APPLY ELIGIBILITY FILTERS
      // =====================================

      .filter(film =>
        film.title &&
        film.id &&
        film.cast.length > 0 &&
        isEligibleFeature(film)
      );

    // =====================================
    // CHECK DATABASE
    // =====================================

    if (!films.length) {
      throw new Error(
        'No eligible films found. Check runtime, year, language, production company, rating, popularity, type, and cast fields in films.json.'
      );
    }

    // =====================================
    // BUILD CAST AUTOCOMPLETE
    // =====================================

    allCast = buildGlobalCastIndex(films);

    if (!allCast.length) {
      throw new Error(
        'No cast members were found in the film database.'
      );
    }

    // =====================================
    // CATEGORY COUNTS
    // =====================================

    const categoryCounts = {
      mainstream: films.filter(
        film => film.category === 'mainstream'
      ).length,

      independent: films.filter(
        film => film.category === 'independent'
      ).length,

      unclassified: films.filter(
        film => film.category === 'unclassified'
      ).length
    };

    // =====================================
    // LANGUAGE COUNTS
    // =====================================

    const languageCounts = {
      tagalog: films.filter(
        film => film.originalLanguage === 'tl'
      ).length,

      englishWithTagalog: films.filter(
        film =>
          film.originalLanguage === 'en' &&
          film.spokenLanguages.some(language => {
            const code = typeof language === 'string'
              ? language
              : language?.iso_639_1 ||
                language?.iso639_1 ||
                language?.code ||
                '';

            return normalize(code) === 'tl';
          })
      ).length
    };

    // =====================================
    // ENABLE START BUTTON
    // =====================================

    ui.start.disabled = false;

    ui.start.textContent =
      'Magsimula sa laro';

    setFeedback(
      `Database loaded: ${films.length} eligible films. Mainstream: ${categoryCounts.mainstream} | Independent: ${categoryCounts.independent} | Unclassified: ${categoryCounts.unclassified}.`,
      'success'
    );

    // =====================================
    // CONSOLE INFORMATION
    // =====================================

    console.info(
      'HulaWho database loaded:',
      {
        eligibleFilms: films.length,

        uniqueCastMembers: allCast.length,

        categories: categoryCounts,

        languages: languageCounts,

        filters: {
          runtimeGreaterThan: MIN_RUNTIME,
          yearGreaterThan: MIN_YEAR,
          allowedOriginalLanguages: ['tl', 'en'],
          englishRequiresTagalog: true,
          requiresProductionCompany: true,
          ratingAtLeast: MIN_RATING,
          popularityGreaterThan: MIN_POPULARITY,
          currentYearMainstreamZeroRatingPopularityAbove: 0.2
        },

        titleDisplayPriority: [
          'originalTitle',
          'original_title',
          'title'
        ]
      }
    );

  } catch (error) {
    films = [];
    allCast = [];

    ui.start.disabled = true;

    ui.start.textContent =
      'DATABASE NOT FOUND';

    setFeedback(
      `DATABASE ERROR: ${error.message}`,
      'error'
    );

    console.error(
      'HulaWho database error:',
      error
    );

  } finally {
    loading = false;
  }
}


  // =========================================
  // QUIT GAME
  // =========================================

  function quitGame() {
    stopClock();

    if (transitionId !== null) {
      clearTimeout(transitionId);
      transitionId = null;
    }

    answered = true;

    hideSuggestions();

    showScreen('intro');
  }

  // =========================================
  // RETURN HOME
  // =========================================

  function returnHome() {
    stopClock();

    if (transitionId !== null) {
      clearTimeout(transitionId);
      transitionId = null;
    }

    answered = true;

    hideSuggestions();

    showScreen('intro');
  }

  // =========================================
  // EVENT LISTENERS
  // =========================================

  ui.start.addEventListener(
    'click',
    startGame
  );

  ui.quit.addEventListener(
    'click',
    quitGame
  );

  ui.again.addEventListener(
    'click',
    startGame
  );

  ui.home.addEventListener(
    'click',
    returnHome
  );

  ui.shareButton.addEventListener(
    'click',
    copyShareResult
  );

  ui.form.addEventListener(
    'submit',
    submitAnswer
  );

  ui.pass.addEventListener(
    'click',
    passQuestion
  );

  ui.input.addEventListener(
    'input',
    renderSuggestions
  );

  // =========================================
  // KEYBOARD NAVIGATION
  // =========================================

  ui.input.addEventListener(
    'keydown',
    event => {

      if (
        event.key === 'ArrowDown' &&
        suggestionItems.length
      ) {
        event.preventDefault();

        activeSuggestion = Math.min(
          activeSuggestion + 1,
          suggestionItems.length - 1
        );

        [...ui.suggestions.children].forEach(
          (element, index) => {
            element.classList.toggle(
              'active',
              index === activeSuggestion
            );
          }
        );

      } else if (
        event.key === 'ArrowUp' &&
        suggestionItems.length
      ) {
        event.preventDefault();

        activeSuggestion = Math.max(
          activeSuggestion - 1,
          0
        );

        [...ui.suggestions.children].forEach(
          (element, index) => {
            element.classList.toggle(
              'active',
              index === activeSuggestion
            );
          }
        );

      } else if (
        event.key === 'Enter' &&
        activeSuggestion >= 0
      ) {
        event.preventDefault();

        chooseSuggestion(activeSuggestion);

      } else if (
        event.key === 'Escape'
      ) {
        hideSuggestions();
      }
    }
  );

  // Hide suggestions when input loses focus.
  ui.input.addEventListener(
    'blur',
    () => {
      window.setTimeout(
        hideSuggestions,
        120
      );
    }
  );

  // =========================================
  // GLOBAL ESCAPE KEY = PASS
  // =========================================

  document.addEventListener(
    'keydown',
    event => {
      if (
        screens.game.classList.contains('hidden') ||
        answered
      ) {
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();

        passQuestion();
      }
    }
  );

  // =========================================
  // INITIALIZE DATABASE
  // =========================================

  loadDatabase();

})();
