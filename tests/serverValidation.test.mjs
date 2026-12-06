import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BowlingScorecard } from '../src/bowlingScorecard.js';
import { createRateLimiter } from '../server-lib/rateLimit.mjs';
import { applyRollOutcome, createFreshPinsMask, reconcileStandingPinsMask } from '../server-lib/roomLogic.mjs';
import { createSoloTokenIssuer, timingSafeEqualStrings } from '../server-lib/soloToken.mjs';
import { sanitizeName, scoreCompletedGame } from '../server-lib/validation.mjs';

function makeRoom(playerCount = 2) {
  const players = [];
  for (let i = 0; i < playerCount; i++) {
    players.push({ id: `p${i + 1}`, name: `Player ${i + 1}`, consecutiveGutters: 0, scorecard: new BowlingScorecard() });
  }
  return {
    status: 'playing',
    players,
    activePlayerIndex: 0,
    turnState: 'aiming',
    currentRollId: 1,
    standingPins: createFreshPinsMask(),
    smashedBuildings: { left: false, right: false }
  };
}

/** Sends the roll the way a real client does: `throw` first, then `roll_outcome`. */
function roll(room, msg) {
  room.turnState = 'throwing';
  const activeId = room.players[room.activePlayerIndex].id;
  return applyRollOutcome(room, activeId, { rollId: room.currentRollId, ...msg });
}

// ---------------------------------------------------------------- sanitizeName

test('sanitizeName trims, collapses whitespace and caps the length at 16', () => {
  assert.equal(sanitizeName('  Frosty   the  Snowman  '), 'Frosty the Snowm');
  assert.equal(sanitizeName('Buddy'), 'Buddy');
});

test('sanitizeName strips control characters and angle brackets', () => {
  assert.equal(sanitizeName('<b>Elf</b>\u0007'), 'bElf/b');
});

test('sanitizeName falls back for empty or non-string input', () => {
  assert.equal(sanitizeName('   '), 'Bowler');
  assert.equal(sanitizeName(undefined, 'Player 2'), 'Player 2');
  assert.equal(sanitizeName(42, ''), '');
});

test('sanitizeName replaces offensive names, including disguised spellings', () => {
  for (const name of ['fuck', 'FuCk You', 'sh1t head', 'f.u.c.k', 'fuuuuck', 'b!tch', 'a55', 'big dick']) {
    assert.equal(sanitizeName(name), 'Bowler', name);
  }
  // A blocked name is replaced even when the caller's fallback is empty
  assert.equal(sanitizeName('shit', ''), 'Bowler');
});

test('sanitizeName leaves innocent names that merely contain a short blocked word', () => {
  for (const name of ['Cassie', 'Dickens', 'Hancock', 'Torpedo', 'Therapist', 'Saltwater', 'Player 1', 'Titan']) {
    assert.equal(sanitizeName(name), name);
  }
});

// ---------------------------------------------------- reconcileStandingPinsMask

test('reconcile returns a full rack when the rack resets', () => {
  const prev = [false, false, true, true, true, true, true, true, true, true];
  assert.deepEqual(reconcileStandingPinsMask(prev, prev, 10, true), createFreshPinsMask());
});

test('reconcile accepts a client mask that agrees with the scorecard', () => {
  const prev = createFreshPinsMask();
  const client = [false, false, false, true, true, true, true, true, true, true];
  assert.deepEqual(reconcileStandingPinsMask(prev, client, 7, false), client);
});

test('reconcile never lets a fallen pin stand back up', () => {
  const prev = [false, true, true, true, true, true, true, true, true, true];
  const client = createFreshPinsMask();
  const next = reconcileStandingPinsMask(prev, client, 9, false);
  assert.equal(next[0], false);
  assert.equal(next.filter(Boolean).length, 9);
});

test('reconcile forces the standing count to match the scorecard', () => {
  const prev = createFreshPinsMask();
  // Client claims 8 standing, scorecard says 6
  const tooMany = [false, false, true, true, true, true, true, true, true, true];
  assert.equal(reconcileStandingPinsMask(prev, tooMany, 6, false).filter(Boolean).length, 6);
  // Client claims 2 standing, scorecard says 5
  const tooFew = [true, true, false, false, false, false, false, false, false, false];
  assert.equal(reconcileStandingPinsMask(prev, tooFew, 5, false).filter(Boolean).length, 5);
});

test('reconcile keeps the previous mask shape when the client mask is missing or malformed', () => {
  const prev = createFreshPinsMask();
  assert.equal(reconcileStandingPinsMask(prev, undefined, 4, false).filter(Boolean).length, 4);
  assert.equal(reconcileStandingPinsMask(prev, [true, false], 4, false).filter(Boolean).length, 4);
});

// ------------------------------------------------------------- applyRollOutcome

test('roll_outcome is rejected unless a throw is in progress', () => {
  for (const turnState of ['aiming', 'settling']) {
    const room = makeRoom();
    room.turnState = turnState;
    const outcome = applyRollOutcome(room, 'p1', { rollId: 1, knocked: 10 });
    assert.equal(outcome, null, turnState);
    assert.deepEqual(room.players[0].scorecard.rolls, []);
    assert.equal(room.currentRollId, 1);
    assert.equal(room.turnState, turnState);
  }
});

test('roll_outcome is rejected from a player who is not up, with a stale roll id, or outside a match', () => {
  const notActive = makeRoom();
  notActive.turnState = 'throwing';
  assert.equal(applyRollOutcome(notActive, 'p2', { rollId: 1, knocked: 10 }), null);

  const stale = makeRoom();
  stale.turnState = 'throwing';
  assert.equal(applyRollOutcome(stale, 'p1', { rollId: 99, knocked: 10 }), null);

  const lobby = makeRoom();
  lobby.status = 'lobby';
  lobby.turnState = 'throwing';
  assert.equal(applyRollOutcome(lobby, 'p1', { rollId: 1, knocked: 10 }), null);

  assert.equal(applyRollOutcome(undefined, 'p1', { knocked: 10 }), null);
});

test('an accepted roll_outcome records the roll and returns the turn to aiming', () => {
  const room = makeRoom();
  const outcome = roll(room, { knocked: 10 });
  assert.equal(outcome.payload.isStrike, true);
  assert.equal(outcome.payload.pinsKnocked, 10);
  assert.equal(outcome.payload.switchedTurn, true);
  assert.equal(outcome.finished, false);
  assert.equal(room.turnState, 'aiming');
  assert.equal(room.currentRollId, 2);
  assert.equal(room.activePlayerIndex, 1);

  // The same report cannot be replayed: the roll id moved on and no throw is in progress
  assert.equal(applyRollOutcome(room, 'p1', { rollId: 1, knocked: 10 }), null);
});

test('knocked pins are clamped to the pins actually standing', () => {
  const room = makeRoom(1);
  roll(room, { knocked: 7 });
  const second = roll(room, { knocked: 99 });
  assert.equal(second.payload.pinsKnocked, 3);
  assert.equal(second.payload.isSpare, true);
});

test('isDoubleGutter is set from the second consecutive gutterball', () => {
  const room = makeRoom(1);
  const first = roll(room, { knocked: 0, isGutter: true });
  assert.equal(first.payload.isGutter, true);
  assert.equal(first.payload.isDoubleGutter, false);

  const second = roll(room, { knocked: 0, isGutter: true });
  assert.equal(second.payload.isDoubleGutter, true);

  const third = roll(room, { knocked: 0, isGutter: true });
  assert.equal(third.payload.isDoubleGutter, true);
  assert.equal(room.players[0].consecutiveGutters, 3);
});

test('knocking down a pin resets the gutter streak', () => {
  const room = makeRoom(1);
  roll(room, { knocked: 0, isGutter: true });
  const hit = roll(room, { knocked: 4 });
  assert.equal(hit.payload.isDoubleGutter, false);
  assert.equal(room.players[0].consecutiveGutters, 0);

  const next = roll(room, { knocked: 0, isGutter: true });
  assert.equal(next.payload.isDoubleGutter, false);
});

test('smashing a building resets the gutter streak and clears the rack', () => {
  const room = makeRoom(1);
  roll(room, { knocked: 0, isGutter: true });
  const smash = roll(room, { knocked: 0, isGutter: true, smashedBuilding: true, smashedBuildingSide: 'left' });
  assert.equal(smash.payload.isDoubleGutter, false);
  assert.equal(smash.payload.pinsKnocked, 10);
  assert.equal(room.smashedBuildings.left, true);
  assert.equal(room.players[0].consecutiveGutters, 0);
});

test('gutter streaks are tracked per player', () => {
  const room = makeRoom(2);
  // Player 1 gutters both rolls of the frame
  roll(room, { knocked: 0, isGutter: true });
  assert.equal(roll(room, { knocked: 0, isGutter: true }).payload.isDoubleGutter, true);
  // Player 2's first gutterball is their first, not a double
  assert.equal(room.activePlayerIndex, 1);
  assert.equal(roll(room, { knocked: 0, isGutter: true }).payload.isDoubleGutter, false);
});

test('the match is reported finished when the last player completes frame 10', () => {
  const room = makeRoom(1);
  let outcome;
  for (let i = 0; i < 12; i++) outcome = roll(room, { knocked: 10 });
  assert.equal(outcome.finished, true);
  assert.equal(room.players[0].scorecard.getTotalScore(), 300);
});

// ------------------------------------------------------------ scoreCompletedGame

test('scoreCompletedGame derives score, strikes and spares from the rolls', () => {
  assert.deepEqual(scoreCompletedGame(Array(12).fill(10)), { score: 300, strikes: 12, spares: 0 });
  assert.deepEqual(scoreCompletedGame(Array(21).fill(5)), { score: 150, strikes: 0, spares: 10 });
  assert.deepEqual(scoreCompletedGame(Array(20).fill(0)), { score: 0, strikes: 0, spares: 0 });
});

test('scoreCompletedGame rejects unfinished, overlong and impossible games', () => {
  assert.equal(scoreCompletedGame(Array(11).fill(10)), null, 'unfinished');
  assert.equal(scoreCompletedGame(Array(13).fill(10)), null, 'extra roll after the game ended');
  assert.equal(scoreCompletedGame([...Array(18).fill(0), 7, 7]), null, '14 pins in one frame');
  assert.equal(scoreCompletedGame([...Array(19).fill(0), 11]), null, 'more than 10 pins');
  assert.equal(scoreCompletedGame([...Array(19).fill(0), -1]), null, 'negative pins');
  assert.equal(scoreCompletedGame([...Array(19).fill(0), 2.5]), null, 'fractional pins');
  assert.equal(scoreCompletedGame([...Array(19).fill(0), '3']), null, 'string pins');
  assert.equal(scoreCompletedGame('300'), null);
  assert.equal(scoreCompletedGame(undefined), null);
});

// ------------------------------------------------------------------ solo tokens

test('a solo token verifies once the minimum game time has passed', () => {
  const issuer = createSoloTokenIssuer({ secret: 'test-secret', minDurationMs: 20_000 });
  const token = issuer.issue(1_000_000);

  assert.deepEqual(issuer.verify(token, 1_005_000), { ok: false, reason: 'too_soon' });
  const verified = issuer.verify(token, 1_020_000);
  assert.equal(verified.ok, true);
  assert.equal(verified.startedAt, 1_000_000);
});

test('a solo token cannot be reused, forged, or used after it expires', () => {
  const issuer = createSoloTokenIssuer({ secret: 'test-secret', minDurationMs: 1_000, maxAgeMs: 60_000 });
  const token = issuer.issue(1_000_000);

  const verified = issuer.verify(token, 1_010_000);
  issuer.consume(verified, 1_010_000);
  assert.equal(issuer.verify(token, 1_011_000).reason, 'used');

  const [startedAt, nonce, signature] = issuer.issue(1_000_000).split('.');
  assert.equal(issuer.verify(`${Number(startedAt) - 50_000}.${nonce}.${signature}`, 1_010_000).reason, 'bad_signature');

  const other = createSoloTokenIssuer({ secret: 'different-secret', minDurationMs: 1_000 });
  assert.equal(other.verify(issuer.issue(1_000_000), 1_010_000).reason, 'bad_signature');

  assert.equal(issuer.verify(issuer.issue(1_000_000), 1_000_000 + 60_001).reason, 'expired');
  assert.equal(issuer.verify(undefined).reason, 'missing');
  assert.equal(issuer.verify('garbage').reason, 'malformed');
});

test('timingSafeEqualStrings compares values and tolerates non-strings', () => {
  assert.equal(timingSafeEqualStrings('abc123', 'abc123'), true);
  assert.equal(timingSafeEqualStrings('abc123', 'abc124'), false);
  assert.equal(timingSafeEqualStrings('abc', 'abc123'), false);
  assert.equal(timingSafeEqualStrings('abc', undefined), false);
  assert.equal(timingSafeEqualStrings(null, null), false);
});

// ----------------------------------------------------------------- rate limiter

test('the rate limiter allows `limit` attempts per window, per key', () => {
  const limiter = createRateLimiter({ limit: 3, windowMs: 1_000 });
  assert.equal(limiter.allow('a', 0), true);
  assert.equal(limiter.allow('a', 100), true);
  assert.equal(limiter.allow('a', 200), true);
  assert.equal(limiter.allow('a', 300), false);
  assert.equal(limiter.allow('b', 300), true, 'other keys are unaffected');
  assert.equal(limiter.allow('a', 1_001), true, 'the window slides');
});

test('the rate limiter forgets idle keys instead of growing without bound', () => {
  const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, maxKeys: 10 });
  for (let i = 0; i < 10; i++) limiter.allow(`ip-${i}`, 0);
  limiter.allow('late', 5_000);
  assert.equal(limiter.size, 1);
});

test('scoreCompletedGame scores a 5-frame Quick Bowl and rejects the wrong length', () => {
  assert.deepEqual(scoreCompletedGame(Array(7).fill(10), 5), { score: 150, strikes: 7, spares: 0 });
  assert.deepEqual(scoreCompletedGame(Array(10).fill(0), 5), { score: 0, strikes: 0, spares: 0 });
  assert.equal(scoreCompletedGame(Array(12).fill(10), 5), null, 'a full game is not a Quick Bowl');
  assert.equal(scoreCompletedGame(Array(7).fill(10), 10), null, 'a Quick Bowl is not a full game');
});
