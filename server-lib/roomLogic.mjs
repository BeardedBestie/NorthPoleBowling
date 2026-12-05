export function createFreshPinsMask() {
  return [true, true, true, true, true, true, true, true, true, true];
}

/**
 * Merges the active client's reported standing pins with what the scorecard says
 * must be standing, so every client racks the same pins for the next roll.
 */
export function reconcileStandingPinsMask(prevMask, clientMask, expectedStandingCount, needsRackReset) {
  if (needsRackReset) return createFreshPinsMask();

  let nextMask;
  if (Array.isArray(clientMask) && clientMask.length === 10) {
    // Pins that were already knocked down cannot stand back up mid-frame
    nextMask = prevMask.map((wasStanding, idx) => Boolean(wasStanding && clientMask[idx]));
  } else {
    nextMask = [...prevMask];
  }

  // Ensure exact count matches scorecard.pinsStanding
  let standingCount = nextMask.filter(Boolean).length;
  if (standingCount > expectedStandingCount) {
    for (let i = 0; i < nextMask.length && standingCount > expectedStandingCount; i++) {
      if (nextMask[i]) {
        nextMask[i] = false;
        standingCount--;
      }
    }
  } else if (standingCount < expectedStandingCount) {
    for (let i = 0; i < nextMask.length && standingCount < expectedStandingCount; i++) {
      if (!nextMask[i] && prevMask[i]) {
        nextMask[i] = true;
        standingCount++;
      }
    }
  }

  return nextMask;
}

export function advanceTurnIfFrameComplete(room) {
  const active = room.players[room.activePlayerIndex];
  if (!active) return false;

  if (active.scorecard.rollInFrame === 0 || active.scorecard.gameOver) {
    for (let step = 1; step <= room.players.length; step++) {
      const nextIdx = (room.activePlayerIndex + step) % room.players.length;
      if (!room.players[nextIdx].scorecard.gameOver) {
        const switched = nextIdx !== room.activePlayerIndex;
        room.activePlayerIndex = nextIdx;
        return switched;
      }
    }
  }
  return false;
}

export function allPlayersFinished(room) {
  return room.players.length > 0 && room.players.every((p) => p.scorecard.gameOver);
}

/**
 * Applies the active player's reported roll to the room and returns the
 * `roll_result` fields to broadcast plus whether the match is now over.
 * Returns null, leaving the room untouched, when the report is not acceptable:
 * the match is not being played, the sender is not the active player, the roll
 * id is stale, or no `throw` preceded it.
 */
export function applyRollOutcome(room, playerId, msg) {
  if (!room || room.status !== 'playing') return null;

  const active = room.players[room.activePlayerIndex];
  if (!active || active.id !== playerId) return null;

  if (typeof msg.rollId === 'number' && msg.rollId !== room.currentRollId) return null;
  // A roll can only be reported for a ball that was actually thrown
  if (room.turnState !== 'throwing') return null;

  const smashedBuilding = Boolean(msg.smashedBuilding);
  const smashedBuildingSide =
    msg.smashedBuildingSide === 'left' || msg.smashedBuildingSide === 'right' ? msg.smashedBuildingSide : null;
  if (smashedBuilding && smashedBuildingSide) {
    room.smashedBuildings[smashedBuildingSide] = true;
  }

  const maxPossible = active.scorecard.pinsStanding;
  let knocked = Number.isFinite(msg.knocked) ? Math.round(msg.knocked) : 0;
  if (smashedBuilding) knocked = maxPossible;
  knocked = Math.max(0, Math.min(maxPossible, knocked));
  // A gutterball is a ball that left the lane: no pins and no building
  const isGutter = Boolean(msg.isGutter) && knocked === 0 && !smashedBuilding;

  const prevMask = [...room.standingPins];
  const result = active.scorecard.recordRoll(knocked, isGutter);
  room.standingPins = reconcileStandingPinsMask(
    prevMask,
    msg.standingMask,
    active.scorecard.pinsStanding,
    result.needsRackReset
  );

  active.consecutiveGutters = isGutter ? (active.consecutiveGutters || 0) + 1 : 0;
  const isDoubleGutter = isGutter && active.consecutiveGutters >= 2;

  const switchedTurn = advanceTurnIfFrameComplete(room);
  const finished = allPlayersFinished(room);

  room.currentRollId++;
  room.turnState = 'aiming';

  return {
    finished,
    payload: {
      actorId: active.id,
      actorName: active.name,
      pinsKnocked: knocked,
      isGutter: result.isGutter,
      isDoubleGutter,
      isStrike: result.isStrike,
      isSpare: result.isSpare,
      smashedBuilding,
      smashedBuildingSide,
      needsRackReset: result.needsRackReset,
      standingPins: [...room.standingPins],
      switchedTurn
    }
  };
}
