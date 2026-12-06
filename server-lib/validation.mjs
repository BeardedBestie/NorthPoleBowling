import { BowlingScorecard, FULL_GAME_FRAMES } from '../src/bowlingScorecard.js';

const NAME_MAX_LENGTH = 16;
const BLOCKED_NAME_REPLACEMENT = 'Bowler';

// Terms that are offensive wherever they appear, so they are matched as substrings
// of the normalized name (letters only, look-alike digits and symbols folded in).
const BLOCKED_SUBSTRINGS = [
  'fuck', 'shit', 'bitch', 'cunt', 'nigger', 'nigga', 'faggot', 'retard', 'whore',
  'slut', 'pussy', 'asshole', 'bastard', 'wanker', 'chink', 'tranny', 'nazi',
  'hitler', 'dickhead', 'cocksuck', 'motherf', 'jizz', 'penis', 'vagina'
];

// Terms that also occur inside ordinary words ("Cassie", "Dickens", "torpedo",
// "therapist", "saltwater"), so they only count as a whole word of the name.
const BLOCKED_WORDS = new Set([
  'ass', 'dick', 'cock', 'fag', 'cum', 'tit', 'tits', 'hoe', 'rape', 'rapist',
  'kkk', 'anal', 'twat', 'kike', 'spic', 'pedo'
]);

const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '+': 't' };

function foldLookalikes(text) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[0134578@$!+]/g, (ch) => LOOKALIKES[ch] || ch);
}

export function containsBlockedTerm(name) {
  const folded = foldLookalikes(name);
  const lettersOnly = folded.replace(/[^a-z]/g, '');
  // Collapse stretched letters ("fuuuck") before the substring check
  const collapsed = lettersOnly.replace(/(.)\1+/g, '$1');
  for (const term of BLOCKED_SUBSTRINGS) {
    if (lettersOnly.includes(term) || collapsed.includes(term.replace(/(.)\1+/g, '$1'))) return true;
  }
  for (const word of folded.split(/[^a-z]+/)) {
    if (BLOCKED_WORDS.has(word)) return true;
  }
  return false;
}

/**
 * Cleans a display name: strips control characters and angle brackets, collapses
 * whitespace, caps the length, and swaps offensive names for a neutral one.
 */
export function sanitizeName(raw, fallback = 'Bowler') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX_LENGTH)
    .trim();
  if (cleaned.length === 0) return fallback;
  return containsBlockedTerm(cleaned) ? BLOCKED_NAME_REPLACEMENT : cleaned;
}

/**
 * Replays a finished solo game roll by roll and returns the totals the server
 * will record. Returns null unless the rolls describe exactly one legal,
 * complete game of the given length (10 frames, or 5 for a Quick Bowl).
 */
export function scoreCompletedGame(rolls, frames = FULL_GAME_FRAMES) {
  // A complete game runs from all strikes and an open final frame (frames + 1 rolls) to 2 * frames + 1 rolls
  if (!Array.isArray(rolls) || rolls.length < frames + 1 || rolls.length > frames * 2 + 1) return null;

  const scorecard = new BowlingScorecard(frames);
  for (const pins of rolls) {
    if (scorecard.gameOver) return null;
    if (!Number.isInteger(pins) || pins < 0 || pins > scorecard.pinsStanding) return null;
    scorecard.recordRoll(pins, pins === 0);
  }
  if (!scorecard.gameOver) return null;

  const { strikes, spares } = scorecard.getStats();
  return { score: scorecard.getTotalScore(), strikes, spares };
}
