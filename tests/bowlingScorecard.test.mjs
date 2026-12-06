import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BowlingScorecard } from '../src/bowlingScorecard.js';

function play(rolls) {
  const sc = new BowlingScorecard();
  for (const pins of rolls) sc.recordRoll(pins);
  return sc;
}

test('perfect game: 12 strikes score 300', () => {
  const sc = play(Array(12).fill(10));
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getTotalScore(), 300);
  assert.deepEqual(sc.getStats(), { strikes: 12, spares: 0 });
});

test('all spares (5/5 every frame, bonus 5) score 150', () => {
  const sc = play(Array(21).fill(5));
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getTotalScore(), 150);
  assert.deepEqual(sc.getStats(), { strikes: 0, spares: 10 });
});

test('all gutterballs score 0 and end after 20 rolls', () => {
  const sc = new BowlingScorecard();
  for (let i = 0; i < 20; i++) {
    assert.equal(sc.gameOver, false, `game ended early at roll ${i}`);
    const result = sc.recordRoll(0, true);
    assert.equal(result.isGutter, true);
  }
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getTotalScore(), 0);
  assert.equal(sc.lastEvent, 'gutter');
});

test('strike and spare bonuses count the following rolls', () => {
  // Frame 1 strike + (3, 4) = 17, frame 2 = 7, total 24
  const strike = play([10, 3, 4]);
  assert.equal(strike.getFrames()[0].score, 17);
  assert.equal(strike.getTotalScore(), 24);

  // Frame 1 spare + 5 = 15; frame 2 is still open so only frame 1 is scored
  const spare = play([6, 4, 5]);
  assert.equal(spare.getFrames()[0].score, 15);
  assert.equal(spare.getFrames()[1].score, null);
});

test('a strike is only pending until both bonus rolls are thrown', () => {
  const sc = play([10, 10]);
  assert.equal(sc.getFrames()[0].score, null);
  assert.equal(sc.getTotalScore(), 0);
});

test('10th frame: strike, strike, open third roll', () => {
  const sc = play([...Array(18).fill(0), 10, 10, 4]);
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getTotalScore(), 24);
  assert.deepEqual(sc.getFrames()[9].symbols, ['X', 'X', '4']);
});

test('10th frame: spare earns one bonus roll, a strike on it counts 10', () => {
  const sc = new BowlingScorecard();
  for (let i = 0; i < 18; i++) sc.recordRoll(0);
  sc.recordRoll(7);
  const spare = sc.recordRoll(3);
  assert.equal(spare.isSpare, true);
  assert.equal(spare.needsRackReset, true);
  assert.equal(sc.gameOver, false);
  const bonus = sc.recordRoll(10);
  assert.equal(bonus.isStrike, true);
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getTotalScore(), 20);
  assert.deepEqual(sc.getFrames()[9].symbols, ['7', '/', 'X']);
});

test('10th frame: open frame ends the game after two rolls', () => {
  const sc = play([...Array(18).fill(0), 3, 4]);
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getTotalScore(), 7);
  assert.equal(sc.rolls.length, 20);
});

test('10th frame: strike then a spare on the last two rolls', () => {
  const sc = play([...Array(18).fill(0), 10, 6, 4]);
  assert.equal(sc.getTotalScore(), 20);
  assert.deepEqual(sc.getFrames()[9].symbols, ['X', '6', '/']);
});

test('a roll cannot knock down more pins than are standing', () => {
  const sc = play([7, 9]);
  assert.deepEqual(sc.rolls, [7, 3]);
});

test('rolls after the game is over are ignored', () => {
  const sc = play(Array(12).fill(10));
  sc.recordRoll(10);
  assert.equal(sc.rolls.length, 12);
  assert.equal(sc.getTotalScore(), 300);
});

test('serialize() and loadRolls() round-trip a game in progress', () => {
  const original = play([10, 7, 3, 9, 0, 10, 4]);
  const snapshot = original.serialize();

  const restored = new BowlingScorecard();
  restored.loadRolls(snapshot.rolls);

  assert.deepEqual(restored.serialize(), snapshot);
  assert.equal(restored.frameIndex, 4);
  assert.equal(restored.rollInFrame, 1);
  assert.equal(restored.pinsStanding, 6);
});

test('loadRolls() tolerates bad input', () => {
  const sc = new BowlingScorecard();
  sc.loadRolls('not an array');
  assert.deepEqual(sc.rolls, []);
  sc.loadRolls([NaN, 99, -4]);
  assert.deepEqual(sc.rolls, [0, 10, 0]);
});

// ---------------------------------------------------------------- Quick Bowl
function playQuick(rolls) {
  const sc = new BowlingScorecard(5);
  for (const pins of rolls) sc.recordRoll(pins);
  return sc;
}

test('Quick Bowl: 7 strikes are a perfect 150 over 5 frames', () => {
  const sc = playQuick(Array(7).fill(10));
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getFrames().length, 5);
  assert.equal(sc.getTotalScore(), 150);
  assert.equal(sc.maxScore, 150);
  assert.deepEqual(sc.getStats(), { strikes: 7, spares: 0 });
});

test('Quick Bowl: an open 5th frame ends the game after 10 rolls', () => {
  const sc = playQuick(Array(9).fill(4));
  assert.equal(sc.gameOver, false);
  sc.recordRoll(4);
  assert.equal(sc.gameOver, true);
  assert.equal(sc.getTotalScore(), 40);
});

test('Quick Bowl: a spare in the 5th frame earns one bonus roll', () => {
  const sc = playQuick([...Array(8).fill(0), 6, 4]);
  assert.equal(sc.gameOver, false);
  const last = sc.recordRoll(7);
  assert.equal(last.gameOver, true);
  assert.equal(sc.getTotalScore(), 17);
  assert.deepEqual(sc.getFrames()[4].symbols, ['6', '/', '7']);
});

test('an unknown frame count falls back to a full 10-frame game', () => {
  assert.equal(new BowlingScorecard(7).totalFrames, 10);
  assert.equal(new BowlingScorecard().totalFrames, 10);
});
