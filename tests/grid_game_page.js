'use strict';

const fs = require('node:fs');
const path = require('node:path');

const folder = path.resolve(process.argv[2]);
const { Random, Game } = require(path.join(folder, 'grid_scripts.js'));

function record(level) {
  const base = { mode: level.mode, seed: level.seed, size: level.size, colors: level.colors, actions: level.actions, target: level.target, max_trials: level.maxTrials };
  const mode = Game.MODES[level.mode];
  if (mode.startCells === null) {
    return base;
  }
  const hidden = { ...base, start: level.start, characters: level.characters };
  return mode.mixed ? { ...hidden, cursor: level.cursor, words: level.words } : hidden;
}

function pageLevel({ mode, seed }) {
  const level = Game.generateLevel(mode, seed);
  return {
    record: record(level),
    start_image: level.start,
    start_cell: level.cursor,
    word_lines: Game.wordGroups(level).map(({ label, words }) => `${label}: ${words.join(' ')}`),
    start_text: Game.hasStartText(level),
  };
}

function pageTrial({ mode, seed, tokens, cells }) {
  const level = Game.generateLevel(mode, seed);
  const image = Game.runTokens(level, tokens, Random.seeded(cells));
  return { image, distance: Game.distance(image, level.target) };
}

function range(count) {
  return Array.from({ length: count }, (_, index) => index);
}

function draw(random, [name, ...values]) {
  if (name === 'sample') {
    return random.sample(range(values[0]), values[1]);
  }
  return name === 'choices' ? random.choices(values[0], values[1]) : random[name](...values);
}

function pageDraws({ seed, calls }) {
  const random = Random.seeded(seed);
  return calls.map((call) => draw(random, call));
}

const request = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify({
  levels: request.levels.map(pageLevel),
  trials: request.trials.map(pageTrial),
  draws: request.draws.map(pageDraws),
  texts: { empty: Game.EMPTY, colors: Game.COLOR_CHARACTERS, more_colors: Game.MORE_COLOR_CHARACTERS, start: Game.START_TEXT, output_format: Game.OUTPUT_FORMAT },
}));
