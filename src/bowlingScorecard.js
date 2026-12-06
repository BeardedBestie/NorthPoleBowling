export const FULL_GAME_FRAMES = 10;
export const QUICK_GAME_FRAMES = 5;

/** The two match lengths on offer. Anything else falls back to the given default. */
export function normalizeFrames(value, fallback = FULL_GAME_FRAMES) {
  const n = Number(value);
  return n === QUICK_GAME_FRAMES || n === FULL_GAME_FRAMES ? n : fallback;
}

/**
 * Bowling scorecard engine with full strike/spare/final-frame scoring.
 * A full game is 10 frames; a Quick Bowl is 5, with the 5th frame playing like a 10th.
 */
export class BowlingScorecard {
  constructor(totalFrames = FULL_GAME_FRAMES) {
    this.totalFrames = normalizeFrames(totalFrames);
    this.lastFrame = this.totalFrames - 1;
    this.reset();
  }

  /** The highest possible score: a strike on every roll. */
  get maxScore() {
    return this.totalFrames * 30;
  }

  reset() {
    this.rolls = []; // flat array of pin counts knocked on each roll
    this.frameIndex = 0; // 0..lastFrame
    this.rollInFrame = 0; // 0, 1, (2 in 10th)
    this.pinsStanding = 10;
    this.gameOver = false;
    this.lastEvent = null; // 'strike' | 'spare' | 'gutter' | 'open'
  }

  /**
   * Record pins knocked down on this roll.
   * Returns { needsRackReset, isStrike, isSpare, isGutter, gameOver, frameIndex }
   */
  recordRoll(knocked, isGutter = false) {
    if (this.gameOver) {
      return { needsRackReset: true, isStrike: false, isSpare: false, isGutter: false, gameOver: true, frameIndex: this.lastFrame };
    }

    const pins = Math.max(0, Math.min(this.pinsStanding, knocked));
    this.rolls.push(pins);

    let isStrike = false;
    let isSpare = false;
    let needsRackReset = false;

    if (this.frameIndex < this.lastFrame) {
      // Every frame before the final one
      if (this.rollInFrame === 0) {
        if (pins === 10) {
          isStrike = true;
          this.frameIndex++;
          this.rollInFrame = 0;
          this.pinsStanding = 10;
          needsRackReset = true;
        } else {
          this.pinsStanding = 10 - pins;
          this.rollInFrame = 1;
          needsRackReset = false;
        }
      } else {
        if (pins === this.pinsStanding) {
          isSpare = true;
        }
        this.frameIndex++;
        this.rollInFrame = 0;
        this.pinsStanding = 10;
        needsRackReset = true;
      }
    } else {
      // Final frame
      const f10 = this.getFrames()[this.lastFrame];
      if (this.rollInFrame === 0) {
        if (pins === 10) {
          isStrike = true;
          this.pinsStanding = 10;
          needsRackReset = true;
        } else {
          this.pinsStanding = 10 - pins;
          needsRackReset = false;
        }
        this.rollInFrame = 1;
      } else if (this.rollInFrame === 1) {
        const firstRoll = f10.rolls[0];
        if (firstRoll === 10) {
          // Had strike on roll 1
          if (pins === 10) {
            isStrike = true;
            this.pinsStanding = 10;
            needsRackReset = true;
          } else {
            this.pinsStanding = 10 - pins;
            needsRackReset = false;
          }
          this.rollInFrame = 2;
        } else if (firstRoll + pins === 10) {
          // Spare in 10th -> gets 3rd bonus roll with fresh rack
          isSpare = true;
          this.pinsStanding = 10;
          needsRackReset = true;
          this.rollInFrame = 2;
        } else {
          // Open 10th -> game over
          this.gameOver = true;
          this.pinsStanding = 10;
          needsRackReset = true;
        }
      } else {
        // 3rd roll of 10th frame -> game over
        if (pins === 10) isStrike = true;
        else if (pins === this.pinsStanding) isSpare = true;
        this.gameOver = true;
        this.pinsStanding = 10;
        needsRackReset = true;
      }
    }

    this.lastEvent = isStrike ? 'strike' : isSpare ? 'spare' : (isGutter || pins === 0) ? 'gutter' : 'open';
    return {
      needsRackReset,
      isStrike,
      isSpare,
      isGutter: isGutter || pins === 0,
      gameOver: this.gameOver,
      frameIndex: this.frameIndex
    };
  }

  /**
   * Computes display symbols and cumulative scores for every frame.
   */
  getFrames() {
    const frames = [];
    let rollIdx = 0;
    let runningTotal = 0;

    for (let f = 0; f < this.totalFrames; f++) {
      const frame = {
        index: f,
        rolls: [],
        symbols: f === this.lastFrame ? ['', '', ''] : ['', ''],
        score: null
      };

      if (f < this.lastFrame) {
        const r1 = this.rolls[rollIdx];
        if (r1 !== undefined) {
          frame.rolls.push(r1);
          if (r1 === 10) {
            frame.symbols[0] = '';
            frame.symbols[1] = 'X';
            const b1 = this.rolls[rollIdx + 1];
            const b2 = this.rolls[rollIdx + 2];
            if (b1 !== undefined && b2 !== undefined) {
              runningTotal += 10 + b1 + b2;
              frame.score = runningTotal;
            }
            rollIdx += 1;
          } else {
            frame.symbols[0] = r1 === 0 ? '-' : String(r1);
            const r2 = this.rolls[rollIdx + 1];
            if (r2 !== undefined) {
              frame.rolls.push(r2);
              if (r1 + r2 === 10) {
                frame.symbols[1] = '/';
                const b1 = this.rolls[rollIdx + 2];
                if (b1 !== undefined) {
                  runningTotal += 10 + b1;
                  frame.score = runningTotal;
                }
              } else {
                frame.symbols[1] = r2 === 0 ? '-' : String(r2);
                runningTotal += r1 + r2;
                frame.score = runningTotal;
              }
            }
            rollIdx += 2;
          }
        }
      } else {
        // Final frame
        const r1 = this.rolls[rollIdx];
        const r2 = this.rolls[rollIdx + 1];
        const r3 = this.rolls[rollIdx + 2];
        if (r1 !== undefined) {
          frame.rolls.push(r1);
          frame.symbols[0] = r1 === 10 ? 'X' : (r1 === 0 ? '-' : String(r1));
        }
        if (r2 !== undefined) {
          frame.rolls.push(r2);
          if (r1 === 10) {
            frame.symbols[1] = r2 === 10 ? 'X' : (r2 === 0 ? '-' : String(r2));
          } else if (r1 + r2 === 10) {
            frame.symbols[1] = '/';
          } else {
            frame.symbols[1] = r2 === 0 ? '-' : String(r2);
            runningTotal += r1 + r2;
            frame.score = runningTotal;
          }
        }
        if (r3 !== undefined) {
          frame.rolls.push(r3);
          if (r1 === 10 && r2 < 10 && r2 + r3 === 10) {
            frame.symbols[2] = '/';
          } else {
            frame.symbols[2] = r3 === 10 ? 'X' : (r3 === 0 ? '-' : String(r3));
          }
          runningTotal += r1 + r2 + r3;
          frame.score = runningTotal;
        }
      }
      frames.push(frame);
    }

    return frames;
  }

  getTotalScore() {
    const frames = this.getFrames();
    let total = 0;
    for (const f of frames) {
      if (f.score !== null) total = f.score;
    }
    return total;
  }

  getStats() {
    const frames = this.getFrames();
    let strikes = 0;
    let spares = 0;
    for (const f of frames) {
      for (const sym of f.symbols) {
        if (sym === 'X') strikes++;
        else if (sym === '/') spares++;
      }
    }
    return { strikes, spares };
  }

  loadRolls(rolls) {
    this.reset();
    if (!Array.isArray(rolls)) return;
    for (const raw of rolls) {
      if (this.gameOver) break;
      const pins = Number.isFinite(raw) ? Math.max(0, Math.min(10, Math.round(raw))) : 0;
      this.recordRoll(pins, pins === 0);
    }
  }

  serialize() {
    const stats = this.getStats();
    return {
      totalFrames: this.totalFrames,
      rolls: [...this.rolls],
      frameIndex: this.frameIndex,
      rollInFrame: this.rollInFrame,
      pinsStanding: this.pinsStanding,
      gameOver: this.gameOver,
      lastEvent: this.lastEvent,
      totalScore: this.getTotalScore(),
      strikes: stats.strikes,
      spares: stats.spares
    };
  }
}
