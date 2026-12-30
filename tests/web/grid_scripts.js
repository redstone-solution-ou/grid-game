'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = path.resolve(__dirname, '..', '..', 'web', 'index.html');
const NODE_SCRIPT_IDS = ['random-script', 'rules-script', 'view-script'];

function pageScript(html, id) {
  const match = new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`).exec(html);
  if (match === null) {
    throw new Error(`${PAGE} has no script element with the id "${id}".`);
  }
  const start = match.index + match[0].indexOf('>') + 1;
  return { code: match[1], lineOffset: html.slice(0, start).split('\n').length - 1 };
}

function runPageScripts(html) {
  for (const id of NODE_SCRIPT_IDS) {
    const { code, lineOffset } = pageScript(html, id);
    vm.runInThisContext(code, { filename: PAGE, lineOffset });
  }
  return vm.runInThisContext('({ Random: GridRandom, Game: GridGame, View: GridView })');
}

module.exports = runPageScripts(fs.readFileSync(PAGE, 'utf8'));
