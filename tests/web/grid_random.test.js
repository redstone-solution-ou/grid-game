'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { Random } = require('./grid_scripts.js');

const PYTHON_DRAWS = [
  ['easy:0', { random: [0.1197486806912107, 0.6218109573311417, 0.324576314347782], bits: [1, 1906, 213309851], randrange: [4230, 5], randint: 4, choice: 'b', choices: 'ebcaf', pool: [5, 3, 2, 8], set: [3051, 5435, 7817, 8633, 6488, 8891] }],
  ['harder:99', { random: [0.00353072878678673, 0.4963747041412355, 0.8792946529519288], bits: [1, 5164, 1673495879], randrange: [4602, 4], randint: 3, choice: 'c', choices: 'gaeaa', pool: [15, 6, 2, 11], set: [5320, 1295, 5828, 1713, 389, 8451] }],
  ['', { random: [0.9602256525641875, 0.595411957851699, 0.3880117152955401], bits: [1, 6167, 948469839], randrange: [5626, 3], randint: 5, choice: 'f', choices: 'cgdcf', pool: [8, 6, 10, 0], set: [4023, 5177, 3418, 3977, 2854, 5315] }],
  ['é', { random: [0.9689252893653495, 0.41610059957159784, 0.178539144296485], bits: [0, 2890, 376415084], randrange: [1986, 6], randint: 4, choice: 'a', choices: 'baggd', pool: [15, 3, 12, 1], set: [7585, 5681, 9194, 4462, 9793, 5419] }],
  [0, { random: [0.8444218515250481, 0.7579544029403025, 0.420571580830845], bits: [0, 7909, 2195908194], randrange: [7961, 6], randint: 4, choice: 'd', choices: 'cgbaa', pool: [3, 9, 12, 4], set: [8725, 9861, 2407, 5081, 1618, 1208] }],
  [5, { random: [0.6229016948897019, 0.7417869892607294, 0.7951935655656966], bits: [1, 6893, 3177840169], randrange: [8684, 3], randint: 4, choice: 'g', choices: 'gegad', pool: [7, 6, 8, 1], set: [9403, 4085, 214, 3550, 6687, 4579] }],
  [2 ** 32 + 5, { random: [0.15727238718789782, 0.2824866316461999, 0.6044540318498407], bits: [0, 2908, 2696275445], randrange: [2806, 6], randint: 5, choice: 'c', choices: 'ggbff', pool: [6, 8, 2, 15], set: [7463, 2188, 6883, 8259, 280, 1863] }],
  [Number.MAX_SAFE_INTEGER, { random: [0.09425040007102303, 0.22287455761867403, 0.19135148760372034], bits: [0, 952, 416156196], randrange: [352, 6], randint: 4, choice: 'a', choices: 'bagcd', pool: [10, 14, 9, 12], set: [3577, 3821, 2622, 8200, 8634, 3759] }],
];

function range(count) {
  return Array.from({ length: count }, (_, index) => index);
}

function draws(seed) {
  const random = Random.seeded(seed);
  return {
    random: range(3).map(() => random.random()),
    bits: [1, 13, 32].map((count) => random.getrandbits(count)),
    randrange: [random.randrange(10000), random.randrange(3, 7)],
    randint: random.randint(3, 5),
    choice: random.choice('abcdefg'),
    choices: random.choices('abcdefg', 5).join(''),
    pool: random.sample(range(16), 4),
    set: random.sample(range(10000), 6),
  };
}

test('sha512 gives the digest of node:crypto, for 0 to 300 bytes and for UTF-8 text', () => {
  for (let length = 0; length <= 300; length += 1) {
    const bytes = crypto.randomBytes(length);
    assert.equal(Buffer.from(Random.sha512(bytes)).toString('hex'), crypto.createHash('sha512').update(bytes).digest('hex'), `${length} bytes`);
  }
  const text = new TextEncoder().encode('harder:99 é ✓');
  assert.equal(Buffer.from(Random.sha512(text)).toString('hex'), crypto.createHash('sha512').update(text).digest('hex'));
});

test('a seeded generator gives the numbers of random.Random of Python 3.10, for a text seed and for an integer seed', () => {
  for (const [seed, wanted] of PYTHON_DRAWS) {
    assert.deepEqual(draws(seed), wanted, `seed ${JSON.stringify(seed)}`);
  }
});

test('2 generators of the same seed give the same numbers, and 2 seeds give other numbers', () => {
  assert.deepEqual(draws('medium:7'), draws('medium:7'));
  assert.notDeepEqual(draws('medium:7'), draws('medium:8'));
  assert.notDeepEqual(draws(7), draws('7'));
});

test('random gives a float from 0 to 1, randrange and randint stay in their ranges, and sample gives different items', () => {
  const random = Random.seeded('ranges');
  const floats = range(2000).map(() => random.random());
  assert.ok(floats.every((value) => value >= 0 && value < 1));
  const cells = range(3000).map(() => random.randrange(100));
  assert.deepEqual([...new Set(cells)].sort((a, b) => a - b), range(100));
  const dice = range(500).map(() => random.randint(3, 5));
  assert.deepEqual([...new Set(dice)].sort(), [3, 4, 5]);
  for (const [population, count] of [[16, 16], [25, 5], [25, 8], [10000, 20], [9, 9]]) {
    const picked = random.sample(range(population), count);
    assert.equal(new Set(picked).size, count);
    assert.ok(picked.every((item) => item >= 0 && item < population));
  }
});

test('a seed that is not a text or an integer from 0 to 2 ** 53 - 1 is refused', () => {
  for (const seed of [-1, 1.5, 2 ** 53, Number.NaN, null, undefined, [1]]) {
    assert.throws(() => Random.seeded(seed), RangeError, String(seed));
  }
});
