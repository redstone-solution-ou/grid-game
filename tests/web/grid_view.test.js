'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { Game, View } = require('./grid_scripts.js');

const PAGE = path.resolve(__dirname, '..', '..', 'web', 'index.html');
const FORBIDDEN_WORDS = /\b(cursors?|moves?|moved|moving|teleports?|teleport_\w+|up|down|left|right|random|wrap|edges?|walls?)\b/i;
const HIDDEN_FIELDS = /\.(start|cursor|characters|actions)\b/;
const INK = '#1d1a33';
const WHITE = '#ffffff';
const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const IMAGE_WIDTHS = [268, 312, 322, 444, 532, 831];

globalThis.window = { devicePixelRatio: 1 };

function composer(runs, selected) {
  return { runs: runs.map(([word, count]) => ({ word, count })), selected };
}

function shown(state) {
  return [state.runs.map(View.chipText), state.selected];
}

function paintedImage(image, target, width, selected = null) {
  const painted = { squares: [], frames: [], points: [], arcs: [] };
  const context = {
    setTransform() {}, beginPath() {}, lineTo() {}, stroke() {}, fill() {}, fillText() {},
    fillRect(x, y, side) {
      painted.squares.push({ x: x + side / 2, y: y + side / 2, side });
    },
    strokeRect(x, y, side) {
      painted.frames.push({ x, y, side });
    },
    moveTo(x, y) {
      painted.points.push({ x, y });
    },
    arc(x, y, radius) {
      painted.arcs.push({ x, y, radius, line: this.lineWidth });
    },
  };
  View.drawImage({ style: {}, getContext: () => context }, image, target, width, selected);
  return painted;
}

function strokedCircles(image, target, width) {
  const circles = [];
  let arcs = [];
  const context = {
    setTransform() {}, moveTo() {}, lineTo() {}, fill() {}, fillText() {}, fillRect() {}, strokeRect() {},
    beginPath() {
      arcs = [];
    },
    arc(x, y, radius) {
      arcs.push({ x, y, radius });
    },
    stroke() {
      circles.push(...arcs.map((arc) => ({ ...arc, color: this.strokeStyle, width: this.lineWidth })));
    },
  };
  View.drawImage({ style: {}, getContext: () => context }, image, target, width);
  return circles;
}

function pageParts(html) {
  const scripts = {};
  const markup = html.replace(/<script id="([^"]+)">([\s\S]*?)<\/script>/g, (_, id, code) => {
    scripts[id] = code;
    return '';
  }).replace(/<style>[\s\S]*?<\/style>/g, '');
  return { scripts, markup };
}

test('each mode shows its name, its grid size and its trial count', () => {
  assert.deepEqual(Game.MODE_NAMES.map(View.modeText), [
    'Easy · 4 × 4 · 5 trials', 'Medium · 5 × 5 · 8 trials', 'Medium hard · 25 × 25 · 8 trials', 'Hard · 50 × 50 · 8 trials', 'Harder · 100 × 100 · 10 trials',
  ]);
});

test('the characters get their numbers in the sequence of their first cell in the target, row by row', () => {
  assert.deepEqual(View.colorNumbers(['..#%', '%.@.', '#..&']), { '#': 1, '%': 2, '@': 3, '&': 4 });
});

test('characters 1 to 8 get a full color, and characters 9 to 15 a white cell with a border in the colors 1 to 7', () => {
  const styles = Array.from({ length: 15 }, (_, index) => View.cellStyle(index + 1));
  assert.deepEqual(styles.slice(0, 8).map((style) => style.fill), PALETTE);
  assert.deepEqual(styles.slice(0, 8).map((style) => style.border), Array(8).fill(null));
  assert.deepEqual(styles.slice(0, 8).map((style) => style.ink), [WHITE, INK, INK, INK, INK, WHITE, WHITE, INK]);
  assert.deepEqual(styles.slice(8).map((style) => [style.fill, style.border, style.ink]), PALETTE.slice(0, 7).map((color) => [WHITE, color, INK]));
  assert.throws(() => View.cellStyle(16), RangeError);
});

test('the lists give the colored cells of an image and the different cells of a trial, with row 1 and col 1 at the top left', () => {
  const target = ['#..', '..%', '...'];
  const image = ['#.@', '...', '...'];
  assert.deepEqual(View.coloredCells(target).map(View.cellText), ['row 1 · col 1 · #', 'row 2 · col 3 · %']);
  assert.deepEqual(View.differentCells(image, target).map(View.differenceParts), [
    { place: 'row 1 · col 3', values: 'trial @ · target .' }, { place: 'row 2 · col 3', values: 'trial . · target %' },
  ]);
  assert.deepEqual(View.differentCells(target, target), []);
});

test('a tap on a key adds one token after the selected chip, and a chip holds a run of one word', () => {
  let state = View.addToken(composer([], -1), 'kqz');
  assert.deepEqual(shown(state), [['kqz ×1'], 0]);
  state = View.addToken(state, 'kqz');
  assert.deepEqual(shown(state), [['kqz ×2'], 0]);
  state = View.addToken(state, 'abc');
  assert.deepEqual(shown(state), [['kqz ×2', 'abc ×1'], 1]);
  state = View.addToken({ ...state, selected: 0 }, 'xyz');
  assert.deepEqual(shown(state), [['kqz ×2', 'xyz ×1', 'abc ×1'], 1]);
  state = View.addToken(state, 'abc');
  assert.deepEqual(shown(state), [['kqz ×2', 'xyz ×1', 'abc ×2'], 2]);
});

test('a chip holds 9999 tokens at most, and the next token of its word starts a new chip', () => {
  const full = composer([['kqz', 9999]], 0);
  assert.deepEqual(shown(View.addToken(full, 'kqz')), [['kqz ×9999', 'kqz ×1'], 1]);
  assert.deepEqual(View.runsOf(Array(20000).fill('a')).map(View.chipText), ['a ×9999', 'a ×9999', 'a ×2']);
});

test('the count of the selected chip goes from 1 to 9999, and − and + are active only when they change it', () => {
  const state = composer([['kqz', 37], ['abc', 1]], 0);
  assert.deepEqual(shown(View.setCount(state, 9999)), [['kqz ×9999', 'abc ×1'], 0]);
  assert.deepEqual(shown(View.setCount(state, 12000)), [['kqz ×9999', 'abc ×1'], 0]);
  assert.deepEqual(shown(View.setCount(state, 0)), [['kqz ×1', 'abc ×1'], 0]);
  assert.deepEqual(shown(View.stepCount(state, 1)), [['kqz ×38', 'abc ×1'], 0]);
  assert.deepEqual(shown(View.stepCount(state, -1)), [['kqz ×36', 'abc ×1'], 0]);
  assert.deepEqual([View.canStep(state, -1), View.canStep(state, 1)], [true, true]);
  assert.deepEqual([View.canStep({ ...state, selected: 1 }, -1), View.canStep(View.setCount(state, 9999), 1)], [false, false]);
});

test('Remove takes away the selected chip, selects the chip before it, and joins 2 chips of the same word', () => {
  const state = composer([['kqz', 2], ['abc', 1], ['kqz', 3], ['xyz', 4]], 1);
  assert.deepEqual(shown(View.removeRun(state)), [['kqz ×5', 'xyz ×4'], 0]);
  assert.deepEqual(shown(View.removeRun({ ...state, selected: 0 })), [['abc ×1', 'kqz ×3', 'xyz ×4'], 0]);
  assert.deepEqual(shown(View.removeRun(composer([['kqz', 2]], 0))), [[], -1]);
});

test('the tokens of a trial become chips again, with the last chip selected', () => {
  const tokens = ['kqz', 'kqz', 'abc', 'kqz'];
  const state = View.useTokens(tokens);
  assert.deepEqual(shown(state), [['kqz ×2', 'abc ×1', 'kqz ×1'], 2]);
  assert.deepEqual(View.tokensOf(state.runs), tokens);
  assert.equal(View.tokenCount(state.runs), 4);
  assert.equal(View.runsText(state.runs), 'kqz ×2 · abc ×1 · kqz ×1');
  assert.equal(View.runsText([]), 'No tokens');
  assert.deepEqual(shown(View.useTokens([])), [[], -1]);
});

test('typed or pasted words add their tokens after the selected chip, and an unknown word adds nothing', () => {
  const typed = View.typedTokens(' abc foo  def\nabc foo Abc ', ['abc', 'def']);
  assert.deepEqual(typed, { tokens: ['abc', 'def', 'abc'], unknown: ['foo', 'Abc'] });
  assert.equal(View.typedNote(typed.unknown), 'Not a word of this level: foo, Abc');
  assert.equal(View.typedNote([]), '');
  const state = View.insertTokens(composer([['abc', 1], ['xyz', 1]], 0), typed.tokens);
  assert.deepEqual(shown(state), [['abc ×2', 'def ×1', 'abc ×1', 'xyz ×1'], 2]);
});

test('a count and a seed are whole numbers in their ranges, and another text is refused', () => {
  assert.deepEqual(['37', ' 7 ', '007', '9999'].map(View.parseCount), [37, 7, 7, 9999]);
  assert.deepEqual(['0', '', '10000', '3.5', '1e3', '-2', 'x'].map(View.parseCount), [null, null, null, null, null, null, null]);
  assert.deepEqual(['0', '13', '9999'].map(View.parseSeed), [0, 13, 9999]);
  assert.deepEqual(['', '10000', '-1', '1e3', '2.0'].map(View.parseSeed), [null, null, null, null, null]);
  assert.equal(View.nextSeed(12), 13);
  assert.equal(View.nextSeed(9999), 0);
});

test('the send button gives the trial and the token count, and an empty trial is a valid trial', () => {
  assert.deepEqual(View.sendParts(3, 8, 41), { action: 'Send trial 3 of 8', count: '41 tokens' });
  assert.deepEqual(View.sendParts(15, 15, 1), { action: 'Send trial 15 of 15', count: '1 token' });
  assert.deepEqual(View.sendParts(1, 5, 0), { action: 'Send trial 1 of 5', count: 'empty trial' });
});

test('the score gives the distance of each trial, and each trial row gives its distance or success and its tokens', () => {
  assert.equal(View.distancesText([9, 5, 5, 0]), 'Distances: 9, 5, 5, 0');
  assert.equal(View.distancesText([]), 'Distances: none');
  assert.deepEqual(View.trialParts(3, 5, 41), { name: 'Trial 3', score: 'distance 5', count: '41 tokens' });
  assert.deepEqual(View.trialParts(4, 0, 1), { name: 'Trial 4', score: '✓ success', count: '1 token' });
  assert.deepEqual(View.trialParts(1, 3, 0), { name: 'Trial 1', score: 'distance 3', count: 'empty trial' });
});

test('the end panel gives the success or the best distance, and the buttons give the level that they start', () => {
  assert.equal(View.endText(8, [9, 5, 5, 0]), 'Success in 4 of 8 trials');
  assert.equal(View.endText(5, [0]), 'Success in 1 of 5 trials');
  assert.equal(View.endText(8, [9, 5, 2, 5, 3, 3, 4, 7]), 'No success in 8 trials · best distance 2');
  assert.deepEqual(View.endParts(8, [9, 5, 2, 5, 3, 3, 4, 7]), ['No success in 8 trials', 'best distance 2']);
  assert.deepEqual(View.endParts(5, [0]), ['Success in 1 of 5 trials']);
  assert.equal(View.nextText(13), 'Next level · seed 13');
  assert.deepEqual(View.startParts('medium_hard', 13), { action: 'Start Medium hard', seed: 'seed 13' });
});

test('a small grid shows the character in each cell, and a large grid shows a mark of 8 px or more with a line each 10 cells, in a white margin of 9 px', () => {
  const near = (value, wanted) => assert.ok(Math.abs(value - wanted) < 1e-9, `${value} is not ${wanted}`);
  assert.deepEqual(View.imageGeometry(4, 288), { size: 4, canvas: 256, margin: 0, cell: 64, text: true, mark: 60, ring: 28, ringLine: 3, lines: [] });
  const medium = View.imageGeometry(5, 288);
  assert.deepEqual([medium.canvas, medium.margin, medium.text, medium.lines], [288, 0, true, []]);
  near(medium.cell, 57.6);
  near(medium.mark, 53.6);
  near(medium.ring, 24.8);
  assert.equal(View.imageGeometry(5, 120).text, true);
  const mediumHard = View.imageGeometry(25, 444);
  assert.deepEqual([mediumHard.canvas, mediumHard.margin, mediumHard.text, mediumHard.ringLine, mediumHard.lines], [444, 9, false, 2, [10, 20]]);
  near(mediumHard.cell, (444 - 2 * 9) / 25);
  near(mediumHard.mark, (444 - 2 * 9) / 25 - 4);
  near(mediumHard.ring, ((444 - 2 * 9) / 25 - 4) / 2 + 3);
  const harder = View.imageGeometry(100, 268);
  assert.deepEqual([harder.canvas, harder.margin, harder.cell, harder.text, harder.mark, harder.ring, harder.lines], [268, 9, 2.5, false, 8, 7, [10, 20, 30, 40, 50, 60, 70, 80, 90]]);
  assert.deepEqual(View.imageGeometry(50, 444).lines, [10, 20, 30, 40]);
});

test('each ring of a trial image and each selection is on the mark of its own cell, also at the edges, and each mark and each ring stays in the image', () => {
  for (const size of Game.MODE_NAMES.map((name) => Game.MODES[name].size)) {
    const target = Array.from({ length: size }, (_, row) => (row === 1 ? `%#${'%'.repeat(size - 2)}` : '%'.repeat(size)));
    const image = Array(size).fill('#'.repeat(size));
    const cells = View.differentCells(image, target);
    const corners = [[0, 0], [0, size - 1], [size - 1, 0], [size - 1, size - 1]].map(([row, col]) => ({ row, col }));
    for (const width of IMAGE_WIDTHS) {
      const where = `${size} × ${size} at ${width} px`;
      const { canvas, mark, ring } = View.imageGeometry(size, width);
      const painted = paintedImage(image, target, width);
      const marks = painted.squares.filter((square) => square.side === mark);
      const rings = painted.arcs.filter((arc) => arc.radius === ring);
      const step = marks[1].x - marks[0].x;
      assert.equal(marks.length, size * size, `${where}: one mark on each cell`);
      marks.forEach((square, index) => {
        const [row, col] = [Math.floor(index / size), index % size];
        assert.ok(Math.abs(square.x - (marks[0].x + col * step)) < 1e-9 && Math.abs(square.y - (marks[0].y + row * step)) < 1e-9, `${where}: the mark of row ${row + 1} · col ${col + 1} is at ${square.x}, ${square.y}, not on a regular grid of ${step} px`);
        assert.ok(square.x - mark / 2 >= 0 && square.y - mark / 2 >= 0 && square.x + mark / 2 <= canvas && square.y + mark / 2 <= canvas, `${where}: the mark of row ${row + 1} · col ${col + 1} is not in the image`);
      });
      const ringsAt = new Map();
      rings.forEach((arc) => ringsAt.set(`${arc.x} ${arc.y}`, (ringsAt.get(`${arc.x} ${arc.y}`) || 0) + 1));
      assert.equal(rings.length, 2 * cells.length, `${where}: a ring with its white line on each different cell`);
      cells.forEach((cell) => {
        const square = marks[cell.row * size + cell.col];
        assert.equal(ringsAt.get(`${square.x} ${square.y}`), 2, `${where}: the ring of row ${cell.row + 1} · col ${cell.col + 1} is not on the mark of its cell`);
      });
      rings.forEach((arc) => assert.ok(Math.min(arc.x, arc.y) - arc.radius - arc.line / 2 >= 0 && Math.max(arc.x, arc.y) + arc.radius + arc.line / 2 <= canvas, `${where}: the ring at ${arc.x}, ${arc.y} is not in the image`));
      for (const corner of corners) {
        const selection = paintedImage(image, target, width, corner).frames.at(-1);
        const square = marks[corner.row * size + corner.col];
        assert.deepEqual([selection.x + selection.side / 2, selection.y + selection.side / 2], [square.x, square.y], `${where}: the selection of row ${corner.row + 1} · col ${corner.col + 1} is not on the mark of its cell`);
      }
    }
  }
});

test('the white line of a ring hides no part of the ink line of another ring, also when the rings overlap', () => {
  const angles = Array.from({ length: 32 }, (_, index) => (index * Math.PI) / 16);
  const covers = (stroke, [x, y]) => Math.abs(Math.hypot(x - stroke.x, y - stroke.y) - stroke.radius) <= stroke.width / 2;
  for (const size of Game.MODE_NAMES.map((name) => Game.MODES[name].size)) {
    const target = Array.from({ length: size }, (_, row) => (row === 1 ? `%#${'%'.repeat(size - 2)}` : '%'.repeat(size)));
    const image = target.map((line, row) => (row < 3 ? '#'.repeat(size) : line));
    for (const width of IMAGE_WIDTHS) {
      const { ring } = View.imageGeometry(size, width);
      const circles = strokedCircles(image, target, width).filter((circle) => circle.radius === ring);
      assert.equal(circles.filter((circle) => circle.color === INK).length, View.differentCells(image, target).length);
      circles.forEach((circle, index) => {
        const later = circles.slice(index + 1).filter((other) => other.color !== INK);
        const hidden = circle.color === INK && angles.some((angle) => later.some((other) => covers(other, [circle.x + ring * Math.cos(angle), circle.y + ring * Math.sin(angle)])));
        assert.ok(!hidden, `${size} × ${size} at ${width} px: a later white line hides a part of the ink line of the ring at ${circle.x}, ${circle.y}`);
      });
    }
  }
});

test('the frame of the grid and its line each 10 cells are on the borders of the cells', () => {
  for (const size of Game.MODE_NAMES.map((name) => Game.MODES[name].size)) {
    const image = Array(size).fill('#'.repeat(size));
    for (const width of IMAGE_WIDTHS) {
      const where = `${size} × ${size} at ${width} px`;
      const { mark, lines } = View.imageGeometry(size, width);
      const painted = paintedImage(image, image, width);
      const marks = painted.squares.filter((square) => square.side === mark);
      const step = marks[1].x - marks[0].x;
      const border = (index) => marks[0].x + (index - 0.5) * step;
      const onePixel = (value, wanted) => Math.abs(value - wanted) <= 1 + 1e-9;
      const [frame] = painted.frames;
      assert.ok(onePixel(frame.x, border(0)) && onePixel(frame.y, border(0)) && onePixel(frame.x + frame.side, border(size)), `${where}: the frame from ${frame.x} to ${frame.x + frame.side} is not on the borders of the cells, ${border(0)} and ${border(size)}`);
      lines.forEach((line, index) => {
        const [down, across] = painted.points.slice(2 * index, 2 * index + 2);
        assert.ok(onePixel(down.x, border(line)) && onePixel(across.y, border(line)), `${where}: the line before col and row ${line + 1} is at ${down.x}, not on the border of the cells, ${border(line)}`);
        assert.ok(onePixel(down.y, frame.y) && onePixel(across.x, frame.x), `${where}: the line before col and row ${line + 1} does not start at the frame`);
      });
    }
  }
});

test('the label of a list of cells gives its count of rows, because a phone shows no scroll bar', () => {
  assert.equal(View.listLabel('Different cells', 18), 'Different cells · 18');
  assert.equal(View.listLabel('Colored cells', 1), 'Colored cells · 1');
});

test('the label of an image gives its rows on a small grid, and its count of colored cells on a large grid', () => {
  assert.equal(View.imageLabel('Target image', ['=..=', '....', '=...', '..=.']), 'Target image, 4 × 4 cells: =..= / .... / =... / ..=.');
  const large = Array.from({ length: 25 }, (_, row) => (row === 3 ? `#${'.'.repeat(23)}%` : '.'.repeat(25)));
  assert.equal(View.imageLabel('Image of trial 2', large), 'Image of trial 2, 25 × 25 cells, 2 colored cells');
});

test('the texts of the page outside its scripts and the texts of the view use no word of a hidden rule', () => {
  const { markup } = pageParts(fs.readFileSync(PAGE, 'utf8'));
  const texts = markup.replace(/<[^>]*>/g, ' ');
  const attributes = [...markup.matchAll(/\s(?:title|aria-[a-z]+|alt|placeholder|value|label|data-[a-z-]+)="([^"]*)"/g)].map((match) => match[1]);
  assert.doesNotMatch(texts, FORBIDDEN_WORDS);
  attributes.forEach((value) => assert.doesNotMatch(value, FORBIDDEN_WORDS));
  const level = Game.generateLevel('harder', 0);
  const viewTexts = [
    ...Game.MODE_NAMES.map(View.modeText), View.sendParts(1, 15, 0).count, View.distancesText([3, 0]), View.endText(15, [3, 0]),
    View.typedNote(['foo']), View.imageLabel('Target image', level.target), View.nextText(1), View.startParts('harder', 1).action,
    ...Game.wordGroups(level).map((group) => group.label), Game.START_TEXT, Game.OUTPUT_FORMAT,
  ];
  viewTexts.forEach((text) => assert.doesNotMatch(text, FORBIDDEN_WORDS));
});

test('the view script and the controls of the page read no hidden field of a level: its start, its start cell, its characters or its effects', () => {
  const { scripts } = pageParts(fs.readFileSync(PAGE, 'utf8'));
  assert.deepEqual(Object.keys(scripts), ['random-script', 'rules-script', 'view-script', 'ui-script']);
  assert.doesNotMatch(scripts['view-script'], HIDDEN_FIELDS);
  assert.doesNotMatch(scripts['ui-script'], HIDDEN_FIELDS);
  assert.match(scripts['rules-script'], HIDDEN_FIELDS);
});
