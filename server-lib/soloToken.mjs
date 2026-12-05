import crypto from 'node:crypto';

/** Compares two secrets without leaking where they differ through timing. */
export function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Issues and checks the signed token a solo game must present to post a score.
 * A token records when the game started, so a score cannot be posted faster than
 * a game can be played, and each token is accepted once.
 *
 * Used-token tracking is in memory, so a server restart forgets which tokens
 * were spent; the token's age limit bounds how long such a token stays usable.
 */
export function createSoloTokenIssuer({
  secret,
  minDurationMs = 20_000,
  maxAgeMs = 6 * 60 * 60 * 1000,
  maxTrackedNonces = 20_000
}) {
  // nonce -> time after which the token has expired anyway and can be forgotten
  const usedNonces = new Map();

  function sign(payload) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  }

  function pruneUsed(now) {
    for (const [nonce, forgetAt] of usedNonces) {
      if (forgetAt <= now) usedNonces.delete(nonce);
    }
    for (const nonce of usedNonces.keys()) {
      if (usedNonces.size < maxTrackedNonces) break;
      usedNonces.delete(nonce);
    }
  }

  return {
    minDurationMs,

    issue(now = Date.now()) {
      const payload = `${now}.${crypto.randomBytes(12).toString('base64url')}`;
      return `${payload}.${sign(payload)}`;
    },

    /**
     * Returns { ok: true, startedAt, nonce } or { ok: false, reason } where reason is
     * 'missing' | 'malformed' | 'bad_signature' | 'expired' | 'too_soon' | 'used'.
     */
    verify(token, now = Date.now()) {
      if (typeof token !== 'string' || token.length === 0) return { ok: false, reason: 'missing' };
      if (token.length > 200) return { ok: false, reason: 'malformed' };
      const parts = token.split('.');
      if (parts.length !== 3) return { ok: false, reason: 'malformed' };

      const [startedAtRaw, nonce, signature] = parts;
      if (!timingSafeEqualStrings(signature, sign(`${startedAtRaw}.${nonce}`))) {
        return { ok: false, reason: 'bad_signature' };
      }

      const startedAt = Number(startedAtRaw);
      if (!Number.isSafeInteger(startedAt) || startedAt > now) return { ok: false, reason: 'malformed' };
      if (now - startedAt > maxAgeMs) return { ok: false, reason: 'expired' };
      if (usedNonces.has(nonce)) return { ok: false, reason: 'used' };
      if (now - startedAt < minDurationMs) return { ok: false, reason: 'too_soon' };

      return { ok: true, startedAt, nonce };
    },

    /** Marks a verified token as spent so it cannot post a second score. */
    consume({ startedAt, nonce }, now = Date.now()) {
      if (usedNonces.size >= maxTrackedNonces) pruneUsed(now);
      usedNonces.set(nonce, startedAt + maxAgeMs);
    }
  };
}
