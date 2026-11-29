
(() => {
  'use strict';

  // HulaWho? — weighted random film selection.
  const GAME_SECONDS = 15;
  const BASE_POINTS = 100;
  const MULTIPLIER_START = 1.5;
  const MULTIPLIER_FLOOR = 1.0;
  const MULTIPLIER_STEP_SECONDS = 1;
  const BEST_KEY = 'ffs-best-score-v1';
  const MAX_SUGGESTIONS = 10;

  // CATEGORY WEIGHTS
  const CATEGORY_WEIGHTS = {
    mainstream: 60,
    independent: 15,
    unclassified: 25
  };

  // FILM ELIGIBILITY FILTERS
  const MIN_RUNTIME = 60;
  const MIN_YEAR = 1970;
  const MIN_RATING = 4;
  const MIN_POPULARITY = 0.7;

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

    type: $('filmType'),
    year: $('filmYear'),
    origin: $('filmOrigin'),
    companies: $('companies'),
    title: $('filmTitle'),

    input: $('castInput'),
    suggestions: $('suggestions'),
    form: $('answerForm'),
    submit: $('submitButton'),

    title: $('filmTitle'),
    panel: document.querySelector('.film-title-panel'),

    feedback: $('feedback'),
    timer: $('timerValue'),
    timerBar: $('timerBar'),
    multiplier: $('multiplierValue'),
    multiplierBar: $('multiplierBar'),

    finalScore: $('finalScore'),
    finalRounds: $('finalRounds'),
    best: $('bestScore')
  };

  let films = [];
  let allCast = [];
  let pool = [];
  let currentFilm = null;

  let score = 0;
  let rounds = 0;
  let strikes = 0;
  let remaining = GAME_SECONDS;

  let timerId = null;
  let deadline = 0;
  let selectedCast = null;
  let suggestionItems = [];
  let activeSuggestion = -1;
  let answered = false;
  let loading = false;
  let transitionId = null;

  // BASIC HELPERS

  function showScreen(name) {
    Object.entries(screens).forEach(([key, el]) => {
      if (el) {
        el.classList.toggle('hidden', key !== name);
      }
    });

    window.scrollTo({
      top: 0,
      left: 0,
      behavior: 'instant'
    });
  }

  function normalize(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function shuffle(array) {
    const copy = array.slice();

    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));

      [copy[i], copy[j]] = [
        copy[j],
        copy[i]
      ];
    }

    return copy;
  }

  function randomItem(array) {
    return array[Math.floor(Math.random() * array.length)];
  }

  // CATEGORY CLASSIFICATION

  function filmCategory(film) {
    const value = normalize(
      film.category ||
      film.classification ||
      film.market ||
      ''
    );

    if (
      ['independent', 'indie', 'festival', 'arthouse', 'art house']
        .includes(value)
    ) {
      return 'independent';
    }

    if (
      ['mainstream', 'commercial', 'studio']
        .includes(value)
    ) {
      return 'mainstream';
    }

    return 'unclassified';
  }

  // FILM ELIGIBILITY

  function isEligibleFeature(film) {
  const type = normalize(film.type || '');

  const year = Number(film.year || 0);
  const runtime = Number(film.runtime || 0);
  const rating = Number(film.rating ?? film.vote_average ?? 0);
  const voteCount = Number(film.voteCount ?? film.vote_count ?? 0);
  const popularity = Number(film.popularity || 0);

  const category = filmCategory(film);

  // MOVIES ONLY — exclude entries without a movie type.
  if (!['movie', 'film'].includes(type)) return false;

  // Runtime must be above 60 minutes.
  if (runtime <= MIN_RUNTIME) return false;

  // Year must be after 1970.
  if (year <= MIN_YEAR) return false;

  // UNCLASSIFIED EXCEPTION:
  // Rating = 0, Vote Count = 0, Popularity >= 4.
  if (category === 'unclassified') {
    if (
      rating === 0 &&
      voteCount === 0 &&
      popularity >= 4
    ) {
      return true;
    }
  }

  // NORMAL REQUIREMENTS
  if (rating < MIN_RATING) return false;
  if (popularity <= MIN_POPULARITY) return false;

  return true;
}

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

  return text.includes('vivamax') || text.includes('viva films');
}

  function chooseWeightedFilm(available) {
  if (!available.length) return null;

  const vivamaxFilms = available.filter(isVivamaxFilm);

  const regularFilms = available.filter(
    film => !isVivamaxFilm(film)
  );

  // 10% chance to select a Vivamax film.
  if (vivamaxFilms.length && Math.random() < 0.05) {
    return randomItem(vivamaxFilms);
  }

  // If no regular films remain, use Vivamax films.
  if (!regularFilms.length) {
    return randomItem(vivamaxFilms);
  }

  // Existing category weights for non-Vivamax films.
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

  const availableCategories = Object.keys(categories)
    .filter(category => categories[category].length > 0);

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
    categories[availableCategories[availableCategories.length - 1]]
  );
}

  // PICK A FILM WITHOUT REPEATING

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

  // GAME STATS

  function updateStats() {
    ui.score.textContent = score.toLocaleString();
    ui.rounds.textContent = rounds.toLocaleString();

    [...ui.strikes.children].forEach((node, index) => {
      node.classList.toggle('active', index < strikes);
    });
  }

  function setFeedback(message, type = '') {
    ui.feedback.textContent = message;
    ui.feedback.className = `feedback ${type}`.trim();
  }

  // SCORING MULTIPLIER

  function getMultiplier(elapsed) {
    const drops = Math.floor(
      Math.max(0, elapsed) / MULTIPLIER_STEP_SECONDS
    );

    return Math.max(
      MULTIPLIER_FLOOR,
      MULTIPLIER_START - drops * 0.1
    );
  }

  // TIMER

  function updateClock() {
    if (answered || !currentFilm) return;

    remaining = Math.max(
      0,
      (deadline - Date.now()) / 1000
    );

    const elapsed = GAME_SECONDS - remaining;
    const multiplier = getMultiplier(elapsed);
    const points = Math.round(BASE_POINTS * multiplier);

    ui.timer.textContent = remaining.toFixed(1);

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
      `${multiplier.toFixed(1)}× ${points} PTS`;

    ui.multiplierBar.style.width =
      `${((multiplier - MULTIPLIER_FLOOR) /
        (MULTIPLIER_START - MULTIPLIER_FLOOR)) * 100}%`;

    if (remaining <= 0) {
      resolveAnswer(
        false,
        'TIMEOUT! The clock ran out.',
        null
      );
    }
  }

  function stopClock() {
    if (timerId) {
      clearInterval(timerId);
    }

    timerId = null;
  }

  function startClock() {
    stopClock();

    remaining = GAME_SECONDS;
    deadline = Date.now() + GAME_SECONDS * 1000;

    updateClock();

    timerId = setInterval(updateClock, 50);
  }

  // GLOBAL CAST AUTOCOMPLETE

  function hideSuggestions() {
    ui.suggestions.classList.add('hidden');
    ui.suggestions.replaceChildren();

    suggestionItems = [];
    activeSuggestion = -1;
  }

  function renderSuggestions() {
    const query = normalize(ui.input.value);

    selectedCast = null;
    ui.submit.disabled = true;

    if (!query || !currentFilm || answered) {
      return hideSuggestions();
    }

    const matches = allCast
      .filter(person => person.searchName.includes(query))
      .slice(0, MAX_SUGGESTIONS);

    suggestionItems = matches;
    activeSuggestion = -1;

    ui.suggestions.replaceChildren();

    if (!matches.length) {
      return hideSuggestions();
    }

    matches.forEach((person, index) => {
      const button = document.createElement('button');

      button.type = 'button';
      button.className = 'suggestion';
      button.setAttribute('role', 'option');
      button.textContent = person.name;

      button.addEventListener('mousedown', event => {
        event.preventDefault();
      });

      button.addEventListener('click', () => {
        chooseSuggestion(index);
      });

      ui.suggestions.appendChild(button);
    });

    ui.suggestions.classList.remove('hidden');
  }

  function chooseSuggestion(index) {
  const person = suggestionItems[index];

  if (!person || answered) return;

  selectedCast = person;
  ui.input.value = person.name;

  hideSuggestions();

  // Automatically submit the selected actor.
  const match = findCurrentFilmCastMatch(person);

  if (match) {
    resolveAnswer(true, '', match);
  } else {
    resolveAnswer(
      false,
      ` `,
      null
    );
  }
}
  // LOAD QUESTION

  function loadQuestion() {
    currentFilm = pickFilm();

    // Reset title panel to its original appearance.
    ui.panel.classList.remove('correct', 'wrong');

    if (!currentFilm) {
      return endGame(
        'You have completed all eligible films! Start a new game to reset the film pool.'
      );
    }

    answered = false;
    selectedCast = null;

    ui.input.value = '';
    ui.input.disabled = false;
    ui.submit.disabled = true;
    ui.pass.disabled = false;

    ui.companies.textContent = (currentFilm.companies || [])
  .map(company =>
    typeof company === 'string'
      ? company
      : company.name || ''
  )
  .filter(Boolean)
  .join(', ');
    ui.year.textContent = currentFilm.year || 'YEAR UNKNOWN';
    ui.origin.textContent = 'PHILIPPINES';

    // DISPLAY ORIGINAL TITLE FIRST.
    // Falls back to the regular title if unavailable.
    ui.title.textContent =
      currentFilm.originalTitle ||
      currentFilm.title ||
      'UNTITLED FILM';

    setFeedback(
      ' '
    );

    hideSuggestions();
    startClock();

    ui.input.focus({
      preventScroll: true
    });
  }

  // START GAME

  function startGame() {
    if (!films.length || loading) return;

    if (transitionId) {
      clearTimeout(transitionId);
      transitionId = null;
    }

    stopClock();

    score = 0;
    rounds = 0;
    strikes = 0;

    pool = shuffle(films);

    updateStats();
    showScreen('game');
    loadQuestion();
  }

  // ANSWER VALIDATION

  function findCurrentFilmCastMatch(person) {
    if (!person || !currentFilm) return null;

    return currentFilm.cast.find(candidate => {
      const sameId =
        candidate.id &&
        person.id &&
        String(candidate.id) === String(person.id);

      const sameName =
        normalize(candidate.name) === normalize(person.name);

      return sameId || sameName;
    }) || null;
  }

  function resolveAnswer(correct, message, person) {
    if (answered) return;

    answered = true;

    // Change the film panel background based on the answer.
    ui.panel.classList.remove('correct', 'wrong');
    ui.panel.classList.add(correct ? 'correct' : 'wrong');

    stopClock();
    hideSuggestions();

    ui.input.disabled = true;
    ui.submit.disabled = true;
    ui.pass.disabled = true;

    if (correct) {
      const elapsed =
        GAME_SECONDS -
        Math.max(0, (deadline - Date.now()) / 1000);

      const multiplier = getMultiplier(elapsed);
      const earned = Math.round(BASE_POINTS * multiplier);

      score += earned;
      rounds += 1;

      setFeedback(
        `Tama!! +${earned} points (${multiplier.toFixed(1)}×).`,
        'good'
      );

    } else {
      strikes += 1;
      setFeedback(message, 'bad');
    }

    updateStats();

    if (strikes >= 3) {
      transitionId = window.setTimeout(endGame, 1050);
    } else {
      transitionId = window.setTimeout(
        loadQuestion,
        correct ? 650 : 1250
      );
    }
  }

  function submitAnswer(event) {
    event.preventDefault();

    if (answered || !currentFilm) return;

    if (!selectedCast) {
      setFeedback(
        'Choose an actor from the suggestions first.',
        'bad'
      );

      return;
    }

    const match = findCurrentFilmCastMatch(selectedCast);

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

  function passQuestion() {
    if (answered) return;

    resolveAnswer(
      false,
      ' ',
      null
    );
  }

  // GAME OVER

  function endGame(reason = '') {
    stopClock();
    hideSuggestions();

    if (reason) {
      setFeedback(reason);
    }

    const previousBest = Number(
      localStorage.getItem(BEST_KEY) || 0
    );

    const best = Math.max(previousBest, score);

    localStorage.setItem(BEST_KEY, String(best));

    ui.finalScore.textContent = score.toLocaleString();
    ui.finalRounds.textContent = rounds.toLocaleString();
    ui.best.textContent = best.toLocaleString();

    showScreen('over');
  }

  // BUILD GLOBAL ACTOR INDEX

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

    return [...people.values()].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  // LOAD DATABASE

  async function loadDatabase() {
    loading = true;

    ui.start.disabled = true;
    ui.start.textContent = 'LOADING FILM DATABASE…';

    try {
      const response = await fetch(
        'data/films.json',
        { cache: 'no-store' }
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

      films = source
        .map(film => {
          // Original title can come from either naming convention.
          const originalTitle = String(
            film.originalTitle ||
            film.original_title ||
            ''
          ).trim();

          // Keep the regular title as a fallback.
          const regularTitle = String(
            film.title || ''
          ).trim();

          return {
            id: String(film.id),

            source: normalize(film.source || 'movie'),

            // Original title is preferred for display.
            title: originalTitle || regularTitle,

            originalTitle: originalTitle,

            year: Number(film.year) || null,

            runtime: Number(
              film.runtime ||
              film.runtimeMinutes ||
              film.duration ||
              0
            ),

            rating: Number(
              film.rating ??
              film.vote_average ??
              0
            ),

            popularity: Number(
              film.popularity ?? 0
            ),

            companies:
  film.companies ||
  film.productionCompanies ||
  film.production_companies ||
  [],

            type: normalize(film.type || 'movie'),

            category: filmCategory(film),

            cast: (film.cast || [])
              .filter(person => person && person.name)
              .map(person => ({
                id: String(
                  person.id || normalize(person.name)
                ),
                name: String(person.name).trim()
              }))
          };
        })
        .filter(film =>
          film.title &&
          film.id &&
          film.cast.length > 0 &&
          isEligibleFeature(film)
        );

      if (!films.length) {
        throw new Error(
          'No eligible films found. Check that films.json contains runtime, year, rating, popularity, and cast fields.'
        );
      }

      allCast = buildGlobalCastIndex(films);

      if (!allCast.length) {
        throw new Error(
          'No cast members were found in the film database.'
        );
      }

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

      ui.start.disabled = false;
      ui.start.textContent = 'Magsimula sa laro';

      setFeedback(
        `Database loaded: ${films.length} eligible films. Mainstream: ${categoryCounts.mainstream} | Independent: ${categoryCounts.independent} | Unclassified: ${categoryCounts.unclassified}.`
      );

      console.info('HulaWho database loaded:', {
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
      });

    } catch (error) {
      ui.start.disabled = true;
      ui.start.textContent = 'DATABASE NOT FOUND';

      const note = document.querySelector('.small-note');

      if (note) {
        note.textContent =
          `${error.message} See README.md for setup.`;
      }

      console.error(error);

    } finally {
      loading = false;
    }
  }

  // BUTTON EVENTS

  ui.start.addEventListener('click', startGame);

  ui.quit.addEventListener('click', () => {
    stopClock();

    if (transitionId) {
      clearTimeout(transitionId);
      transitionId = null;
    }

    showScreen('intro');
  });

  ui.again.addEventListener('click', startGame);

  ui.home.addEventListener('click', () => {
    stopClock();

    if (transitionId) {
      clearTimeout(transitionId);
      transitionId = null;
    }

    showScreen('intro');
  });

  ui.form.addEventListener('submit', submitAnswer);

  ui.pass.addEventListener('click', passQuestion);

  ui.input.addEventListener('input', renderSuggestions);

  ui.input.addEventListener('keydown', event => {
    if (
      event.key === 'ArrowDown' &&
      suggestionItems.length
    ) {
      event.preventDefault();

      activeSuggestion = Math.min(
        activeSuggestion + 1,
        suggestionItems.length - 1
      );

      [...ui.suggestions.children].forEach((el, index) => {
        el.classList.toggle(
          'active',
          index === activeSuggestion
        );
      });

    } else if (
      event.key === 'ArrowUp' &&
      suggestionItems.length
    ) {
      event.preventDefault();

      activeSuggestion = Math.max(
        activeSuggestion - 1,
        0
      );

      [...ui.suggestions.children].forEach((el, index) => {
        el.classList.toggle(
          'active',
          index === activeSuggestion
        );
      });

    } else if (
      event.key === 'Enter' &&
      activeSuggestion >= 0
    ) {
      event.preventDefault();
      chooseSuggestion(activeSuggestion);

    } else if (event.key === 'Escape') {
      hideSuggestions();
    }
  });

  ui.input.addEventListener('blur', () => {
    window.setTimeout(hideSuggestions, 120);
  });

  document.addEventListener('keydown', event => {
    if (
      screens.game.classList.contains('hidden') ||
      answered
    ) {
      return;
    }

    if (event.key === 'Escape') {
      passQuestion();
    }
  });

  // INITIALIZE

  loadDatabase();

})();
