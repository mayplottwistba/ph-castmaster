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

  // Film appearance weights
  const CATEGORY_WEIGHTS = {
    mainstream: 60,
    independent: 15,
    unclassified: 25
  };

  // Film filters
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
    best: $('bestScore')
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
    'best'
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

  // Shareable result history: true = correct, false = missed.
  let resultHistory = [];

  let remaining = GAME_SECONDS;

  let timerId = null;
  let deadline = 0;

  let selectedCast = null;
  let suggestionItems = [];
  let activeSuggestion = -1;

  let answered = false;
  let loading = false;

  let transitionId = null;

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

    // Movies only. Exclude TV shows.
    if (!['movie', 'film'].includes(type)) {
      return false;
    }

    // Must be longer than 60 minutes.
    if (runtime <= MIN_RUNTIME) {
      return false;
    }

    // 1970 onwards.
    if (year <= MIN_YEAR) {
      return false;
    }

    // Special rule for unclassified films.
    if (category === 'unclassified') {
      if (
        rating === 0 &&
        voteCount === 0 &&
        popularity >= 4
      ) {
        return true;
      }
    }

    // Normal rating and popularity filters.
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

    // 5% chance of a Vivamax film.
    if (
      vivamaxFilms.length &&
      Math.random() < 0.05
    ) {
      return randomItem(vivamaxFilms);
    }

    if (!regularFilms.length) {
      return randomItem(vivamaxFilms);
    }

    // Group films by category.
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
      `${multiplier.toFixed(1)}× (${points} points)`;

    const multiplierProgress =
      (multiplier - MULTIPLIER_FLOOR) /
      (MULTIPLIER_START - MULTIPLIER_FLOOR);

    ui.multiplierBar.style.width =
      `${Math.max(0, multiplierProgress) * 100}%`;

    // Time is up.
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

    // Search all cast members from the database.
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

    // No more films available.
    if (!currentFilm) {
      endGame(
        'No more films available!'
      );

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

    // Production companies.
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

    // Film year.
    ui.year.textContent =
      currentFilm.year || 'YEAR UNKNOWN';

    // Film origin.
    ui.origin.textContent = 'PHILIPPINES';

    // Original title first.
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
    resultHistory = [];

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

    // Save this question's result for the share card.
    resultHistory.push(Boolean(correct));

    // Change film panel color.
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

    if (correct) {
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
      strikes += 1;

      setFeedback(
        message || 'WRONG ANSWER!',
        'error'
      );
    }

    updateStats();

    // Three strikes = game over.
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
  // SHARE RESULTS
  // =========================================

  function createShareResults() {
    const container = document.querySelector('.game-over-container');

    if (!container) return;

    let section = document.getElementById('shareResultsSection');

    if (!section) {
      section = document.createElement('section');
      section.id = 'shareResultsSection';
      section.className = 'share-results';
      section.setAttribute('aria-label', 'Share your results');

      // Place the share panel after the existing game-over actions.
      const actions = container.querySelector('.game-over-actions');

      if (actions) {
        actions.insertAdjacentElement('afterend', section);
      } else {
        container.appendChild(section);
      }
    }

    const date = new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });

    const resultLine = resultHistory
      .map(correct => correct ? '🟢' : '⚪')
      .join('');

    const shareText = [
      `PelikuLARO | PelikWHOla? - ${date}`,
      '',
      resultLine,
      '',
      `Score: ${score.toLocaleString()}`,
      '',
      'https://mayplottwistba.github.io/ph-castmaster/'
    ].join('\n');

    section.replaceChildren();

    const heading = document.createElement('div');
    heading.className = 'share-results-heading';

    const eyebrow = document.createElement('span');
    eyebrow.textContent = 'SHOW OFF YOUR RESULTS';

    const title = document.createElement('h3');
    title.textContent = 'Share Results';

    const description = document.createElement('p');
    description.textContent = 'Copy your results and challenge your friends!';

    heading.append(eyebrow, title, description);

    const preview = document.createElement('div');
    preview.className = 'share-results-preview';

    const previewText = document.createElement('pre');
    previewText.textContent = shareText;
    preview.appendChild(previewText);

    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.className = 'share-results-button';
    copyButton.id = 'copyResultsButton';
    copyButton.innerHTML = '<span aria-hidden="true">▣</span> COPY RESULTS';

    const status = document.createElement('p');
    status.className = 'share-results-status';
    status.id = 'shareResultsStatus';
    status.setAttribute('aria-live', 'polite');
    status.textContent = 'Ready to copy!';

    copyButton.addEventListener('click', async () => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(shareText);
        } else {
          const textarea = document.createElement('textarea');
          textarea.value = shareText;
          textarea.setAttribute('readonly', '');
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();

          const copied = document.execCommand('copy');
          textarea.remove();

          if (!copied) {
            throw new Error('Copy command was unsuccessful.');
          }
        }

        status.textContent = 'Copied! Share your results with your friends.';
        copyButton.innerHTML = '<span aria-hidden="true">✓</span> COPIED!';
      } catch (error) {
        status.textContent = 'Unable to copy automatically. Please select and copy the result text.';
        console.error('Could not copy results:', error);
      }
    });

    section.append(heading, preview, copyButton, status);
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

    // Retrieve previous high score safely.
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

    // Save new high score.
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

    // Final results.
    ui.finalScore.textContent =
      score.toLocaleString();

    ui.best.textContent =
      best.toLocaleString();

    // Build the shareable result after final score is calculated.
    createShareResults();

    // No finalRounds element in the HTML.
    // Do not attempt to access it.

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

      // Supports both array and object formats.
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

          // Original title.
          const originalTitle = String(
            film.originalTitle ||
            film.original_title ||
            ''
          ).trim();

          // Regular title.
          const regularTitle = String(
            film.title || ''
          ).trim();

          // Production companies.
          const companies =
            film.companies ||
            film.productionCompanies ||
            film.production_companies ||
            [];

          // Film ID.
          const filmId = String(
            film.id ??
            film.tmdb_id ??
            film.imdb_id ??
            `film-${index}`
          );

          // Runtime.
          const runtime = Number(
            film.runtime ||
            film.runtimeMinutes ||
            film.duration ||
            0
          );

          // Rating.
          const rating = Number(
            film.rating ??
            film.vote_average ??
            0
          );

          // Popularity.
          const popularity = Number(
            film.popularity ?? 0
          );

          // Cast.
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

            cast
          };
        })

        // Apply eligibility filters.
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
          'No eligible films found. Check runtime, year, rating, popularity, type, and cast fields in films.json.'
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

          filters: {
            runtimeGreaterThan: MIN_RUNTIME,
            yearGreaterThan: MIN_YEAR,
            ratingAtLeast: MIN_RATING,
            popularityGreaterThan: MIN_POPULARITY
          },

          titleDisplayPriority: [
            'originalTitle',
            'original_title',
            'title'
          ]
        }
      );

    } catch (error) {
      // Database loading failed.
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

      // Arrow down.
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

      // Arrow up.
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

      // Enter.
      } else if (
        event.key === 'Enter' &&
        activeSuggestion >= 0
      ) {
        event.preventDefault();

        chooseSuggestion(activeSuggestion);

      // Escape.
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
