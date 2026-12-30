'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { Random, Game, View } = require('./grid_scripts.js');
const { seededRandom } = require('./seeded_random.js');

const GAME_DIR = path.resolve(__dirname, '..', '..', 'web');
const PAGE_FILE = 'index.html';
const SANDBOX = 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';
const LOGIN_COOKIE = 'host_login';
const LOGIN_TOKEN = 'e2e-login';
const SEED = 2027;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
const DESKTOP_FROM = 900;
const LEFT_COLUMN = 480;
const COLUMN_GAP = 24;
const STICKY_TOP = 16;
const SWEEP_WIDTHS = [...Array.from({ length: 97 }, (_, index) => 320 + 10 * index), 375, 899, 1119, 1239];
const KEYBOARD_WIDTHS = [320, 390, 899, 900, 1119, 1120, 1239, 1240, 1280, 1920];
const SCREENSHOT_WIDTHS = [320, 390, 900, 1280];
const LIST_FLOOR = 152;
const ONE_LINE = '.nowrap, .key-word, .key-note, .chip, .place, .values, #send-action, #send-count, #next-level, .use, #edit-notes, #remove-chip, label, .group-label';
const LAYOUT_RULES = { smallestTarget: 48, smallestFont: 16, textSpace: 8, desktopFrom: DESKTOP_FROM, leftColumn: LEFT_COLUMN, columnGap: COLUMN_GAP, oneLine: ONE_LINE, listFloor: LIST_FLOOR };
const DOUBLE_TAP_MILLISECONDS = 500;
const MANY_CELLS = 100;
const RING_WIDTHS = [320, 1280];
const SLOWEST_PRESS_MILLISECONDS = 5000;
const INK = [0x1d, 0x1a, 0x33];
const INK_TOLERANCE = 32;
const SHORT_WINDOWS = [{ width: 1280, height: 500 }, { width: 900, height: 400 }];
const LANDSCAPE = { width: 844, height: 390 };
const LAST_ROW_WIDTHS = [390, 320];
const FORBIDDEN_WORDS = /\b(cursors?|moves?|moved|moving|teleports?|teleport_\w+|up|down|left|right|random|wrap|edges?|walls?)\b/i;
const CELL_PLACE = /row (\d+) · col (\d+)/g;
const LEVEL_SEEDS = { desktop: 0, phone: 1 };
const WALL_MODES = ['medium_hard', 'hard', 'harder'];
const SWEEP_LEVEL = { mode: 'harder', seed: 7, trials: Game.MODES.harder.maxTrials - 1, count: View.MAX_COUNT, note: 'WWWW' };
const SWEEP_KEYS = `harder, ${SWEEP_LEVEL.trials} trials and the keys`;
const SWEEP_END = `harder, ${SWEEP_LEVEL.trials + 1} trials and the end panel`;
const SWEEP_LAST_TRIAL = `harder trial ${SWEEP_LEVEL.trials + 1}`;
const LONGEST_START = { mode: 'medium_hard', seed: Game.MAX_SEED };
const RANDOM_TELEPORTS = 3;
const MOST_TAB_STOPS = 400;
const COMPUTER_FROM = { width: 1240, height: 600 };
const COMPUTER_SIZES = [{ width: 1240, height: 600 }, { width: 1280, height: 720 }, { width: 1280, height: 800 }, { width: 1920, height: 1080 }];
const COMPUTER_SWEEP = { widths: [1239, ...Array.from({ length: 18 }, (_, index) => 1240 + 40 * index), 1241, 1812, 1813], heights: [599, 600, 719, 720, 1080] };
const HEIGHT_CHANGE = [{ width: 1920, height: 1080 }, { width: 1920, height: 900 }];
const COMPUTER_RULES = {
  oneLine: ONE_LINE, smallestFont: 14, textSpace: 2, header: 88, gap: 12, padding: 16, bottomPadding: 12, widest: 1920, side: { less: 318, most: 588 }, pageFloor: 720, imageInset: 28, imageRoom: 70,
  columnRoom: 210, cellColumn: 200, listGap: 4, selectSlack: 2, chipsFloor: 140, notepadFloor: 110, keySide: 284, chipSide: 256, key: { width: 52, height: 44, gap: 6 }, control: 40, send: 48, row: 32,
};
const COMPUTER_REGIONS = ['.top', '.target-card', '.key-side', '.chip-side', '.end-panel, .notepad-box', '.trials-box'];
const LONG_CHIPS = { size: { width: 1280, height: 720 }, count: 160 };
const BROWSERS = {
  overlay: { args: ['--enable-features=OverlayScrollbar'] },
  classic: { ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-features=OverlayScrollbar,FluentOverlayScrollbar'] },
};
const NOTEPAD = { label: 'Notepad', placeholder: 'Your notes on the colors and the actions', length: 4000, lines: 3 };
const NOTEPAD_TEXTS = ['The key moves the cursor up, then a teleport to row 101 · col 101?', 'teleport_left goes to the edge, then right and down'];

function servedFile(root, url) {
  const name = path.normalize(decodeURIComponent(new URL(url, 'http://localhost').pathname));
  const file = path.join(root, name);
  return file.startsWith(root + path.sep) && file.endsWith('.html') && fs.existsSync(file) ? file : null;
}

function loggedIn(request) {
  return (request.headers.cookie || '').split(/;\s*/).includes(`${LOGIN_COOKIE}=${LOGIN_TOKEN}`);
}

function startSandboxServer(root, answers) {
  const server = http.createServer((request, response) => {
    const file = servedFile(root, request.url);
    const status = !loggedIn(request) ? 401 : file ? 200 : 404;
    answers.push(`${request.url} ${status}`);
    if (status !== 200) {
      response.writeHead(status).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': SANDBOX, 'x-content-type-options': 'nosniff' });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function watchPage(page, errors, requests) {
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfailed', (request) => errors.push(`failed request ${request.url()}`));
  page.on('dialog', (dialog) => errors.push(`dialog ${dialog.message()}`));
  page.on('request', (request) => requests.push(request.url()));
}

function steps(count, forward, back) {
  return count >= 0 ? Array(count).fill(forward) : Array(-count).fill(back);
}

function wordOf(level) {
  return Object.fromEntries(Object.entries(level.actions).map(([word, effect]) => [effect, word]));
}

function planOf(level) {
  const word = wordOf(level);
  const tokenOf = Object.fromEntries(level.colors.map((color) => [level.characters[color], color]));
  const teleports = Object.hasOwn(word, 'teleport_up');
  const tokens = teleports ? [word.teleport_up, word.teleport_left] : [];
  let [row, col] = teleports ? [0, 0] : level.cursor;
  const ends = [];
  for (const cell of View.coloredCells(level.target)) {
    tokens.push(...steps(cell.row - row, word.down, word.up), ...steps(cell.col - col, word.right, word.left), tokenOf[cell.character]);
    [row, col] = [cell.row, cell.col];
    ends.push(tokens.length);
  }
  const split = ends.slice(0, Math.floor(ends.length / 2)).reverse().find((end) => Game.distance(Game.runTokens(level, tokens.slice(0, end)), level.target) > 0) || 0;
  return { tokens, split };
}

function edgeTokens(level, color) {
  const word = wordOf(level);
  const side = (step) => Array.from({ length: level.size - 1 }, () => [color, step]).flat();
  return [word.teleport_up, word.teleport_left, ...side(word.right), ...side(word.down), ...side(word.left), ...side(word.up)];
}

function topRowTokens(level, color) {
  const word = wordOf(level);
  return [word.teleport_up, word.teleport_left, ...Array.from({ length: level.size }, () => [color, word.right]).flat()];
}

function allCellTokens(level, color) {
  const word = wordOf(level);
  const row = Array.from({ length: level.size }, () => [color, word.right]).flat();
  return [word.teleport_up, word.teleport_left, ...Array.from({ length: level.size }, () => [...row, word.teleport_left, word.down]).flat()];
}

function onEdge(size) {
  return (row, col) => [row, col].some((value) => value === 0 || value === size - 1);
}

function paintsEach(image, character, inRegion) {
  return image.every((line, row) => [...line].every((cell, col) => !inRegion(row, col) || cell === character));
}

function changedCells(before, after) {
  return after.flatMap((line, row) => [...line].flatMap((character, col) => (character === before[row][col] ? [] : [{ row, col, character }])));
}

function edgeMovePlan(level) {
  const [row, col] = level.cursor;
  const walls = WALL_MODES.includes(level.mode);
  const cell = { row: walls ? 0 : level.size - 1, col };
  const color = level.colors.find((name) => level.characters[name] !== level.start[cell.row][cell.col]);
  const place = walls ? 'the cell at the edge, because the cursor stays' : 'the cell on the other side of the grid';
  return { up: wordOf(level).up, count: row + 1, color, cell: { ...cell, character: level.characters[color] }, place };
}

function snapshotInPage() {
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (walker.currentNode.parentElement.closest('script, style') === null && walker.currentNode.data.trim() !== '') {
      texts.push(walker.currentNode.data);
    }
  }
  const elements = [...document.body.querySelectorAll('*')].filter((node) => node.closest('script, style') === null);
  const attributes = elements.flatMap((node) => [...node.attributes].map((attribute) => `${node.tagName.toLowerCase()} ${attribute.name}=${attribute.value}`));
  const generated = elements.flatMap((node) => ['::before', '::after'].map((part) => getComputedStyle(node, part).content)).filter((content) => !['none', 'normal'].includes(content));
  const keyStyles = [...document.querySelectorAll('.key')].map((key) => ['backgroundColor', 'color', 'borderColor'].map((name) => getComputedStyle(key)[name]).join(' '));
  return {
    title: document.title, texts, attributes, generated, keyStyles,
    values: [...document.querySelectorAll('input, select')].map((node) => node.value),
    canvases: [...document.querySelectorAll('canvas')].map((canvas) => canvas.toDataURL()),
  };
}

function firstDifference(twin, real) {
  const [twinItems, realItems] = [twin, real].map((value) => (Array.isArray(value) ? value : [value]));
  const index = Array.from({ length: Math.max(twinItems.length, realItems.length) }, (_, position) => position).find((position) => twinItems[position] !== realItems[position]);
  return index === undefined ? null : `item ${index}: twin ${JSON.stringify(twinItems[index])}, page ${JSON.stringify(realItems[index])}`;
}

async function referenceImage(page, canvasSelector, image, target, selected) {
  return page.evaluate(({ selector, image: shown, target: goal, selected: cell }) => {
    const canvas = document.querySelector(selector);
    const copy = document.createElement('canvas');
    GridView.drawImage(copy, shown, goal, parseFloat(canvas.style.width), cell);
    return { page: canvas.toDataURL(), reference: copy.toDataURL() };
  }, { selector: canvasSelector, image, target, selected });
}

function expectedCells(player) {
  const places = new Set();
  const add = (cells) => cells.forEach(({ row, col }) => places.add(`${row + 1},${col + 1}`));
  add(View.coloredCells(player.level.target));
  player.trials.forEach((trial) => add(View.differentCells(trial.image, player.level.target)));
  return places;
}

function checkTexts(player, snapshot, when) {
  const shown = [snapshot.title, ...snapshot.texts, ...snapshot.attributes, ...snapshot.values, ...snapshot.generated];
  shown.forEach((text) => assert.doesNotMatch(text, FORBIDDEN_WORDS, `${when}: the page shows a word of a hidden rule in "${text}"`));
  const places = expectedCells(player);
  for (const text of shown) {
    for (const [, row, col] of text.matchAll(CELL_PLACE)) {
      assert.ok(places.has(`${row},${col}`), `${when}: the page shows the cell row ${row} · col ${col}, which is not in the target list or in a list of different cells`);
    }
  }
  if (player.trials.length === 0 && Game.hasStartText(player.level)) {
    assert.ok(!shown.some((text) => text.includes(player.level.start.join(' / '))), `${when}: the page shows the start image`);
  }
  if (player.level.mode !== 'easy') {
    assert.equal(new Set(snapshot.keyStyles).size <= 1, true, `${when}: the keys have different styles: ${[...new Set(snapshot.keyStyles)].join(' | ')}`);
  }
}

async function pageLists(page) {
  return page.evaluate(() => ({
    groups: [...document.querySelectorAll('.key-group')].map((group) => ({
      label: group.querySelector('.group-label').textContent,
      words: [...group.querySelectorAll('.key')].map((key) => key.dataset.word),
      keys: [...group.querySelectorAll('.key')].map((key) => key.textContent),
    })),
    startText: !document.getElementById('start-text').hidden,
    targetList: document.getElementById('target-cells-box').hidden ? null : [...document.querySelectorAll('#target-cells .cell-button')].map((node) => node.textContent),
    targetLabel: document.querySelector('#target-cells-box .group-label').textContent,
    distances: document.getElementById('distances').textContent,
    rows: [...document.querySelectorAll('details.trial')].map((row) => ({
      number: Number(row.dataset.trial),
      open: row.open,
      summary: row.querySelector('summary').textContent,
      cells: [...row.querySelectorAll('.cell-button')].map((node) => node.textContent),
      label: row.querySelector('.group-label') === null ? null : row.querySelector('.group-label').textContent,
      tokens: row.querySelector('.trial-tokens').textContent,
      canvas: row.querySelector('canvas') !== null,
    })),
  }));
}

function trialSummary(number, trial) {
  const parts = View.trialParts(number, trial.distance, trial.tokens.length);
  return `${parts.name} · ${parts.score} · ${parts.count}`;
}

async function checkLists(player, when) {
  const { level, trials } = player;
  const lists = await pageLists(player.page);
  const keys = (words) => words.map((word) => `${word}${player.notes[word] || ''}`);
  assert.deepEqual(lists.groups, Game.wordGroups(level).map(({ label, words }) => ({ label, words, keys: keys(words) })), `${when}: the keys are not the words of the prompt with the notes`);
  assert.equal(lists.startText, Game.hasStartText(level), `${when}: the start text`);
  assert.deepEqual(lists.targetList, View.hasCellList(level.size) ? View.coloredCells(level.target).map(View.cellText) : null, `${when}: the list of the target`);
  if (lists.targetList !== null) {
    assert.equal(lists.targetLabel, View.listLabel('Colored cells', lists.targetList.length), `${when}: the label of the target list`);
  }
  assert.equal(lists.distances, View.distancesText(trials.map((trial) => trial.distance)), `${when}: the distances`);
  assert.deepEqual(lists.rows.map((row) => row.number), trials.map((_, index) => index + 1).reverse(), `${when}: the trial rows are not the newest first`);
  for (const row of lists.rows) {
    const trial = trials[row.number - 1];
    const cells = trial.distance === 0 ? [] : View.differentCells(trial.image, level.target).map((cell) => {
      const parts = View.differenceParts(cell);
      return `${parts.place} · ${parts.values}`;
    });
    assert.equal(row.summary, trialSummary(row.number, trial), `${when}: the title of trial ${row.number}`);
    assert.deepEqual(row.cells, cells, `${when}: the different cells of trial ${row.number}`);
    assert.equal(row.label, trial.distance === 0 ? null : View.listLabel('Different cells', cells.length), `${when}: the label of the list of trial ${row.number}`);
    assert.equal(row.tokens, View.runsText(View.runsOf(trial.tokens)), `${when}: the tokens of trial ${row.number}`);
    assert.equal(row.canvas, trial.distance !== 0, `${when}: trial ${row.number} shows an image only when it is not a success`);
  }
  return lists;
}

async function checkImages(player, lists, when) {
  const { page, level, trials } = player;
  const target = await referenceImage(page, '#target-image', level.target, level.target, player.targetCell);
  assert.equal(target.page, target.reference, `${when}: the target image is not the image of the target alone`);
  for (const row of lists.rows.filter((shown) => shown.open && shown.canvas)) {
    const index = row.number - 1;
    const image = await referenceImage(page, `#trial-image-${index}`, trials[index].image, level.target, player.trialCells[index] || null);
    assert.equal(image.page, image.reference, `${when}: the image of trial ${row.number} is not the trial image with its different cells`);
    if (!player.trialCells[index]) {
      await checkInk(player, index, when);
    }
  }
}

async function checkFairPlay(player, when) {
  const snapshot = await player.page.evaluate(snapshotInPage);
  checkTexts(player, snapshot, when);
  const lists = await checkLists(player, when);
  await checkImages(player, lists, when);
  if (player.twin) {
    const twin = await player.twin.evaluate(snapshotInPage);
    for (const part of Object.keys(snapshot)) {
      assert.equal(firstDifference(twin[part], snapshot[part]), null, `${when}: the twin page with other hidden effects, start image, start cell and characters shows another ${part}`);
    }
    player.twinChecks += 1;
  }
  player.fairPlayChecks += 1;
}

async function installTwin(page) {
  await page.evaluate(() => {
    const realLevel = GridGame.generateLevel;
    const rotated = (items) => [...items.slice(1), items[0]];
    window.twinImages = [];
    GridGame.generateLevel = (mode, seed) => {
      const level = realLevel(mode, seed);
      const words = Object.keys(level.actions);
      const effects = rotated(Object.values(level.actions));
      const characters = mode === 'easy' ? level.characters : Object.fromEntries(level.colors.map((name, index) => [name, rotated(level.colors.map((color) => level.characters[color]))[index]]));
      const start = GridGame.hasStartText(level) ? level.start.map((line) => line.slice(1) + line[0]) : level.start;
      const cursor = level.cursor.map((value) => (value + 1) % level.size);
      return { ...level, actions: Object.fromEntries(words.map((word, index) => [word, effects[index]])), characters, start, cursor };
    };
    GridGame.runTokens = () => {
      if (window.twinImages.length === 0) {
        throw new Error('The twin page has no image for this trial.');
      }
      return window.twinImages.shift();
    };
  });
}

function pages(player) {
  return player.twin ? [player.page, player.twin] : [player.page];
}

async function press(player, page, locator) {
  await (player.touch ? locator.tap() : locator.click());
}

async function nextFrames(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function pressTwice(player, page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (player.touch) {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.dblclick(x, y);
  }
}

async function chooseLevel(player, mode, seed) {
  const other = seed === 0 ? 1 : seed - 1;
  for (const page of pages(player)) {
    await page.selectOption('#mode', mode);
    await page.fill('#seed', String(other));
    await page.fill('#seed', String(seed));
  }
  startExpectedLevel(player, mode, seed);
}

function startExpectedLevel(player, mode, seed, { keepNotes = false } = {}) {
  Object.assign(player, { level: Game.generateLevel(mode, seed), trials: [], composer: { runs: [], selected: -1 }, notes: keepNotes ? player.notes : {}, targetCell: null, trialCells: [] });
}

function isOver(player) {
  const distances = player.trials.map((trial) => trial.distance);
  return distances.includes(0) || distances.length >= player.level.maxTrials;
}

async function checkEnd(player, when) {
  const distances = player.trials.map((trial) => trial.distance);
  for (const page of pages(player)) {
    assert.deepEqual(await page.evaluate(() => [document.getElementById('compose').hidden, document.getElementById('end-panel').hidden]), [true, false], `${when}: the end panel replaces the keys`);
    assert.equal(await page.textContent('#end-text'), View.endText(player.level.maxTrials, distances), `${when}: the end text`);
  }
}

async function composerState(page) {
  return page.evaluate(() => ({
    chips: [...document.querySelectorAll('.chip')].map((chip) => chip.textContent),
    selected: [...document.querySelectorAll('.chip')].findIndex((chip) => chip.getAttribute('aria-pressed') === 'true'),
    send: document.getElementById('send').textContent,
    count: document.getElementById('chip-tools').hidden ? null : document.getElementById('count').value,
    notepad: document.getElementById('notepad').value,
    selectedInBox: (() => {
      const chip = document.querySelector('.chip[aria-pressed="true"]');
      const [box, place] = chip === null ? [null, null] : [chip.closest('.chips-box').getBoundingClientRect(), chip.getBoundingClientRect()];
      return chip === null ? null : place.top >= box.top - 1 && place.bottom <= box.bottom + 1;
    })(),
  }));
}

async function checkComposer(player, when) {
  const { runs, selected } = player.composer;
  const parts = View.sendParts(player.trials.length + 1, player.level.maxTrials, View.tokenCount(runs));
  const wanted = { chips: runs.map(View.chipText), selected, send: `${parts.action}${parts.count}`, count: runs.length === 0 ? null : String(runs[selected].count) };
  for (const [index, page] of pages(player).entries()) {
    const state = { ...wanted, notepad: player.notepads[index], selectedInBox: runs.length === 0 ? null : true };
    assert.deepEqual(await composerState(page), state, `${when}: the chips of the composer, the selected chip in the visible part of the chips box, and the text of the notepad`);
  }
}

async function writeNotepads(player, texts) {
  for (const [index, page] of pages(player).entries()) {
    await page.fill('#notepad', texts[index]);
  }
  player.notepads = pages(player).map((_, index) => texts[index].slice(0, NOTEPAD.length));
}

function notepadFieldInPage() {
  const node = document.getElementById('notepad');
  const style = getComputedStyle(node);
  return {
    tag: node.tagName.toLowerCase(), labels: [...node.labels].map((label) => label.textContent), placeholder: node.placeholder, maxLength: node.maxLength, spellcheck: node.spellcheck,
    autocomplete: node.getAttribute('autocomplete'), autocapitalize: node.getAttribute('autocapitalize'), resize: style.resize, fontSize: style.fontSize, monospace: style.fontFamily === getComputedStyle(document.getElementById('seed')).fontFamily,
    afterEndPanel: node.closest('.composer') !== null && document.getElementById('end-panel').nextElementSibling.contains(node),
  };
}

async function checkNotepadField(player, log) {
  const wanted = { tag: 'textarea', labels: [NOTEPAD.label], placeholder: NOTEPAD.placeholder, maxLength: NOTEPAD.length, spellcheck: false, autocomplete: 'off', autocapitalize: 'off', resize: 'none', fontSize: '16px', monospace: true, afterEndPanel: true };
  for (const page of pages(player)) {
    assert.deepEqual(await page.evaluate(notepadFieldInPage), wanted, 'the notepad field');
  }
  log.push(`  notepad: a textarea "${NOTEPAD.label}" after the end panel, monospace 16 px, ${NOTEPAD.length} characters at most, placeholder "${NOTEPAD.placeholder}"`);
}

async function checkNotepadReload(context, run, errors, log) {
  const page = await openPage(context, run, errors, []);
  await page.fill('#notepad', NOTEPAD_TEXTS[0]);
  await page.reload();
  assert.equal(await page.inputValue('#notepad'), '', 'a reload clears the notepad, because the page stores nothing');
  await page.close();
  log.push('  a reload clears the notepad');
}

async function setKeyNote(player, word, note) {
  for (const page of pages(player)) {
    await press(player, page, page.locator('#edit-notes'));
    await page.fill(`.note-key[data-word="${word}"] input`, note);
    await press(player, page, page.locator('#edit-notes'));
  }
  player.notes[word] = note;
}

async function checkRestart(player, log) {
  const { mode, seed, words } = player.level;
  await setKeyNote(player, words[0], 'abcd');
  await sendTrial(player, `${mode}/${seed} trial 1, before a restart`);
  for (const page of pages(player)) {
    assert.equal(await page.textContent('#start-level'), `${View.startParts(mode, seed).action} · ${View.startParts(mode, seed).seed}`);
    await page.waitForTimeout(DOUBLE_TAP_MILLISECONDS + 100);
    await press(player, page, page.locator('#start-level'));
    await page.waitForTimeout(DOUBLE_TAP_MILLISECONDS + 100);
  }
  startExpectedLevel(player, mode, seed, { keepNotes: true });
  await checkComposer(player, `${mode}/${seed} after a restart`);
  await checkFairPlay(player, `${mode}/${seed} after a restart`);
  log.push(`  a restart of ${mode}/${seed} with Start removes the trial, and keeps the key note "abcd" of ${words[0]} and the text of the notepad`);
}

async function tapKeys(player, tokens) {
  for (const run of View.runsOf(tokens)) {
    player.composer = View.addToken(player.composer, run.word);
    const { runs, selected } = player.composer;
    const count = runs[selected].count + run.count - 1;
    for (const page of pages(player)) {
      await press(player, page, page.locator(`.key[data-word="${run.word}"]`));
      if (count !== runs[selected].count) {
        await page.fill('#count', String(count));
      }
    }
    player.composer = View.setCount(player.composer, count);
  }
}

async function typeWords(player, tokens, extra = []) {
  for (const page of pages(player)) {
    await page.fill('#typed', [...tokens, ...extra].join(' '));
    await page.press('#typed', 'Enter');
  }
  player.composer = View.insertTokens(player.composer, tokens);
}

async function compose(player, tokens, when) {
  await (player.touch ? tapKeys(player, tokens) : typeWords(player, tokens));
  await checkComposer(player, when);
}

function scrollTrialsInPage() {
  const box = document.getElementById('trials-box');
  box.scrollTop = box.scrollHeight;
  return box.scrollTop;
}

function sendPlaceInPage() {
  const box = document.getElementById('send').getBoundingClientRect();
  return { left: box.left + window.scrollX, top: box.top + window.scrollY, width: box.width, height: box.height };
}

async function timedPress(player, page, locator, twice = false) {
  const start = Date.now();
  await (twice ? pressTwice(player, page, locator) : press(player, page, locator));
  await nextFrames(page);
  return Date.now() - start;
}

async function sendTrial(player, when, { twice = false } = {}) {
  await checkFairPlay(player, `${when}, before the send`);
  const tokens = View.tokensOf(player.composer.runs);
  const image = Game.runTokens(player.level, tokens, player.cells);
  const sendBox = await player.page.evaluate(sendPlaceInPage);
  const computer = isComputer(player.page.viewportSize());
  const times = [];
  for (const page of pages(player)) {
    if (page === player.twin) {
      await page.evaluate((shown) => window.twinImages.push(shown), image);
    }
    const scrolled = computer ? await page.evaluate(scrollTrialsInPage) : 0;
    await page.waitForTimeout(DOUBLE_TAP_MILLISECONDS + 100);
    times.push(await timedPress(player, page, page.locator('#send'), twice));
    if (computer) {
      assert.equal(await page.evaluate(() => document.getElementById('trials-box').scrollTop), 0, `${when}: after the send, the trials column is not at its top`);
      player.columnTops += page === player.page && scrolled > 0 ? 1 : 0;
    }
  }
  player.trials.push({ tokens, image, distance: Game.distance(image, player.level.target), sendTime: times[0] });
  player.trialCells.push(null);
  if (computer) {
    assert.deepEqual(await layoutFaults(player), [], `${when}: the computer layout after the send`);
    player.computerChecks += 1;
  }
  if (isOver(player)) {
    await checkEnd(player, `${when}, after the send`);
  } else {
    await checkComposer(player, `${when}, after the send`);
    assert.deepEqual(await player.page.evaluate(sendPlaceInPage), sendBox, `${when}: the send moves the Send button, thus a double tap can hit another control`);
  }
  await checkFairPlay(player, `${when}, after the send`);
  return player.trials[player.trials.length - 1];
}

async function useTokens(player, number) {
  for (const page of pages(player)) {
    const row = page.locator(`details.trial[data-trial="${number}"]`);
    if (!(await row.evaluate((node) => node.open))) {
      await press(player, page, row.locator('summary'));
    }
    await press(player, page, row.locator('.use'));
  }
  player.composer = View.useTokens(player.trials[number - 1].tokens);
  await checkComposer(player, `after "Use these tokens" of trial ${number}`);
}

function scrollStateInPage() {
  return [window.scrollY, ...[...document.querySelectorAll('#target-card, .composer, .chips-box, #trials-box, .cell-list')].map((node) => node.scrollTop)];
}

function highlightInPage({ id, image, target, cell }) {
  const canvas = document.getElementById(id);
  const width = parseFloat(canvas.style.width);
  const paint = (selected) => {
    const copy = document.createElement('canvas');
    GridView.drawImage(copy, image, target, width, selected);
    return copy.getContext('2d').getImageData(0, 0, copy.width, copy.height).data;
  };
  const [plain, marked] = [paint(null), paint(cell)];
  const changed = [...Array(plain.length / 4).keys()].filter((pixel) => [0, 1, 2].some((channel) => plain[4 * pixel + channel] !== marked[4 * pixel + channel]));
  const [xs, ys] = [changed.map((pixel) => pixel % canvas.width), changed.map((pixel) => Math.floor(pixel / canvas.width))];
  const [scale, box] = [canvas.width / width, canvas.getBoundingClientRect()];
  return { left: box.left + Math.min(...xs) / scale, top: box.top + Math.min(...ys) / scale, right: box.left + (Math.max(...xs) + 1) / scale, bottom: box.top + (Math.max(...ys) + 1) / scale };
}

function hiddenInPage({ rect, selector, index }) {
  const node = document.querySelectorAll(selector)[index];
  const views = [{ name: 'the screen', left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }];
  for (let parent = node.parentElement; parent !== document.documentElement; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY !== 'visible') {
      const area = parent.getBoundingClientRect();
      const [left, top] = [area.left + parent.clientLeft, area.top + parent.clientTop];
      views.push({ name: `the scroll box ${parent.id ? `#${parent.id}` : `.${parent.className}`}`, left, top, right: left + parent.clientWidth, bottom: top + parent.clientHeight });
    }
  }
  return views.filter((view) => rect.left < view.left - 1 || rect.top < view.top - 1 || rect.right > view.right + 1 || rect.bottom > view.bottom + 1)
    .map((view) => `${rect.top.toFixed(1)} to ${rect.bottom.toFixed(1)} px is not in ${view.name} (${view.top.toFixed(1)} to ${view.bottom.toFixed(1)} px)`);
}

function cellOf({ row, col }) {
  return { row, col };
}

function trialList(player, number) {
  const { image } = player.trials[number - 1];
  return {
    name: `the list of trial ${number}`, list: `details.trial[data-trial="${number}"] .cell-list`, canvas: `trial-image-${number - 1}`, image, target: player.level.target,
    cells: View.differentCells(image, player.level.target), select: (cell) => {
      player.trialCells[number - 1] = cell;
    },
  };
}

function targetList(player) {
  const { target } = player.level;
  return {
    name: 'the target list', list: '#target-cells', canvas: 'target-image', image: target, target, cells: View.coloredCells(target), select: (cell) => {
      player.targetCell = cell;
    },
  };
}

async function selectionView(page, where, index) {
  const highlight = await page.evaluate(highlightInPage, { id: where.canvas, image: where.image, target: where.target, cell: cellOf(where.cells[index]) });
  const row = await page.locator(`${where.list} .cell-button`).nth(index).boundingBox();
  const rect = { left: row.x, top: row.y, right: row.x + row.width, bottom: row.y + row.height };
  return {
    row, highlightHidden: await page.evaluate(hiddenInPage, { rect: highlight, selector: `#${where.canvas}`, index: 0 }),
    rowHidden: await page.evaluate(hiddenInPage, { rect, selector: `${where.list} .cell-button`, index }), scrolls: await page.evaluate(scrollStateInPage),
  };
}

async function tapAt(player, page, box) {
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await (player.touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await nextFrames(page);
}

function checkInView(view, where, index, when, rowStays) {
  const row = `row ${index + 1} of ${where.cells.length} of ${where.name}`;
  assert.deepEqual(view.highlightHidden, [], `${when}: after a tap on ${row}, the selected cell is not in view`);
  if (rowStays) {
    assert.deepEqual(view.rowHidden, [], `${when}: after a tap on ${row}, this row is not in view`);
  }
}

async function unselectInPlace(player, page, view, when) {
  await tapAt(player, page, view.row);
  assert.deepEqual(await page.evaluate(scrollStateInPage), view.scrolls, `${when}: a tap that removes the selection scrolls the page or a list`);
}

async function checkSelectedCell(player, log, { last = false } = {}) {
  const { page, trials } = player;
  const number = trials.length;
  const where = trialList(player, number);
  const position = last ? where.cells.length - 1 : 0;
  const cell = where.cells[position];
  const button = page.locator(`${where.list} .cell-button`).nth(position);
  const times = [];
  const views = [];
  for (const shown of pages(player)) {
    times.push(await timedPress(player, shown, shown.locator(`${where.list} .cell-button`).nth(position)));
    views.push(await selectionView(shown, where, position));
  }
  assert.ok(times[0] < SLOWEST_PRESS_MILLISECONDS, `a tap on a row of a list of ${where.cells.length} cells takes ${times[0]} ms`);
  where.select(cellOf(cell));
  assert.equal(await button.getAttribute('aria-pressed'), 'true');
  views.forEach((view) => checkInView(view, where, position, 'after a tap on a row of a list', true));
  const ringed = await referenceImage(page, `#${where.canvas}`, where.image, where.target, player.trialCells[number - 1]);
  const plain = await referenceImage(page, `#${where.canvas}`, where.image, where.target, null);
  assert.equal(ringed.page, ringed.reference, 'a tap on a different cell puts a ring on its cell');
  assert.notEqual(ringed.reference, plain.reference);
  await checkFairPlay(player, 'with a ring on a different cell');
  for (const [index, shown] of pages(player).entries()) {
    await unselectInPlace(player, shown, views[index], 'after a second tap on a row of a list');
  }
  where.select(null);
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  log.push(`    a tap on "${await button.textContent()}" (row ${position + 1} of ${where.cells.length}) puts a ring on its cell in the image of trial ${number} in ${times[0]} ms, and the cell and the row are in view. A second tap removes the ring and scrolls nothing`);
}

function ringsInPage({ id, image, target }) {
  const width = parseFloat(document.getElementById(id).style.width);
  const { ring } = GridView.imageGeometry(image.length, width);
  const copy = document.createElement('canvas');
  const context = copy.getContext('2d');
  const centers = new Set();
  const arc = context.arc.bind(context);
  context.arc = (x, y, radius, ...rest) => {
    if (radius === ring) {
      centers.add(`${x} ${y}`);
    }
    arc(x, y, radius, ...rest);
  };
  GridView.drawImage(copy, image, target, width);
  return { width, rings: centers.size };
}

function inkFaultsInPage({ id, image, target, ink, tolerance }) {
  const canvas = document.getElementById(id);
  const width = parseFloat(canvas.style.width);
  const scale = canvas.width / width;
  const geometry = GridView.imageGeometry(image.length, width);
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  const [radius, inside] = [geometry.ring * scale, (geometry.ringLine * scale) / 2 - Math.SQRT1_2];
  const isInk = (at) => [0, 1, 2].every((channel) => Math.abs(pixels[at + channel] - ink[channel]) <= tolerance);
  const reach = Math.ceil(radius + inside) + 1;
  const span = (middle) => Array.from({ length: 2 * reach + 1 }, (_, step) => Math.floor(middle) - reach + step);
  const onLine = ([x, y]) => span(y).flatMap((row) => span(x).filter((col) => Math.abs(Math.hypot(col + 0.5 - x, row + 0.5 - y) - radius) <= inside).map((col) => 4 * (row * canvas.width + col)));
  const rings = GridView.differentCells(image, target).map((cell) => {
    const line = onLine(GridView.cellCenter(geometry, cell).map((value) => value * scale));
    return { place: `row ${cell.row + 1} · col ${cell.col + 1}`, pixels: line.length, wrong: line.filter((at) => !isInk(at)).length };
  });
  const faults = rings.filter((ring) => ring.pixels === 0 || ring.wrong > 0).map((ring) => `${ring.place}: ${ring.wrong} of ${ring.pixels} pixels`);
  return { rings: rings.length, fewest: Math.min(...rings.map((ring) => ring.pixels)), faults: faults.length, first: faults.slice(0, 3) };
}

async function checkInk(player, index, when) {
  const trial = player.trials[index];
  const ink = await player.page.evaluate(inkFaultsInPage, { id: `trial-image-${index}`, image: trial.image, target: player.level.target, ink: INK, tolerance: INK_TOLERANCE });
  assert.equal(ink.faults, 0, `${when}: in the image of trial ${index + 1}, ${ink.faults} of ${ink.rings} rings have a pixel on their ink line that is not ink: ${ink.first.join(', ')}`);
  player.ink.images += 1;
  player.ink.rings += ink.rings;
  player.ink.fewest = Math.min(player.ink.fewest, ink.fewest);
  return ink;
}

async function checkRings(player, index) {
  const { page, level } = player;
  const trial = player.trials[index];
  const viewport = page.viewportSize();
  const widths = [];
  for (const width of RING_WIDTHS) {
    await page.setViewportSize({ width, height: viewport.height });
    await nextFrames(page);
    const drawn = await page.evaluate(ringsInPage, { id: `trial-image-${index}`, image: trial.image, target: level.target });
    assert.equal(drawn.rings, trial.distance, `at ${width} px, the image of trial ${index + 1} has ${drawn.rings} rings with their own center, not ${trial.distance}`);
    const image = await referenceImage(page, `#trial-image-${index}`, trial.image, level.target, null);
    assert.equal(image.page, image.reference, `at ${width} px, the image of trial ${index + 1} is not the trial image with its different cells`);
    const ink = await checkInk(player, index, `at ${width} px`);
    if (width === RING_WIDTHS[0]) {
      await addScreenshot(player, `the image of trial ${index + 1} at ${width} px`, `trial_${index + 1}_${width}`, false, page.locator(`#trial-image-${index}`));
    }
    widths.push(`image of ${drawn.width} px at ${width} px, ${ink.fewest} or more ink pixels on each ring`);
  }
  await page.setViewportSize(viewport);
  await nextFrames(page);
  return widths;
}

async function checkManyCells(player, log) {
  const { level } = player;
  const color = level.colors[0];
  const trials = [['the 4 edges of the grid', edgeTokens(level, color), onEdge(level.size)], ['each cell of the grid', allCellTokens(level, color), () => true]];
  for (const [name, tokens, inRegion] of trials) {
    await useTokens(player, 1);
    await compose(player, tokens, `a trial that paints ${name}`);
    const trial = await sendTrial(player, `harder trial ${player.trials.length + 1}, which paints ${name}`);
    assert.ok(paintsEach(trial.image, level.characters[color], inRegion), `the trial that paints ${name} leaves a cell of it with no color ${color}`);
    assert.ok(trial.distance > MANY_CELLS, `the trial that paints ${name} has ${trial.distance} different cells`);
    assert.ok(trial.sendTime < SLOWEST_PRESS_MILLISECONDS, `the send of the trial that paints ${name} takes ${trial.sendTime} ms`);
    const widths = await checkRings(player, player.trials.length - 1);
    log.push(`    trial ${player.trials.length}: ${tokens.length} tokens paint ${name}. The send takes ${trial.sendTime} ms, and the list gives the ${trial.distance} different cells. The image has ${trial.distance} rings, each with its own center and with only ink on its ink line: ${widths.join(', ')}`);
    await checkSelectedCell(player, log, { last: true });
  }
}

function tokensPlaceInPage(number) {
  const row = document.querySelector(`details.trial[data-trial="${number}"]`);
  const image = row.querySelector('canvas').getBoundingClientRect();
  const tokens = row.querySelector('.trial-tokens').getBoundingClientRect();
  return { tokens: tokens.top - image.bottom, tokensHeight: tokens.height, use: row.querySelector('.use').getBoundingClientRect().bottom - image.bottom };
}

async function placeLastRow(page, where) {
  await page.locator(`${where.list} .cell-button`).last().evaluate((node) => {
    const list = node.closest('.cell-list');
    list.scrollTop = list.scrollHeight;
    node.scrollIntoView({ block: 'start' });
  });
  await nextFrames(page);
}

async function checkLastRow(player, where, when, { rowStays = true, screenshot = null } = {}) {
  const { page } = player;
  const index = where.cells.length - 1;
  await placeLastRow(page, where);
  const before = await page.evaluate(scrollStateInPage);
  const row = await page.locator(`${where.list} .cell-button`).nth(index).boundingBox();
  await tapAt(player, page, row);
  where.select(cellOf(where.cells[index]));
  const view = await selectionView(page, where, index);
  checkInView(view, where, index, when, rowStays);
  if (screenshot) {
    await addScreenshot(player, `${when}, after a tap on the last row of ${where.name}`, screenshot, false);
  }
  const rowShown = view.rowHidden.length === 0;
  await (rowShown ? unselectInPlace(player, page, view, when) : press(player, page, page.locator(`${where.list} .cell-button`).nth(index)));
  where.select(null);
  const scroll = (before[0] - view.scrolls[0]).toFixed(0);
  return `the page scrolls ${scroll} px, and the selected cell ${rowShown ? 'and the row are' : 'is'} in the screen`;
}

async function sendTopRowTrial(player, log) {
  const { level } = player;
  await useTokens(player, 1);
  const tokens = topRowTokens(level, level.colors[0]);
  await compose(player, tokens, 'a trial that paints the top row');
  const trial = await sendTrial(player, `harder trial ${player.trials.length + 1}, which paints the top row`);
  assert.ok(trial.distance > MANY_CELLS, `the trial that paints the top row has ${trial.distance} different cells`);
  log.push(`    trial ${player.trials.length}: ${tokens.length} tapped tokens paint the top row of the grid, ${trial.distance} different cells`);
  return player.trials.length;
}

async function checkLastRowsAt(player, size, lists, log, rowStays) {
  const when = `at ${size.width} × ${size.height} px`;
  for (const [index, where] of lists.entries()) {
    const result = await checkLastRow(player, where, when, { rowStays, screenshot: `last_row_${size.width}x${size.height}_${index === 0 ? 'trial' : 'target'}` });
    log.push(`    ${when}, a tap on the last row of ${where.name} at the top of the screen (row ${where.cells.length} of ${where.cells.length}): ${result}`);
  }
}

async function checkTokensPlace(player, number, log) {
  const { page } = player;
  const { width, height } = page.viewportSize();
  const place = await page.evaluate(tokensPlaceInPage, number);
  assert.ok(place.tokens < height, `at ${width} px, the tokens of trial ${number} are ${place.tokens} px below its image`);
  log.push(`    at ${width} px: the tokens of trial ${number} start ${place.tokens.toFixed(0)} px below its image. They are ${place.tokensHeight.toFixed(0)} px high, thus "Use these tokens" is ${place.use.toFixed(0)} px below the image`);
}

async function screenshotTrialRow(player, list, number) {
  const { page } = player;
  const { width } = page.viewportSize();
  await page.locator(list).evaluate((node) => {
    node.scrollTop = 0;
  });
  await addScreenshot(player, `the row of trial ${number} at ${width} px`, `top_row_trial_${width}`, false, page.locator(`details.trial[data-trial="${number}"]`));
}

async function checkLastRows(player, log) {
  const number = await sendTopRowTrial(player, log);
  const lists = [trialList(player, number), targetList(player)];
  for (const width of LAST_ROW_WIDTHS) {
    const size = { width, height: PHONE.height };
    await setViewports(player, size);
    await screenshotTrialRow(player, lists[0].list, number);
    await checkLastRowsAt(player, size, lists, log, true);
    await checkTokensPlace(player, number, log);
  }
  await setViewports(player, LANDSCAPE);
  await checkLastRowsAt(player, LANDSCAPE, lists, log, false);
  await setViewports(player, PHONE);
  await checkFairPlay(player, 'after the taps on the last rows');
}

async function setViewports(player, size) {
  for (const page of pages(player)) {
    await page.setViewportSize(size);
    await nextFrames(page);
  }
}

async function tapLastTargetRow(player, page, when, screenshot) {
  const where = targetList(player);
  const index = where.cells.length - 1;
  const row = page.locator(`${where.list} .cell-button`).nth(index);
  await press(player, page, row);
  await nextFrames(page);
  where.select(cellOf(where.cells[index]));
  checkInView(await selectionView(page, where, index), where, index, when, false);
  if (screenshot) {
    await addScreenshot(player, `${when}, after a tap on the last row of the target list`, screenshot, false);
  }
  await press(player, page, row);
  where.select(null);
  return index + 1;
}

async function checkShortWindows(player, log) {
  const viewport = player.page.viewportSize();
  for (const size of SHORT_WINDOWS) {
    const when = `at ${size.width} × ${size.height} px`;
    await setViewports(player, size);
    assert.deepEqual(await stickyFaults(player.page), [], `${when}, the target card does not stay in view`);
    const rows = [];
    for (const page of pages(player)) {
      rows.push(await tapLastTargetRow(player, page, when, page === player.page ? `short_${size.width}x${size.height}` : null));
    }
    log.push(`  ${when}: the target card stays at the top during a page scroll. After a tap on the last row of the target list (row ${rows[0]} of ${rows[0]}), the selected cell is in the visible part of the card`);
  }
  await setViewports(player, viewport);
  await checkFairPlay(player, 'after the short windows');
}

async function checkTargetRing(player, log) {
  const { page, level } = player;
  const cell = View.coloredCells(level.target)[1];
  for (const shown of pages(player)) {
    await press(player, shown, shown.locator('#target-cells .cell-button').nth(1));
  }
  player.targetCell = { row: cell.row, col: cell.col };
  const ringed = await referenceImage(page, '#target-image', level.target, level.target, player.targetCell);
  const plain = await referenceImage(page, '#target-image', level.target, level.target, null);
  assert.equal(ringed.page, ringed.reference, 'a tap on a colored cell of the target puts a ring on its cell');
  assert.notEqual(ringed.reference, plain.reference);
  await checkFairPlay(player, 'with a ring on a cell of the target');
  log.push(`    a tap on "${View.cellText(cell)}" puts a ring on its cell in the target image`);
}

async function checkTyped(player, log) {
  const word = player.level.words[0];
  await typeWords(player, [word], ['nope', 'Up']);
  assert.equal(await player.page.textContent('#typed-note'), View.typedNote(['nope', 'Up']));
  await checkComposer(player, 'after typed words with 2 unknown words');
  player.composer = View.removeRun(player.composer);
  for (const page of pages(player)) {
    await press(player, page, page.locator('#remove-chip'));
  }
  await checkComposer(player, 'after Remove');
  log.push(`    typed words "${word} nope Up": only "${word}" adds a token, and the note says "${View.typedNote(['nope', 'Up'])}"`);
}

async function checkChipTools(player, log) {
  const [first, second] = player.level.words;
  await tapKeys(player, [first, first, second]);
  for (const [button, change] of [['#count-more', (state) => View.stepCount(state, 1)], ['#count-less', (state) => View.stepCount(state, -1)], ['#remove-chip', View.removeRun]]) {
    await press(player, player.page, player.page.locator(button));
    player.composer = change(player.composer);
    await checkComposer(player, `after a tap on ${button}`);
  }
  await press(player, player.page, player.page.locator('.chip').first());
  player.composer = { ...player.composer, selected: 0 };
  await player.page.fill('#count', '37');
  player.composer = View.setCount(player.composer, 37);
  await checkComposer(player, 'after a count of 37');
  assert.equal(await player.page.locator('#count-less').isDisabled(), false);
  await player.page.fill('#count', '1');
  player.composer = View.setCount(player.composer, 1);
  assert.equal(await player.page.locator('#count-less').isDisabled(), true, 'at 1 token, − is disabled');
  player.composer = View.removeRun(player.composer);
  await press(player, player.page, player.page.locator('#remove-chip'));
  await checkComposer(player, 'after Remove');
  log.push(`    chips: "${first} ×2" with + and − of the selected chip, Remove, a count of 37 typed in the field, and − disabled at 1`);
}

async function checkNotes(player, log) {
  const word = player.level.words[0];
  assert.equal(await player.page.textContent('#edit-notes'), 'Edit key notes');
  await press(player, player.page, player.page.locator('#edit-notes'));
  assert.equal(await player.page.textContent('#edit-notes'), 'Done');
  await player.page.fill(`.note-key[data-word="${word}"] input`, 'abcdef');
  assert.equal(await player.page.inputValue(`.note-key[data-word="${word}"] input`), 'abcd', 'a note has 4 characters at most');
  await press(player, player.page, player.page.locator('#edit-notes'));
  assert.equal(await player.page.textContent('#edit-notes'), 'Edit key notes');
  player.notes[word] = 'abcd';
  assert.equal(await player.page.textContent(`.key[data-word="${word}"]`), `${word}abcd`);
  await checkFairPlay(player, 'with a note on a key');
  log.push(`    notes: "abcdef" typed on the key ${word} gives the note "abcd", and the key shows it`);
}

async function checkRandomTeleport(player, log) {
  await useTokens(player, 1);
  const name = player.level.colors[0];
  const tokens = Array.from({ length: RANDOM_TELEPORTS }, () => [wordOf(player.level).teleport_random, name]).flat();
  await compose(player, tokens, 'a trial with the random teleport');
  const first = await sendTrial(player, `harder trial ${player.trials.length + 1} with the random teleport`);
  const second = await sendTrial(player, `harder trial ${player.trials.length + 1} with the same tokens`);
  assert.notDeepEqual(first.image, second.image, 'the random teleport goes to other cells in 2 trials with the same tokens');
  log.push(`    2 trials with ${RANDOM_TELEPORTS} random teleports each give 2 images, each the image of Node with the generator of the page`);
}

async function checkEdgeMove(player, label, log) {
  const { level } = player;
  const plan = edgeMovePlan(level);
  const start = `row ${level.cursor[0] + 1} · col ${level.cursor[1] + 1}`;
  await useTokens(player, 1);
  await compose(player, [...Array(plan.count).fill(plan.up), plan.color], `${label}, a trial with a move up from the top row`);
  const trial = await sendTrial(player, `${label} trial ${player.trials.length + 1}, with a move up from the top row`);
  const cells = changedCells(level.start, trial.image).map(View.cellText);
  assert.deepEqual(cells, [View.cellText(plan.cell)], `${label}: after ${plan.count} × up from ${start}, the color ${plan.color} is not on ${plan.place}`);
  log.push(`    trial ${player.trials.length}: ${plan.count} × "${plan.up}" (up) from the start cell ${start}, thus the last one is a move up from the top row. Then the color "${plan.color}". The trial image has only one changed cell: ${cells.join(', ')}, ${plan.place}`);
}

async function playLevel(player, mode, seed, log) {
  await chooseLevel(player, mode, seed);
  const label = `${mode}/${seed}`;
  await checkComposer(player, `${label} at the start`);
  await checkFairPlay(player, `${label} at the start`);
  const plan = planOf(player.level);
  await sendTrial(player, `${label} trial 1, no token`, { twice: player.touch });
  assert.deepEqual(player.trials[0].image, player.level.start, 'an empty trial gives the start image');
  await compose(player, plan.tokens.slice(0, plan.split), `${label} trial 2`);
  await sendTrial(player, `${label} trial 2`);
  await checkSelectedCell(player, log);
  if (mode === 'easy') {
    await (player.touch ? checkNotes(player, log) : checkTyped(player, log));
  }
  if (mode === 'medium' && player.touch) {
    await checkChipTools(player, log);
  }
  if (mode === 'harder') {
    await checkTargetRing(player, log);
    await checkRandomTeleport(player, log);
    await (player.touch ? checkLastRows(player, log) : checkManyCells(player, log));
  }
  await checkEdgeMove(player, label, log);
  await useTokens(player, 2);
  await compose(player, plan.tokens.slice(plan.split), `${label} last trial`);
  const last = await sendTrial(player, `${label} trial ${player.trials.length + 1}`);
  assert.equal(last.distance, 0);
  const end = await player.page.textContent('#end-text');
  assert.equal(end, View.endText(player.level.maxTrials, player.trials.map((trial) => trial.distance)));
  log.push(`  ${label}: success at trial ${player.trials.length} of ${player.level.maxTrials}, distances ${player.trials.map((trial) => trial.distance).join(', ')}, ${plan.tokens.length} tokens in the last trial. End panel: "${end}"`);
}

async function nextLevel(player, log) {
  const seed = View.nextSeed(player.level.seed);
  for (const page of pages(player)) {
    assert.equal(await page.textContent('#next-level'), View.nextText(seed));
    await page.waitForTimeout(DOUBLE_TAP_MILLISECONDS + 100);
    await pressTwice(player, page, page.locator('#next-level'));
    await page.waitForTimeout(DOUBLE_TAP_MILLISECONDS + 100);
  }
  startExpectedLevel(player, player.level.mode, seed);
  await checkComposer(player, 'after a double tap on Next level');
  await checkFairPlay(player, `${player.level.mode}/${seed} after Next level`);
  log.push(`  a double tap on "${View.nextText(seed)}" starts ${player.level.mode}/${seed} and adds no token`);
}

function layoutFaultsInPage({ smallestTarget, smallestFont, textSpace, desktopFrom, leftColumn, columnGap, oneLine, listFloor }) {
  const width = window.innerWidth;
  const shown = (node) => node.checkVisibility() && node.getClientRects().length > 0;
  const name = (node) => `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}.${node.className} "${(node.textContent || '').trim().slice(0, 40)}"`;
  const textRects = (node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((rect) => rect.width > 0);
  };
  const visible = [...document.querySelectorAll('header *, main *')].filter(shown);
  const screenFaults = () => [
    ...(document.documentElement.scrollWidth > width ? [`side scroll: ${document.documentElement.scrollWidth} px`] : []),
    ...visible.flatMap((node) => {
      const box = node.getBoundingClientRect();
      const out = box.width > 0 && (box.left < -0.5 || box.right > width + 0.5) ? [`${name(node)} is out of the screen: ${box.left.toFixed(1)} to ${box.right.toFixed(1)}`] : [];
      return getComputedStyle(node).position === 'sticky' && width < desktopFrom ? [...out, `${name(node)} is sticky below ${desktopFrom} px`] : out;
    }),
  ];
  const controlFaults = () => visible.filter((node) => node.matches('button, select, input, summary')).flatMap((node) => {
    const box = node.getBoundingClientRect();
    return box.height < smallestTarget - 0.5 || box.width < smallestTarget - 0.5 ? [`${name(node)} is ${box.width.toFixed(1)} x ${box.height.toFixed(1)} px`] : [];
  });
  const spaceFaults = () => visible.filter((node) => node.matches('button')).flatMap((node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const inner = { left: box.left + parseFloat(style.borderLeftWidth), right: box.right - parseFloat(style.borderRightWidth), top: box.top + parseFloat(style.borderTopWidth), bottom: box.bottom - parseFloat(style.borderBottomWidth) };
    const spaces = textRects(node).map((rect) => Math.min(rect.left - inner.left, inner.right - rect.right, rect.top - inner.top, inner.bottom - rect.bottom));
    return spaces.filter((space) => space < textSpace - 0.5).map((space) => `${name(node)} has ${space.toFixed(1)} px of space to its border`);
  });
  const fontFaults = () => {
    const faults = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (walker.currentNode.data.trim() !== '' && parent.closest('script, style') === null && shown(parent) && parseFloat(getComputedStyle(parent).fontSize) < smallestFont) {
        faults.push(`${name(parent)} has a font of ${getComputedStyle(parent).fontSize}`);
      }
    }
    return faults;
  };
  const lineFaults = () => visible.filter((node) => node.matches(oneLine)).flatMap((node) => {
    const lines = new Set(textRects(node).map((rect) => Math.round(rect.top))).size;
    return lines > 1 ? [`${name(node)} is on ${lines} lines`] : [];
  });
  const selectFaults = () => {
    const select = document.getElementById('mode');
    const style = getComputedStyle(select);
    const context = document.createElement('canvas').getContext('2d');
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const arrow = style.appearance === 'none' ? [] : [`the select has the appearance ${style.appearance}, thus an arrow of the browser in its text room`];
    const long = [...select.options].map((option) => [option.textContent, context.measureText(option.textContent).width]).filter(([, textWidth]) => textWidth > room);
    return [...arrow, ...long.map(([text, textWidth]) => `the mode "${text}" does not fit its select: ${textWidth.toFixed(1)} > ${room.toFixed(1)} px`)];
  };
  const imageFaults = () => visible.filter((node) => node.matches('canvas')).flatMap((canvas) => {
    const box = canvas.getBoundingClientRect();
    const holder = canvas.closest('.card, .trial').getBoundingClientRect();
    const fits = Math.abs(box.width - box.height) <= 0.5 && box.left >= holder.left && box.right <= holder.right;
    return fits ? [] : [`${name(canvas)} is ${box.width} x ${box.height} px, from ${box.left} to ${box.right} in ${holder.left} to ${holder.right}`];
  });
  const columnFaults = () => {
    const card = document.getElementById('target-card');
    const target = card.getBoundingClientRect();
    const play = document.querySelector('.play').getBoundingClientRect();
    const inColumn = Math.abs(target.width - leftColumn) <= 0.5 && getComputedStyle(card).position === 'sticky' && play.left >= target.right + columnGap - 0.5;
    return width < desktopFrom || inColumn ? [] : [`the target card is ${target.width} px wide at ${target.left}, and the right column starts at ${play.left}`];
  };
  const listFaults = () => [...document.querySelectorAll('.trial-body')].filter((body) => shown(body) && body.querySelector('canvas') !== null).flatMap((body) => {
    const list = body.querySelector('.cell-list');
    const image = body.querySelector('canvas').getBoundingClientRect();
    const height = list.getBoundingClientRect().bottom - image.top;
    const tokens = body.querySelector('.trial-tokens').getBoundingClientRect().top - image.bottom;
    const floor = Math.min(listFloor, list.scrollHeight);
    const trial = body.closest('details').dataset.trial;
    return [
      ...(list.clientHeight < floor - 0.5 ? [`the list of trial ${trial} is ${list.clientHeight} px high, less than ${floor} px`] : []),
      ...(height > window.innerHeight + 0.5 && list.clientHeight > listFloor + 1.5 ? [`the image and the list of trial ${trial} are ${height} px high, and the list is ${list.clientHeight} px high`] : []),
      ...(tokens > window.innerHeight ? [`the tokens of trial ${trial} are ${tokens} px below its image`] : []),
    ];
  });
  const cardFaults = () => {
    const card = document.getElementById('target-card').getBoundingClientRect();
    return card.height > window.innerHeight + 0.5 ? [`the target card is ${card.height} px high on a screen of ${window.innerHeight} px`] : [];
  };
  return [...screenFaults(), ...controlFaults(), ...spaceFaults(), ...fontFaults(), ...lineFaults(), ...selectFaults(), ...imageFaults(), ...columnFaults(), ...listFaults(), ...cardFaults()];
}

async function stickyFaults(page) {
  return page.evaluate(({ desktopFrom, stickyTop }) => {
    if (window.innerWidth < desktopFrom) {
      return [];
    }
    const faults = [];
    const card = document.getElementById('target-card');
    window.scrollTo(0, 0);
    const stuckFrom = card.getBoundingClientRect().top - stickyTop;
    const end = document.documentElement.scrollHeight - window.innerHeight;
    for (let scroll = Math.ceil(stuckFrom); scroll <= end; scroll += Math.max(50, Math.floor(end / 40))) {
      window.scrollTo(0, scroll);
      const box = card.getBoundingClientRect();
      if (box.top < -0.5 || box.top > stickyTop + 0.5 || box.bottom > window.innerHeight + 0.5) {
        faults.push(`at a scroll of ${scroll} px, the target card is from ${box.top} to ${box.bottom} px`);
      }
    }
    window.scrollTo(0, 0);
    return faults;
  }, { desktopFrom: DESKTOP_FROM, stickyTop: STICKY_TOP });
}

function isComputer({ width, height }) {
  return width >= COMPUTER_FROM.width && height >= COMPUTER_FROM.height;
}

function notepadFaultsInPage(lines) {
  const notepad = document.getElementById('notepad');
  const style = getComputedStyle(notepad);
  const shownLines = (notepad.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / parseFloat(style.lineHeight);
  const above = document.getElementById(document.getElementById('compose').hidden ? 'end-panel' : 'send');
  const [box, card] = [notepad.getBoundingClientRect(), notepad.closest('.card').getBoundingClientRect()];
  return [
    ...(Math.abs(shownLines - lines) > 0.05 ? [`the notepad is ${shownLines.toFixed(2)} lines high, not ${lines}`] : []),
    ...(box.top < above.getBoundingClientRect().bottom ? [`the notepad is not below #${above.id}`] : []),
    ...(box.left < card.left || box.right > card.right ? ['the notepad is not in its card'] : []),
  ];
}

function computerFaultsInPage(rules) {
  const { size, scrollBar, oneLine, smallestFont, textSpace, header, gap, padding, bottomPadding, widest, side, pageFloor, imageInset, imageRoom, columnRoom, cellColumn, listGap, selectSlack } = rules;
  const { chipsFloor, notepadFloor, keySide, chipSide, key, control, send, row } = rules;
  const [width, height] = [document.documentElement.clientWidth, window.innerHeight];
  const pageHeight = Math.max(height, pageFloor);
  const column = Math.min(Math.min(width, widest) / 2 - side.less, side.most);
  const imageSide = GridView.imageGeometry(size, Math.min(column - imageInset - scrollBar, pageHeight / 2 - imageRoom)).canvas;
  const byId = (id) => document.getElementById(id);
  const rect = (node) => node.getBoundingClientRect();
  const off = (value, wanted) => Math.abs(value - wanted) > 0.5;
  const shown = (node) => node.checkVisibility() && node.getClientRects().length > 0;
  const name = (node) => `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}.${node.className} "${(node.textContent || '').trim().slice(0, 40)}"`;
  const textRects = (node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()].filter((part) => part.width > 0);
  };
  const lines = (node) => new Set(textRects(node).map((part) => Math.round(part.top))).size;
  const composing = !byId('compose').hidden;
  const newest = document.querySelector('details.trial');
  const newestImage = newest && newest.open ? newest.querySelector('canvas') : null;
  window.scrollTo(0, 0);
  byId('trials-box').scrollTop = 0;
  const visible = [...document.querySelectorAll('header *, main *')].filter(shown);
  const screenFaults = () => [
    ...(document.documentElement.scrollWidth > width ? [`side scroll: ${document.documentElement.scrollWidth} px`] : []),
    ...(document.documentElement.scrollHeight > pageHeight + 0.5 ? [`the page is ${document.documentElement.scrollHeight} px high, more than ${pageHeight} px`] : []),
    ...visible.filter((node) => rect(node).width > 0 && (rect(node).left < -0.5 || rect(node).right > width + 0.5)).map((node) => `${name(node)} is out of the screen`),
  ];
  const textFaults = () => {
    const faults = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (walker.currentNode.data.trim() !== '' && parent.closest('script, style') === null && shown(parent) && parseFloat(getComputedStyle(parent).fontSize) < smallestFont) {
        faults.push(`${name(parent)} has a font of ${getComputedStyle(parent).fontSize}`);
      }
    }
    return [...faults, ...visible.filter((node) => node.matches(oneLine) && !node.matches('.note-key') && lines(node) > 1).map((node) => `${name(node)} is on ${lines(node)} lines`)];
  };
  const least = (node) => {
    if (node.matches('.cell-button, .note-input')) {
      return [row, row];
    }
    if (node.matches('.key')) {
      return [key.width, key.height];
    }
    return [row, node.matches('#send') ? send : node.matches('textarea') ? notepadFloor : control];
  };
  const controlFaults = () => visible.filter((node) => node.matches('button, select, input, summary, textarea, .key')).flatMap((node) => {
    const [wide, high] = least(node);
    return rect(node).width < wide - 0.5 || rect(node).height < high - 0.5 ? [`${name(node)} is ${rect(node).width.toFixed(1)} x ${rect(node).height.toFixed(1)} px, less than ${wide} x ${high} px`] : [];
  });
  const keyFaults = () => visible.filter((node) => node.matches('button.key') && off(rect(node).height, key.height)).map((node) => `${name(node)} is ${rect(node).height.toFixed(1)} px high, not ${key.height} px`);
  const spaceFaults = () => visible.filter((node) => node.matches('button')).flatMap((node) => {
    const [box, style] = [rect(node), getComputedStyle(node)];
    const inner = { left: box.left + parseFloat(style.borderLeftWidth), right: box.right - parseFloat(style.borderRightWidth), top: box.top + parseFloat(style.borderTopWidth), bottom: box.bottom - parseFloat(style.borderBottomWidth) };
    const spaces = textRects(node).map((part) => Math.min(part.left - inner.left, inner.right - part.right, part.top - inner.top, inner.bottom - part.bottom));
    return spaces.filter((space) => space < textSpace - 0.5).map((space) => `${name(node)} has ${space.toFixed(1)} px of space to its border`);
  });
  const selectFaults = () => {
    const select = byId('mode');
    const style = getComputedStyle(select);
    const context = document.createElement('canvas').getContext('2d');
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return [...select.options].filter((option) => context.measureText(option.textContent).width > room - selectSlack).map((option) => `the mode "${option.textContent}" does not fit its select with ${selectSlack} px to spare`);
  };
  const headerFaults = () => {
    const top = document.querySelector('.top');
    const [title, goal, hint] = [top.querySelector('h1'), top.querySelector('.goal'), byId('seed-hint')];
    const bar = [...top.querySelector('.level-bar').children].filter(shown);
    const centers = bar.map((node) => rect(node).top + rect(node).height / 2);
    const texts = [title, goal, byId('start-level'), ...top.querySelectorAll('.field label')];
    return [
      ...(off(rect(top).height, header) ? [`the header is ${rect(top).height} px high, not ${header} px`] : []),
      ...texts.filter((node) => lines(node) > 1).map((node) => `${name(node)} is on ${lines(node)} lines in the header`),
      ...(rect(hint).height > control + 0.5 ? [`the hint is ${rect(hint).height.toFixed(1)} px high, more than the ${control} px of the controls of line 2`] : []),
      ...(rect(goal).top >= rect(title).bottom || rect(goal).bottom <= rect(title).top ? ['the goal is not on the line of the title'] : []),
      ...(Math.max(...centers) - Math.min(...centers) > 1 ? ['the mode, the seed, the Start button and the hint are not on one line'] : []),
      ...(Math.min(...bar.map((node) => rect(node).top)) < rect(title).bottom - 0.5 ? ['line 2 of the header is not below line 1'] : []),
      ...[...top.querySelectorAll('.field label')].filter((label) => rect(label).right > rect(label.nextElementSibling).left + 0.5).map((label) => `the label "${label.textContent}" is not at the left of its field`),
    ];
  };
  const columnFaults = () => {
    const start = Math.max(0, (width - widest) / 2);
    const [target, composer, trials] = [byId('target-card'), document.querySelector('.composer'), byId('trials-box')].map(rect);
    const edges = [
      ['the left side of column 1', target.left, start + padding], ['the width of column 1', target.width, column], ['the left side of column 2', composer.left, target.right + gap],
      ['the left side of column 3', trials.left, composer.right + gap], ['the width of column 3', trials.width, column], ['the right side of column 3', trials.right, start + Math.min(width, widest) - padding],
      ...[target, composer, trials].flatMap((box, index) => [[`the top of column ${index + 1}`, box.top, header], [`the bottom of column ${index + 1}`, box.bottom, pageHeight - bottomPadding]]),
    ];
    return edges.filter(([, value, wanted]) => off(value, wanted)).map(([edge, value, wanted]) => `${edge} is at ${value.toFixed(1)} px, not at ${wanted.toFixed(1)} px`);
  };
  const imageFaults = () => [byId('target-image'), ...document.querySelectorAll('details.trial[open] canvas')].flatMap((canvas) => {
    const [box, holder] = [rect(canvas), rect(canvas.closest('.card, .trial'))];
    const faults = off(box.width, imageSide) || off(box.height, imageSide) ? [`${name(canvas)} is ${box.width} x ${box.height} px, not ${imageSide} px`] : [];
    return box.left < holder.left || box.right > holder.right ? [...faults, `${name(canvas)} is not in its card`] : faults;
  });
  const gutterFaults = () => [byId('target-card'), byId('trials-box')].flatMap((node) => {
    const style = getComputedStyle(node);
    const gutter = rect(node).width - node.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    return Math.abs(gutter - scrollBar) > 1 ? [`${name(node)} keeps ${gutter.toFixed(1)} px for a scroll bar, not ${scrollBar} px`] : [];
  });
  const roomFaults = () => [...document.querySelectorAll('details.trial[open] .image-column')].filter((node) => rect(node).height > pageHeight - columnRoom + 0.5)
    .map((node) => `the image and the list of trial ${node.closest('details').dataset.trial} are ${rect(node).height.toFixed(1)} px high, more than ${pageHeight - columnRoom} px`);
  const listFaults = () => {
    const list = byId('target-cells');
    const rows = shown(list) ? [...list.querySelectorAll('.cell-button')] : [];
    const columns = Math.min(rows.length, Math.max(1, Math.floor((list.clientWidth + listGap) / (cellColumn + listGap))));
    const lefts = new Set(rows.map((node) => Math.round(rect(node).left))).size;
    return [
      ...rows.filter((node) => rect(node).width < cellColumn - 0.5).map((node) => `${name(node)} is ${rect(node).width.toFixed(1)} px wide`),
      ...(lefts !== columns ? [`the target list has ${lefts} columns, not ${columns}`] : []),
    ];
  };
  const composerFaults = () => {
    const [card, notepad] = [document.querySelector('.composer'), byId('notepad')];
    const style = getComputedStyle(card);
    const bottom = rect(card).bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
    const faults = card.scrollHeight <= card.clientHeight && off(rect(notepad).bottom, bottom) ? [`the notepad ends at ${rect(notepad).bottom.toFixed(1)} px, not at the bottom of its card (${bottom.toFixed(1)} px)`] : [];
    if (!composing) {
      return faults;
    }
    const [keys, chips, chipsBox] = ['.key-side', '.chip-side', '.chips-box'].map((selector) => document.querySelector(selector));
    const keyBoxes = [...document.querySelectorAll('.key')].map(rect);
    const pair = keyBoxes.findIndex((box, index) => index > 0 && Math.abs(box.top - keyBoxes[index - 1].top) <= 0.5);
    const tools = [...byId('chip-tools').children].filter(shown);
    return [
      ...faults,
      ...(new Set(tools.map((node) => Math.round(rect(node).top))).size > 1 ? ['the chip tools are not on one line'] : []),
      ...(rect(keys).width < keySide - 0.5 || rect(chips).width < chipSide - 0.5 ? [`the keys are ${rect(keys).width} px wide and the tokens ${rect(chips).width} px`] : []),
      ...(rect(keys).right > rect(chips).left + 0.5 || off(rect(keys).top, rect(chips).top) ? ['the keys are not at the left of the tokens'] : []),
      ...(chipsBox.clientHeight < chipsFloor - 0.5 ? [`the chips box is ${chipsBox.clientHeight} px high`] : []),
      ...(pair > 0 && off(keyBoxes[pair].left - keyBoxes[pair - 1].right, key.gap) ? [`the gap between 2 keys is ${(keyBoxes[pair].left - keyBoxes[pair - 1].right).toFixed(1)} px`] : []),
      ...(rect(notepad).top < rect(byId('compose')).bottom ? ['the notepad is not below the keys and the tokens'] : []),
    ];
  };
  const outside = (node) => {
    const box = rect(node);
    const views = [{ name: 'the screen', left: 0, top: 0, right: width, bottom: height }];
    for (let parent = node.parentElement; parent !== document.documentElement; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY !== 'visible') {
        const [left, top] = [rect(parent).left + parent.clientLeft, rect(parent).top + parent.clientTop];
        views.push({ name: `the scroll box ${name(parent)}`, left, top, right: left + parent.clientWidth, bottom: top + parent.clientHeight });
      }
    }
    return views.filter((view) => box.left < view.left - 1 || box.top < view.top - 1 || box.right > view.right + 1 || box.bottom > view.bottom + 1).map((view) => view.name);
  };
  const inScreenFaults = () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const parts = [
      ['the target image', byId('target-image')],
      ...(composing ? [...[...document.querySelectorAll('.key')].map((node) => [`the key ${node.dataset.word}`, node]), ['Send', byId('send')]] : [['the end panel', byId('end-panel')]]),
      ['the notepad', byId('notepad')],
      ...(newest === null ? [] : [[`the newest trial`, newestImage || newest.querySelector('summary')]]),
    ];
    const faults = parts.flatMap(([part, node]) => outside(node).map((view) => `at the end of the scroll, ${part} is not in ${view}`));
    window.scrollTo(0, 0);
    return faults;
  };
  const measures = {
    column: rect(byId('target-card')).width, image: rect(byId('target-image')).width, trial: newestImage === null ? null : rect(newestImage).width, trialNumber: newest === null ? null : Number(newest.dataset.trial),
    room: newestImage === null ? null : rect(newestImage.closest('.image-column')).height, roomMost: pageHeight - columnRoom, chips: composing ? document.querySelector('.chips-box').clientHeight : null,
    notepad: rect(byId('notepad')).height, scroll: document.documentElement.scrollHeight - height,
  };
  const faults = [
    ...screenFaults(), ...textFaults(), ...controlFaults(), ...keyFaults(), ...spaceFaults(), ...selectFaults(), ...headerFaults(), ...columnFaults(), ...imageFaults(), ...gutterFaults(), ...roomFaults(), ...listFaults(), ...composerFaults(), ...inScreenFaults(),
  ];
  return { faults, measures };
}

function computerRules(player) {
  return { ...COMPUTER_RULES, size: player.level.size, scrollBar: player.scrollBar };
}

async function layoutFaults(player) {
  const { page } = player;
  if (isComputer(page.viewportSize())) {
    return (await page.evaluate(computerFaultsInPage, computerRules(player))).faults;
  }
  return [...await page.evaluate(layoutFaultsInPage, LAYOUT_RULES), ...await stickyFaults(page), ...await page.evaluate(notepadFaultsInPage, NOTEPAD.lines)];
}

function computerImageSide({ width, height }, gridSize, scrollBar) {
  const { side, widest, pageFloor, imageInset, imageRoom } = COMPUTER_RULES;
  const layoutWidth = height < pageFloor ? width - scrollBar : width;
  const column = Math.min(Math.min(layoutWidth, widest) / 2 - side.less, side.most);
  return View.imageGeometry(gridSize, Math.min(column - imageInset - scrollBar, Math.max(height, pageFloor) / 2 - imageRoom)).canvas;
}

function computerText({ column, image, trial, trialNumber, room, roomMost, chips, notepad, scroll }) {
  const images = trial === null ? `the target image is ${image} px` : `the target image and the image of trial ${trialNumber} are ${image} and ${trial} px`;
  const column3 = room === null ? '' : `, the image and the list of trial ${trialNumber} are ${room.toFixed(0)} px high (${roomMost} px at most)`;
  const chipsText = chips === null ? '' : `, the chips box is ${chips} px high`;
  return `the side columns are ${column} px wide, ${images}${column3}${chipsText}, the notepad is ${notepad.toFixed(0)} px high, and the page scrolls ${scroll} px`;
}

async function checkComputerLayout(player, when, log, screenshots) {
  const { page } = player;
  const viewport = page.viewportSize();
  log.push(`  ${when}, in the computer layout:`);
  for (const size of COMPUTER_SIZES) {
    await page.setViewportSize(size);
    await nextFrames(page);
    const { faults, measures } = await page.evaluate(computerFaultsInPage, computerRules(player));
    assert.deepEqual(faults, [], `${when}, at ${size.width} × ${size.height} px`);
    assert.equal(measures.image, computerImageSide(size, player.level.size, player.scrollBar), `${when}, at ${size.width} × ${size.height} px, the side of the target image`);
    assert.ok(measures.trial === null || measures.trial === measures.image, `${when}, at ${size.width} × ${size.height} px, the newest trial image is ${measures.trial} px, and the target image ${measures.image} px`);
    if (screenshots) {
      await addScreenshot(player, `${when} at ${size.width} × ${size.height} px`, `${screenshots}_${size.width}x${size.height}`, player.scrollBar === 0);
    }
    log.push(`    at ${size.width} × ${size.height} px: ${computerText(measures)}`);
  }
  await page.setViewportSize(viewport);
  await nextFrames(page);
}

async function checkComputerSweep(player, when, log) {
  const { page } = player;
  const viewport = page.viewportSize();
  const counts = { computer: 0, other: 0 };
  for (const height of COMPUTER_SWEEP.heights) {
    for (const width of COMPUTER_SWEEP.widths) {
      await page.setViewportSize({ width, height });
      await nextFrames(page);
      assert.deepEqual(await layoutFaults(player), [], `${when}, at ${width} × ${height} px`);
      counts[isComputer({ width, height }) ? 'computer' : 'other'] += 1;
    }
  }
  await page.setViewportSize(viewport);
  await nextFrames(page);
  log.push(`  ${when}: no layout fault at ${counts.computer} sizes of the computer layout from 1240 × 600 to 1920 × 1080 px, and at ${counts.other} sizes 1239 px wide or 599 px high with the rules of the other layouts`);
}

function chipsInPage() {
  const box = document.querySelector('.chips-box');
  const shown = (id) => {
    const node = document.getElementById(id);
    const place = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(place.left + place.width / 2, place.top + place.height / 2));
  };
  return { chips: box.querySelectorAll('.chip').length, height: box.clientHeight, scrolls: box.scrollHeight > box.clientHeight, send: shown('send'), notepad: shown('notepad') };
}

async function addLongChips(player) {
  const { runs } = player.composer;
  for (const page of pages(player)) {
    await press(player, page, page.locator('.chip').last());
  }
  player.composer = { runs, selected: runs.length - 1 };
  const tokens = Array.from({ length: LONG_CHIPS.count }, (_, index) => player.level.words[index % 2]);
  await compose(player, tokens, `${LONG_CHIPS.count} chips of words 1 and 2 after the last chip`);
}

async function removeLongChips(player) {
  for (const page of pages(player)) {
    await page.focus('#remove-chip');
    for (let count = 0; count < LONG_CHIPS.count; count += 1) {
      await page.keyboard.press('Enter');
    }
    await press(player, page, page.locator('.chip').first());
  }
  for (let count = 0; count < LONG_CHIPS.count; count += 1) {
    player.composer = View.removeRun(player.composer);
  }
  player.composer = { ...player.composer, selected: 0 };
  await checkComposer(player, `after the removal of the ${LONG_CHIPS.count} chips`);
}

async function checkLongChips(player, log) {
  const viewport = player.page.viewportSize();
  const { width, height } = LONG_CHIPS.size;
  await setViewports(player, LONG_CHIPS.size);
  const before = await player.page.evaluate(chipsInPage);
  await addLongChips(player);
  const after = await player.page.evaluate(chipsInPage);
  const wanted = { ...before, chips: before.chips + LONG_CHIPS.count, scrolls: true, send: true, notepad: true };
  assert.deepEqual(after, wanted, `at ${width} × ${height} px, with ${LONG_CHIPS.count} more chips, the chips box keeps its height and scrolls, and Send and the notepad are in view`);
  assert.deepEqual(await layoutFaults(player), [], `at ${width} × ${height} px, with ${after.chips} chips`);
  await addScreenshot(player, `${after.chips} chips at ${width} × ${height} px`, `long_chips_${width}x${height}`, false);
  await removeLongChips(player);
  await setViewports(player, viewport);
  log.push(`  at ${width} × ${height} px, ${LONG_CHIPS.count} more chips, words 1 and 2 of the level ${LONG_CHIPS.count / 2} times (${after.chips} chips): the chips box stays ${after.height} px high and scrolls, Send and the notepad are in view, and the layout has no fault`);
}

async function checkKeyNotesInEdit(player, log) {
  const { page } = player;
  await press(player, page, page.locator('#edit-notes'));
  await checkComputerLayout(player, 'harder, the key notes in edit', log, null);
  await press(player, page, page.locator('#edit-notes'));
}

function imageSidesInPage() {
  const trial = document.querySelector('details.trial[open] canvas');
  return { target: parseFloat(document.getElementById('target-image').style.width), trial: parseFloat(trial.style.width), trialId: trial.id };
}

async function checkRedrawOnHeight(player, log) {
  const { page, level } = player;
  const viewport = page.viewportSize();
  const sides = [];
  for (const size of HEIGHT_CHANGE) {
    await page.setViewportSize(size);
    await nextFrames(page);
    const wanted = computerImageSide(size, level.size, player.scrollBar);
    const drawn = await page.evaluate(imageSidesInPage);
    assert.deepEqual([drawn.target, drawn.trial], [wanted, wanted], `at ${size.width} × ${size.height} px, the target image and ${drawn.trialId} are drawn for another size`);
    const index = Number(drawn.trialId.replace('trial-image-', ''));
    for (const [selector, image, cell] of [['#target-image', level.target, player.targetCell], [`#${drawn.trialId}`, player.trials[index].image, player.trialCells[index] || null]]) {
      const pixels = await referenceImage(page, selector, image, level.target, cell);
      assert.equal(pixels.page, pixels.reference, `at ${size.width} × ${size.height} px, ${selector} does not have the pixels of its image`);
    }
    sides.push(`${wanted} px at ${size.width} × ${size.height} px`);
  }
  await page.setViewportSize(viewport);
  await nextFrames(page);
  log.push(`  only the height of the window changes: the target image and the newest trial image draw again, ${sides.join(', then ')}`);
}

async function checkWidths(player, when, log, screenshots) {
  const { page } = player;
  const viewport = page.viewportSize();
  let checked = 0;
  for (const width of SWEEP_WIDTHS) {
    await page.setViewportSize({ width, height: viewport.height });
    await nextFrames(page);
    assert.deepEqual(await layoutFaults(player), [], `${when}, at ${width} px`);
    if (screenshots && SCREENSHOT_WIDTHS.includes(width)) {
      await page.evaluate(() => {
        document.activeElement.blur();
        window.scrollTo(0, 0);
      });
      await addScreenshot(player, `${when} at ${width} px`, `${screenshots}_${width}`, false);
      await addScreenshot(player, `${when} at ${width} px, the composer card`, `${screenshots}_${width}_composer`, false, page.locator('.composer'));
      await addScreenshot(player, `${when} at ${width} px, the newest trial row`, `${screenshots}_${width}_trial`, false, page.locator('details.trial').first());
    }
    checked += 1;
  }
  await page.setViewportSize(viewport);
  log.push(`  ${when}: no layout fault at ${checked} widths from 320 to 1280 px (each 10 px, and 375, 899, 1119 and 1239 px), with the rules of the computer layout from 1240 px`);
}

function tabStopInPage() {
  const node = document.activeElement;
  if (node === document.body || node === null) {
    return null;
  }
  const card = node.closest('.top, .target-card, .composer, .trials-box');
  const box = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  const textArea = node.matches('textarea') ? {
    top: box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop), bottom: box.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom), line: parseFloat(style.lineHeight),
  } : null;
  const inHeight = (view) => (textArea ? Math.min(textArea.bottom, view.bottom) - Math.max(textArea.top, view.top) >= textArea.line - 1 : box.top >= view.top - 1 && box.bottom <= view.bottom + 1);
  const views = [{ top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth }];
  for (let parent = node.parentElement; parent !== document.documentElement; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY !== 'visible') {
      const area = parent.getBoundingClientRect();
      views.push({ top: area.top + parent.clientTop, bottom: area.top + parent.clientTop + parent.clientHeight, left: area.left, right: area.right });
    }
  }
  return {
    index: [...document.querySelectorAll('button, select, input, summary, textarea')].indexOf(node),
    name: `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''} "${(node.textContent || node.value || '').trim().slice(0, 30)}"`,
    card: card ? card.className : 'none',
    inView: views.every((view) => inHeight(view) && box.left >= view.left - 1 && box.right <= view.right + 1),
  };
}

function flowPlacesInPage() {
  window.scrollTo(0, 0);
  document.querySelectorAll('#target-card, .cell-list').forEach((node) => {
    node.scrollTop = 0;
  });
  const shownTop = (node) => {
    let top = node.getBoundingClientRect().top;
    for (let parent = node.parentElement; parent !== document.documentElement; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY !== 'visible') {
        const area = parent.getBoundingClientRect();
        top = Math.min(Math.max(top, area.top), area.bottom);
      }
    }
    return top;
  };
  const controls = [...document.querySelectorAll('button, select, input, summary, textarea')];
  const places = controls.filter((node) => node.checkVisibility() && !node.disabled).map((node) => {
    const box = node.getBoundingClientRect();
    const holder = node.closest('.top, .target-card, .composer, .trials-box');
    const holderBox = holder.getBoundingClientRect();
    return {
      index: controls.indexOf(node), name: `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''} "${(node.textContent || node.value || '').trim().slice(0, 30)}"`,
      top: shownTop(node) + window.scrollY, left: box.left, card: holder.className, cardTop: holderBox.top + window.scrollY, cardLeft: holderBox.left,
    };
  });
  return places;
}

function orderFaults(places, stops, width) {
  return places.slice(1).flatMap((place, index) => {
    const before = places[index];
    const cardsInOrder = place.cardTop > before.cardTop + 0.5 || (Math.abs(place.cardTop - before.cardTop) <= 0.5 && place.cardLeft > before.cardLeft);
    const inCardOrder = place.top > before.top + 0.5 || (Math.abs(place.top - before.top) <= 0.5 && place.left >= before.left);
    const inOrder = place.card === before.card ? inCardOrder : cardsInOrder;
    return inOrder ? [] : [`at ${width} px, control ${index + 2} of the DOM (${stops[index + 1].name}) is before control ${index + 1} on the screen`];
  });
}

async function tabStops(page, width) {
  const stops = [];
  for (let count = 0; count < MOST_TAB_STOPS; count += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(tabStopInPage);
    if (stop === null) {
      break;
    }
    assert.ok(stop.inView, `at ${width} px, ${stop.name} has the focus but is out of view`);
    stops.push(stop);
  }
  return stops;
}

function computerPlacesInPage(regions) {
  window.scrollTo(0, 0);
  const boxes = [...document.querySelectorAll('body *')].filter((node) => getComputedStyle(node).overflowY !== 'visible');
  boxes.forEach((box) => {
    box.scrollTop = 0;
  });
  const controls = [...document.querySelectorAll('button, select, input, summary, textarea')];
  return controls.filter((node) => node.checkVisibility() && !node.disabled).map((node) => ({
    index: controls.indexOf(node), name: `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''} "${(node.textContent || node.value || '').trim().slice(0, 30)}"`,
    top: node.getBoundingClientRect().top, left: node.getBoundingClientRect().left, region: regions.findIndex((selector) => node.closest(selector) !== null),
    boxes: boxes.filter((box) => box.contains(node)).map((box) => ({ id: boxes.indexOf(box), top: box.getBoundingClientRect().top, bottom: box.getBoundingClientRect().bottom })),
  }));
}

function sharedBoxes(first, second) {
  let count = 0;
  while (count < first.length && count < second.length && first[count].id === second[count].id) {
    count += 1;
  }
  return count;
}

function shownTop(place, shared) {
  return place.boxes.slice(shared).reduce((top, box) => Math.min(Math.max(top, box.top), box.bottom), place.top);
}

function computerOrderFaults(places, width) {
  const outside = places.filter((place) => place.region < 0).map((place) => `at ${width} px, ${place.name} is in no column`);
  return [...outside, ...places.slice(1).flatMap((place, index) => {
    const before = places[index];
    const shared = sharedBoxes(before.boxes, place.boxes);
    const [top, beforeTop] = [shownTop(place, shared), shownTop(before, shared)];
    const inPart = top > beforeTop + 0.5 || (Math.abs(top - beforeTop) <= 0.5 && place.left >= before.left);
    const inOrder = place.region === before.region ? inPart : place.region > before.region;
    return inOrder ? [] : [`at ${width} px, ${place.name} comes after ${before.name} in the DOM, but not on the screen (parts ${before.region} and ${place.region})`];
  })];
}

async function checkKeyboardOrderAt(page, width) {
  const size = { width, height: page.viewportSize().height };
  await page.setViewportSize(size);
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
    window.scrollTo(0, 0);
  });
  const places = await (isComputer(size) ? page.evaluate(computerPlacesInPage, COMPUTER_REGIONS) : page.evaluate(flowPlacesInPage));
  const stops = await tabStops(page, width);
  const missing = places.filter((place) => !stops.some((stop) => stop.index === place.index)).map((place) => place.name);
  assert.deepEqual(missing, [], `at ${width} px, Tab does not get to these controls`);
  assert.deepEqual(stops.map((stop) => stop.index), places.map((place) => place.index), `at ${width} px, the Tab order is not the DOM order of the controls`);
  assert.deepEqual(isComputer(size) ? computerOrderFaults(places, width) : orderFaults(places, stops, width), []);
  return stops.length;
}

async function checkKeyboardOrder(player, log) {
  const viewport = player.page.viewportSize();
  const counts = [];
  for (const width of KEYBOARD_WIDTHS) {
    counts.push(await checkKeyboardOrderAt(player.page, width));
  }
  await player.page.setViewportSize(viewport);
  log.push(`  Tab order: the screen order at ${KEYBOARD_WIDTHS.join(', ')} px (${counts[0]} stops), each stop in view. From 1240 px: column 1, then 2, then 3`);
}

async function startSweepLevel(player, log) {
  const { mode, seed } = SWEEP_LEVEL;
  const parts = View.startParts(mode, seed);
  await checkRestart(player, log);
  await sendTrial(player, `${player.level.mode}/${player.level.seed} trial 1, before a change of the level`);
  for (const page of pages(player)) {
    await page.selectOption('#mode', mode);
    await page.fill('#seed', String(seed));
    assert.equal(await page.locator('details.trial').count(), 1, 'after a trial, a change of the mode or the seed does not start the level at once');
    assert.equal(await page.textContent('#start-level'), `${parts.action} · ${parts.seed}`);
    await page.waitForTimeout(DOUBLE_TAP_MILLISECONDS + 100);
    await press(player, page, page.locator('#start-level'));
    await page.waitForTimeout(DOUBLE_TAP_MILLISECONDS + 100);
  }
  startExpectedLevel(player, mode, seed);
  await checkComposer(player, `${mode}/${seed} after Start`);
  await checkFairPlay(player, `${mode}/${seed} after Start`);
  log.push(`  after a trial, a change of the level fields shows "${parts.action} · ${parts.seed}", which starts the level with no dialog`);
}

async function fillSweepLevel(player, log) {
  const { level } = player;
  await compose(player, [level.words[0], level.colors[0]], 'the sweep trials');
  for (let trial = 1; trial <= SWEEP_LEVEL.trials; trial += 1) {
    await sendTrial(player, `sweep trial ${trial}`);
  }
  await compose(player, level.words, 'the chips of all the words');
  for (const page of pages(player)) {
    await press(player, page, page.locator('.chip').first());
    await page.fill('#count', String(SWEEP_LEVEL.count));
    await press(player, page, page.locator('#edit-notes'));
    for (const word of level.words) {
      await page.fill(`.note-key[data-word="${word}"] input`, SWEEP_LEVEL.note);
      player.notes[word] = SWEEP_LEVEL.note;
    }
    await press(player, page, page.locator('#edit-notes'));
    await page.selectOption('#mode', LONGEST_START.mode);
    await page.fill('#seed', String(LONGEST_START.seed));
    await page.evaluate(() => document.querySelectorAll('details.trial').forEach((row) => {
      row.open = true;
    }));
  }
  player.composer = View.setCount({ ...player.composer, selected: 0 }, SWEEP_LEVEL.count);
  await writeNotepads(player, longestNotepads());
  assert.ok(player.notepads.every((text) => text.length === NOTEPAD.length));
  await checkComposer(player, 'before the sweep');
  log.push(`  harder/${SWEEP_LEVEL.seed} with ${player.trials.length} trials, all rows open, ${level.words.length} keys with the note "${SWEEP_LEVEL.note}", a chip of ${SWEEP_LEVEL.count} tokens, "Start Medium hard · seed ${Game.MAX_SEED}", and ${NOTEPAD.length} characters in the notepad (a longer text is cut)`);
}

function longestNotepads() {
  const word = `${'W'.repeat(60)} `;
  return ['', 'twin '].map((start) => `${start}${word.repeat(Math.ceil(NOTEPAD.length / word.length) + 1)}`);
}

async function addScreenshot(player, label, name, fullPage, part = null) {
  const file = path.join(player.screenshotDir, `grid_${player.run}_${name}.png`);
  const options = { path: file, animations: 'disabled', caret: 'initial' };
  await (part ? part.screenshot(options) : player.page.screenshot({ ...options, fullPage }));
  player.screenshots.push([label, file]);
}

async function checkSandbox(page, run, log) {
  const meta = await page.getAttribute('meta[name="viewport"]', 'content');
  assert.doesNotMatch(meta, /maximum-scale|user-scalable/, 'the pinch zoom of the browser stays available');
  if (run.sandboxed) {
    const state = await page.evaluate(() => {
      let storage = 'open';
      try {
        window.localStorage.getItem('x');
      } catch (error) {
        storage = `blocked (${error.name})`;
      }
      return { origin: window.origin, storage };
    });
    assert.equal(state.origin, 'null');
    assert.match(state.storage, /^blocked/);
    log.push(`  header content-security-policy: ${SANDBOX}. Origin ${state.origin}, localStorage ${state.storage}`);
  }
}

function scrollBarInPage() {
  const probes = ['overflow-y: scroll', 'overflow-y: auto; scrollbar-gutter: stable'].map((style) => {
    const probe = document.createElement('div');
    probe.style.cssText = `position: absolute; width: 100px; height: 50px; ${style}`;
    document.body.append(probe);
    return probe;
  });
  const [bar, gutter] = probes.map((probe) => probe.offsetWidth - probe.clientWidth);
  probes.forEach((probe) => probe.remove());
  return { bar, gutter };
}

async function scrollBarOf(page) {
  const { bar, gutter } = await page.evaluate(scrollBarInPage);
  assert.equal(gutter, bar, `a scroll bar is ${bar} px wide, but the gutter of a scroll bar is ${gutter} px. With --hide-scrollbars and no overlay scroll bars, Chromium keeps a gutter of 15 px`);
  return bar;
}

async function openPage(context, run, errors, requests) {
  const page = await context.newPage();
  await page.addInitScript({ content: `Math.random = (${seededRandom})(${SEED});` });
  watchPage(page, errors, requests);
  await page.goto(run.url);
  return page;
}

async function openRun(browser, run, screenshotDir) {
  const context = await browser.newContext({ viewport: run.viewport, hasTouch: run.touch, isMobile: run.touch, deviceScaleFactor: run.touch ? 2 : 1 });
  await context.setOffline(run.offline);
  if (run.sandboxed) {
    await context.addCookies([{ name: LOGIN_COOKIE, value: LOGIN_TOKEN, url: run.origin, httpOnly: true, sameSite: 'Strict' }]);
  }
  const errors = [];
  const requests = [];
  const page = await openPage(context, run, errors, requests);
  const twin = run.twin ? await openPage(context, run, errors, []) : null;
  if (twin) {
    await installTwin(twin);
  }
  const player = {
    run: run.name, page, twin, touch: run.touch, screenshotDir, screenshots: [], fairPlayChecks: 0, twinChecks: 0, ink: { images: 0, rings: 0, fewest: Infinity }, columnTops: 0, computerChecks: 0,
    cells: Random.seeded(Math.floor(seededRandom(SEED)() * 2 ** 32)), scrollBar: await scrollBarOf(page),
  };
  return { context, errors, requests, player };
}

async function playRun(player, run, log) {
  await checkNotepadField(player, log);
  await writeNotepads(player, NOTEPAD_TEXTS);
  log.push(`  the notepad holds "${player.notepads.join('" and, on the twin page, "')}". The DOM checks do not read it`);
  for (const mode of Game.MODE_NAMES) {
    await playLevel(player, mode, LEVEL_SEEDS[run.name], log);
    if (mode === 'easy') {
      await addScreenshot(player, 'easy level after the success', 'easy_success', true);
    }
    await nextLevel(player, log);
  }
  await addScreenshot(player, 'harder level after Next level', 'harder_start', false);
  await startSweepLevel(player, log);
  await fillSweepLevel(player, log);
  await checkFairPlay(player, 'before the sweep');
  await checkWidths(player, SWEEP_KEYS, log, `harder_${SWEEP_LEVEL.trials}_trials`);
  await checkKeyboardOrder(player, log);
  if (!player.touch) {
    await checkShortWindows(player, log);
    await checkComputerLayout(player, SWEEP_KEYS, log, `computer_${SWEEP_LEVEL.trials}_trials`);
    await checkKeyNotesInEdit(player, log);
    await checkRedrawOnHeight(player, log);
    await checkComputerSweep(player, SWEEP_KEYS, log);
    await checkLongChips(player, log);
  }
  await sendTrial(player, SWEEP_LAST_TRIAL);
  await checkWidths(player, SWEEP_END, log, 'harder_end');
  if (!player.touch) {
    await checkComputerLayout(player, SWEEP_END, log, 'computer_end');
    await checkComputerSweep(player, SWEEP_END, log);
  }
  log.push(`  end panel: "${await player.page.textContent('#end-text')}"`);
}

async function playScrollBarRun(player, run, log) {
  assert.ok(player.scrollBar > 0, 'in this browser, a scroll bar uses space');
  await writeNotepads(player, NOTEPAD_TEXTS);
  await chooseLevel(player, SWEEP_LEVEL.mode, SWEEP_LEVEL.seed);
  assert.deepEqual(await layoutFaults(player), [], `${SWEEP_LEVEL.mode}/${SWEEP_LEVEL.seed} before the first trial`);
  log.push(`  a scroll bar is ${player.scrollBar} px wide. Before the first trial, the trials column has no scroll bar, but it keeps the space of one, as the target card`);
  await fillSweepLevel(player, log);
  await checkComputerLayout(player, SWEEP_KEYS, log, `computer_${SWEEP_LEVEL.trials}_trials`);
  await checkLongChips(player, log);
  await sendTrial(player, SWEEP_LAST_TRIAL);
  await checkComputerLayout(player, SWEEP_END, log, 'computer_end');
}

async function runOnce(browser, run, screenshotDir) {
  const { context, errors, requests, player } = await openRun(browser, run, screenshotDir);
  const log = [`${run.label}: ${run.url}`];
  assert.deepEqual(requests, [run.url], 'after the page load, the page makes only its own request');
  await checkSandbox(player.page, run, log);
  await run.play(player, run, log);
  assert.deepEqual(requests, [run.url], 'after the run, the page made only its own request');
  if (run.sandboxed) {
    assert.deepEqual(run.answers, [`${new URL(run.url).pathname} 200`], `the server answered: ${run.answers.join(', ')}`);
  }
  log.push(`  DOM checks before and after each send: ${player.fairPlayChecks}${player.twin ? `, each one also on the twin page with other hidden data (${player.twinChecks} equal pages)` : ''}`);
  log.push(`  ink lines: ${player.ink.images} checks of a trial image, ${player.ink.rings} rings. On each ring, the ${player.ink.fewest} or more pixels of the ink line are ink`);
  if (isComputer(run.viewport)) {
    log.push(`  after each send in the computer layout, the layout has no fault (${player.computerChecks} checks), and the trials column is at its top. Before ${player.columnTops} of these sends, the test scrolled it down`);
  }
  if (!run.sandboxed) {
    await checkNotepadReload(context, run, errors, log);
  }
  log.push(`  requests: only the page itself. Console errors: ${errors.length === 0 ? 'none' : errors.join(' | ')}`);
  player.screenshots.forEach(([label, file]) => log.push(`  screenshot, ${label}: ${file}`));
  await context.close();
  assert.deepEqual(errors, []);
  return log;
}

function runList(origin, answers) {
  const file = pathToFileURL(path.join(GAME_DIR, PAGE_FILE)).href;
  return [
    { name: 'desktop', label: 'Desktop, from file://, offline, with a twin page', url: file, offline: true, sandboxed: false, viewport: DESKTOP, touch: false, twin: true, scrollBars: false, play: playRun },
    {
      name: 'phone', label: 'Phone with touch, from a local server with the sandbox header and a login cookie', url: `${origin}/${PAGE_FILE}`, origin,
      offline: false, sandboxed: true, answers, viewport: PHONE, touch: true, twin: false, scrollBars: false, play: playRun,
    },
    {
      name: 'scroll_bars', label: 'Desktop with scroll bars that use space (Chromium without --hide-scrollbars and without overlay scroll bars), from file://, offline', url: file, offline: true, sandboxed: false,
      viewport: DESKTOP, touch: false, twin: false, scrollBars: true, play: playScrollBarRun,
    },
  ];
}

async function main() {
  const screenshotDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'grid_e2e'));
  fs.mkdirSync(screenshotDir, { recursive: true });
  const answers = [];
  const server = await startSandboxServer(GAME_DIR, answers);
  const browsers = [await chromium.launch(BROWSERS.overlay), await chromium.launch(BROWSERS.classic)];
  try {
    for (const run of runList(`http://127.0.0.1:${server.address().port}`, answers)) {
      console.log((await runOnce(browsers[Number(run.scrollBars)], run, screenshotDir)).join('\n'));
    }
  } finally {
    await Promise.all(browsers.map((browser) => browser.close()));
    server.close();
  }
  console.log('PASS: 2 runs, each with a success in each of the 5 modes, the DOM checks before each send, the width sweep and the Tab order, no console error. A third run with scroll bars that use space: the computer layout at the 4 dimensions');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
