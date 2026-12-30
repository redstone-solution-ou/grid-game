'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { Random, Game } = require('./grid_scripts.js');

const MODES = ['easy', 'medium', 'medium_hard', 'hard', 'harder'];
const TORUS_MODES = ['easy', 'medium'];
const WALL_MODES = ['medium_hard', 'hard', 'harder'];
const MOVE_EFFECTS = ['down', 'left', 'right', 'up'];
const TELEPORT_EFFECTS = ['teleport_down', 'teleport_left', 'teleport_right', 'teleport_up'];
const START_TEXT = 'The grid already has colors on some cells at the start.';
const OUTPUT_FORMAT = 'Output format: reply with tokens only, separated by spaces. Each token is a color or an action. '
  + 'The goal is to make the target image. A reply with any other token is rejected.';
const LEVELS_0 = {
  easy: { colors: ['='], actions: { mgy: 'left', whq: 'down', hkb: 'right', uez: 'up' }, target: ['=..=', '....', '=...', '..=.'] },
  medium: {
    colors: ['jgl', 'ojx', 'mof', 'yok'],
    actions: { bqn: 'up', gyx: 'right', sjn: 'down', bad: 'left' },
    target: ['...$.', '.=.%.', '.....', '...%%', '@.=..'],
    start: ['.....', '.=...', '.....', '...$%', '.....'],
    characters: { jgl: '%', ojx: '=', mof: '@', yok: '$' },
  },
  medium_hard: {
    colors: ['myr', 'jjm', 'ixw', 'jpg'],
    actions: { btx: 'teleport_right', fey: 'right', qrc: 'teleport_down', kzm: 'left', dzn: 'down', xxk: 'teleport_left', pyx: 'up', lsn: 'teleport_up' },
    characters: { myr: '=', jjm: '@', ixw: '&', jpg: '#' },
    startCells: { '0,13': '&', '10,4': '&', '14,20': '@', '16,17': '&' },
    targetCells: { '0,13': '=', '5,5': '#', '8,12': '=', '10,4': '@', '14,20': '#', '15,22': '&', '16,17': '@', '21,8': '@' },
  },
  hard: {
    cursor: [23, 13],
    words: ['qni', 'vyr', 'szb', 'xka', 'ckx', 'rul', 'opt', 'hxe', 'iby', 'ftt', 'uqx', 'dje', 'ezv', 'dwt', 'umn', 'xgx', 'lrp', 'brc'],
    colors: ['ezv', 'opt', 'umn', 'dje', 'brc', 'xka', 'iby', 'uqx', 'vyr', 'xgx'],
    characters: { ezv: '#', opt: '+', umn: '-', dje: '[', brc: '>', xka: '!', iby: '|', uqx: '<', vyr: '}', xgx: '{' },
    actions: { ckx: 'up', dwt: 'left', hxe: 'teleport_up', ftt: 'teleport_right', qni: 'down', lrp: 'teleport_left', rul: 'right', szb: 'teleport_down' },
    startCells: { '11,17': '+', '39,8': '|', '44,3': '}' },
    targetCells: {
      '11,17': '+', '12,24': '!', '12,34': '<', '15,11': '}', '19,13': '>', '19,19': '|', '30,17': '<', '34,49': '{', '39,8': '{', '41,39': '-', '44,3': '[', '47,10': '#',
    },
  },
  harder: {
    cursor: [78, 54],
    characters: { diu: '!', zsc: '(', tjg: '=', knx: '}', maz: '-', xoh: '[', mcc: ')', zlw: '#', njp: ']', jlp: '+', hzd: '>', bke: '~', kuf: '?', dog: '%', kad: '^' },
    actions: { jzy: 'teleport_down', xlf: 'teleport_left', ihb: 'up', nac: 'teleport_right', omy: 'left', vll: 'teleport_up', biz: 'right', qyn: 'down', ntl: 'teleport_random' },
  },
};

function colored(image) {
  const cells = {};
  image.forEach((line, row) => [...line].forEach((cell, col) => {
    if (cell !== '.') {
      cells[`${row},${col}`] = cell;
    }
  }));
  return cells;
}

function wordOf(level) {
  return Object.fromEntries(Object.entries(level.actions).map(([word, effect]) => [effect, word]));
}

function changes(level, tokens, random) {
  const image = colored(Game.runTokens(level, tokens, random));
  const start = colored(level.start);
  return Object.fromEntries(Object.entries(image).filter(([cell, character]) => start[cell] !== character));
}

function solution(level) {
  const word = wordOf(level);
  const tokenOf = Object.fromEntries(level.colors.map((color) => [level.characters[color], color]));
  const back = 'teleport_left' in word ? [word.teleport_left] : [];
  const tokens = 'teleport_up' in word ? [word.teleport_up, word.teleport_left] : [];
  level.target.forEach((line) => {
    [...line].forEach((cell) => tokens.push(...(cell === '.' ? [word.right] : [tokenOf[cell], word.right])));
    tokens.push(...back, word.down);
  });
  return tokens;
}

function painted(level, [row, col], color) {
  const image = level.start.map((line) => [...line]);
  image[row][col] = level.characters[color];
  return image.map((cells) => cells.join(''));
}

function range(count) {
  return Array.from({ length: count }, (_, index) => index);
}

test('the level 0 of each mode is the level of game.py, with its words, colors, hidden effects, target, start image and start cell', () => {
  const easy = Game.generateLevel('easy', 0);
  assert.deepEqual([easy.colors, easy.actions, easy.target], [LEVELS_0.easy.colors, LEVELS_0.easy.actions, LEVELS_0.easy.target]);
  assert.deepEqual([easy.start, easy.cursor, easy.characters], [['....', '....', '....', '....'], [0, 0], { '=': '=' }]);
  const medium = Game.generateLevel('medium', 0);
  assert.deepEqual([medium.colors, medium.actions, medium.target, medium.start, medium.characters, medium.cursor],
    [LEVELS_0.medium.colors, LEVELS_0.medium.actions, LEVELS_0.medium.target, LEVELS_0.medium.start, LEVELS_0.medium.characters, [0, 0]]);
  const mediumHard = Game.generateLevel('medium_hard', 0);
  assert.deepEqual([mediumHard.colors, mediumHard.actions, mediumHard.characters, colored(mediumHard.start), colored(mediumHard.target)],
    [LEVELS_0.medium_hard.colors, LEVELS_0.medium_hard.actions, LEVELS_0.medium_hard.characters, LEVELS_0.medium_hard.startCells, LEVELS_0.medium_hard.targetCells]);
  const hard = Game.generateLevel('hard', 0);
  assert.deepEqual([hard.cursor, hard.words, hard.colors, hard.characters, hard.actions, colored(hard.start), colored(hard.target)],
    [LEVELS_0.hard.cursor, LEVELS_0.hard.words, LEVELS_0.hard.colors, LEVELS_0.hard.characters, LEVELS_0.hard.actions, LEVELS_0.hard.startCells, LEVELS_0.hard.targetCells]);
  const harder = Game.generateLevel('harder', 0);
  assert.deepEqual([harder.cursor, harder.characters, harder.actions], [LEVELS_0.harder.cursor, LEVELS_0.harder.characters, LEVELS_0.harder.actions]);
  assert.deepEqual(MODES.map((mode) => [Game.generateLevel(mode, 0).size, Game.generateLevel(mode, 0).maxTrials]), [[4, 5], [5, 8], [25, 8], [50, 8], [100, 10]]);
});

test('each level of the seeds 0 to 99 follows the rules of its mode', () => {
  const rules = {
    easy: { size: 4, colors: [1, 2], cells: [2, 4], start: [0, 0], effects: MOVE_EFFECTS },
    medium: { size: 5, colors: [3, 5], cells: [5, 8], start: [2, 4], effects: MOVE_EFFECTS },
    medium_hard: { size: 25, colors: [3, 5], cells: [5, 8], start: [2, 4], effects: [...MOVE_EFFECTS, ...TELEPORT_EFFECTS].sort() },
    hard: { size: 50, colors: [10, 10], cells: [10, 14], start: [3, 5], effects: [...MOVE_EFFECTS, ...TELEPORT_EFFECTS].sort() },
    harder: { size: 100, colors: [15, 15], cells: [15, 20], start: [4, 6], effects: [...MOVE_EFFECTS, ...TELEPORT_EFFECTS, 'teleport_random'].sort() },
  };
  for (const mode of MODES) {
    const rule = rules[mode];
    for (const seed of range(100)) {
      const level = Game.generateLevel(mode, seed);
      const words = [...level.colors, ...Object.keys(level.actions)];
      const targetCells = colored(level.target);
      const startCells = colored(level.start);
      const characters = level.colors.map((color) => level.characters[color]);
      assert.deepEqual([level.mode, level.seed, level.size, level.target.length], [mode, seed, rule.size, rule.size]);
      assert.ok(level.colors.length >= rule.colors[0] && level.colors.length <= rule.colors[1]);
      assert.ok(Object.keys(targetCells).length >= rule.cells[0] && Object.keys(targetCells).length <= rule.cells[1]);
      assert.ok(Object.keys(startCells).length >= rule.start[0] && Object.keys(startCells).length <= rule.start[1]);
      assert.ok(Object.keys(startCells).every((cell) => cell in targetCells));
      assert.deepEqual(new Set(Object.values(targetCells)), new Set(characters));
      assert.deepEqual(Object.values(level.actions).sort(), rule.effects);
      assert.equal(new Set(words).size, words.length);
      assert.ok(words.every((word) => mode === 'easy' && level.colors.includes(word) ? word.length === 1 : /^[a-z]{3}$/.test(word)));
      assert.deepEqual([...level.words].sort(), [...words].sort());
      assert.ok(level.cursor.every((value) => value >= 0 && value < rule.size));
    }
  }
});

test('a color name is never an action word, also when the generator draws an action word for a name', () => {
  assert.deepEqual(Game.randomWords(Random.seeded(0), 3, 1, [...'abcdefghijklmnopqrstuvw']).sort(), ['x', 'y', 'z']);
  const level = Game.generateLevel('medium', 1097);
  assert.deepEqual([level.colors, Object.keys(level.actions)], [['nzn', 'rfj', 'kjs'], ['hef', 'gke', 'rnq', 'ldh']]);
});

test('in easy, the start is an empty grid and the cell (0, 0), and a color prints its own character on the cell', () => {
  const level = Game.generateLevel('easy', 0);
  const word = wordOf(level);
  assert.deepEqual(Game.runTokens(level, ['=']), ['=...', '....', '....', '....']);
  assert.deepEqual(Game.runTokens(level, [word.right, word.down, '=']), ['....', '.=..', '....', '....']);
  assert.deepEqual(Game.runTokens(level, []), level.start);
});

test('in easy and medium, a word across each edge of the grid goes to the other side', () => {
  for (const mode of TORUS_MODES) {
    const level = Game.generateLevel(mode, 0);
    const word = wordOf(level);
    const [color, last] = [level.colors[0], level.size - 1];
    const crossings = { up: [[word.up], [last, 0]], left: [[word.left], [0, last]], down: [[word.up, word.down, word.down], [1, 0]], right: [[word.left, word.right, word.right], [0, 1]] };
    for (const [edge, [tokens, cell]] of Object.entries(crossings)) {
      assert.deepEqual(Game.runTokens(level, [...tokens, color]), painted(level, cell, color), `${mode}, ${edge} edge`);
    }
  }
});

test('from medium hard, a word off each edge of the grid does nothing, and the cell stays the same', () => {
  for (const mode of WALL_MODES) {
    const level = Game.generateLevel(mode, 0);
    const word = wordOf(level);
    const [color, last] = [level.colors[0], level.size - 1];
    const [row, col] = [level.cursor[0] + 3, level.cursor[1] + 4];
    const toCell = [...Array(3).fill(word.down), ...Array(4).fill(word.right)];
    const edges = { up: [0, col], left: [row, 0], right: [row, last], down: [last, col] };
    for (const [edge, cell] of Object.entries(edges)) {
      for (const count of [0, 1, 2, level.size]) {
        const tokens = [...toCell, word[`teleport_${edge}`], ...Array(count).fill(word[edge]), color];
        assert.deepEqual(Game.runTokens(level, tokens), painted(level, cell, color), `${mode}, ${edge} edge, ${count} times`);
      }
    }
    const corners = [[['up', 'left'], [0, 0]], [['up', 'right'], [0, last]], [['down', 'left'], [last, 0]], [['down', 'right'], [last, last]]];
    for (const [[vertical, horizontal], cell] of corners) {
      for (const count of [1, level.size]) {
        const tokens = [word[`teleport_${vertical}`], word[`teleport_${horizontal}`], ...Array(count).fill(word[vertical]), ...Array(count).fill(word[horizontal]), color];
        assert.deepEqual(Game.runTokens(level, tokens), painted(level, cell, color), `${mode}, corner ${cell}, ${count} times`);
      }
    }
  }
});

test('in medium, each trial starts from the start image, and a name prints its hidden character', () => {
  const level = Game.generateLevel('medium', 0);
  const word = wordOf(level);
  assert.deepEqual(Game.runTokens(level, []), LEVELS_0.medium.start);
  assert.deepEqual(changes(level, ['jgl', word.down, word.right, 'yok']), { '0,0': '%', '1,1': '$' });
});

test('a teleport goes to the edge of the grid in its direction, and a second use stays there', () => {
  const level = Game.generateLevel('medium_hard', 0);
  const word = wordOf(level);
  const toCell = [word.down, word.down, word.down, word.right, word.right, word.right, word.right];
  const edges = { teleport_up: '0,4', teleport_left: '3,0', teleport_right: '3,24', teleport_down: '24,4' };
  for (const [teleport, cell] of Object.entries(edges)) {
    assert.deepEqual(changes(level, [...toCell, word[teleport], 'myr']), { [cell]: '=' });
    assert.deepEqual(changes(level, [...toCell, word[teleport], word[teleport], 'myr']), { [cell]: '=' });
  }
  assert.deepEqual(changes(level, [word.up, word.left, 'myr']), { '0,0': '=' });
});

test('in hard, each trial starts on the start cell of the level', () => {
  const level = Game.generateLevel('hard', 0);
  const word = wordOf(level);
  assert.deepEqual(changes(level, ['ezv']), { '23,13': '#' });
  assert.deepEqual(changes(level, [word.up, word.left, 'ezv']), { '22,12': '#' });
  assert.deepEqual(changes(level, [word.teleport_up, word.teleport_left, 'ezv']), { '0,0': '#' });
});

test('the random teleport goes to the cell of the generator of the trial, a new cell at each use', () => {
  const level = Game.generateLevel('harder', 0);
  const teleport = wordOf(level).teleport_random;
  const name = level.colors[0];
  const character = level.characters[name];
  const generator = Random.seeded(5);
  const cells = range(3).map(() => `${generator.randrange(100)},${generator.randrange(100)}`);
  const painted = changes(level, [teleport, name, teleport, name, teleport, name], Random.seeded(5));
  assert.deepEqual(painted, Object.fromEntries(cells.filter((cell) => colored(level.start)[cell] !== character).map((cell) => [cell, character])));
  const shared = Random.seeded(5);
  const first = Game.runTokens(level, [teleport, name], shared);
  assert.notDeepEqual(Game.runTokens(level, [teleport, name], shared), first);
});

test('the distance counts the cells that are different from the target, and the tokens of a solution make the target', () => {
  assert.equal(Game.distance(['#...', '..%.'], ['....', '..#.']), 2);
  for (const mode of MODES) {
    const level = Game.generateLevel(mode, 3);
    const target = colored(level.target);
    const start = colored(level.start);
    assert.deepEqual(Game.runTokens(level, solution(level)), level.target, mode);
    assert.equal(Game.distance(Game.runTokens(level, solution(level)), level.target), 0);
    assert.equal(Game.distance(level.start, level.target), Object.keys(target).filter((cell) => start[cell] !== target[cell]).length);
  }
});

test('the prompt texts are those of game.py: the word lines, the start text from medium and the output format', () => {
  assert.equal(Game.START_TEXT, START_TEXT);
  assert.equal(Game.OUTPUT_FORMAT, OUTPUT_FORMAT);
  const easy = Game.generateLevel('easy', 0);
  assert.deepEqual(Game.wordGroups(easy), [{ label: 'Colors', words: ['='] }, { label: 'Actions', words: ['mgy', 'whq', 'hkb', 'uez'] }]);
  const medium = Game.generateLevel('medium', 0);
  assert.deepEqual(Game.wordGroups(medium), [{ label: 'Colors', words: LEVELS_0.medium.colors }, { label: 'Actions', words: ['bqn', 'gyx', 'sjn', 'bad'] }]);
  assert.deepEqual(Game.wordGroups(Game.generateLevel('hard', 0)), [{ label: 'Colors and actions', words: LEVELS_0.hard.words }]);
  assert.deepEqual(MODES.map((mode) => Game.hasStartText(Game.generateLevel(mode, 0))), [false, true, true, true, true]);
});

test('the page accepts the seeds 0 to 9999 of each mode, and refuses another seed or mode', () => {
  assert.deepEqual(Game.MODE_NAMES, MODES);
  assert.equal(Game.MAX_SEED, 9999);
  assert.deepEqual([0, 99, 9999].map(Game.isSeed), [true, true, true]);
  assert.deepEqual([-1, 10000, 1.5, '3', Number.NaN].map(Game.isSeed), [false, false, false, false, false]);
  assert.equal(Game.generateLevel('harder', 9999).seed, 9999);
  assert.throws(() => Game.generateLevel('harder', 10000), RangeError);
  assert.throws(() => Game.generateLevel('expert', 0), RangeError);
});
