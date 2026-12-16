import { compareSecret } from '../utils/compare-secret.js';

const LOGIN_ATTEMPT_LIMIT = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED_IPS = 10_000;
const MS_PER_SECOND = 1000;

const rateLimited = (failureTime: number, cutoff: number) =>
  ({
    outcome: 'rate_limited',
    retryAfterSeconds: Math.ceil((failureTime - cutoff) / MS_PER_SECOND),
  }) as const;

export const createAuthService = (ownerPassword: string) => {
  const matchesPassword = compareSecret(ownerPassword);
  const failuresByIp = new Map<string, number[]>();

  const sweepExpired = (cutoff: number) => {
    // The map follows the last failure time, so expired entries come first.
    for (const [ip, failures] of failuresByIp) {
      const lastFailure = failures.at(-1);
      if (lastFailure !== undefined && lastFailure > cutoff) return lastFailure;
      failuresByIp.delete(ip);
    }
    return undefined;
  };

  const login = (ip: string, password: string) => {
    const now = Date.now();
    const cutoff = now - LOGIN_WINDOW_MS;
    const oldestActiveFailure = sweepExpired(cutoff);
    const previousFailures = failuresByIp.get(ip);
    if (
      !previousFailures &&
      failuresByIp.size >= MAX_TRACKED_IPS &&
      oldestActiveFailure !== undefined
    ) {
      return rateLimited(oldestActiveFailure, cutoff);
    }

    const failures = (previousFailures ?? []).filter((time) => time > cutoff);
    if (failures.length >= LOGIN_ATTEMPT_LIMIT)
      return rateLimited(failures[0], cutoff);

    failuresByIp.delete(ip);
    if (matchesPassword(password)) {
      return { outcome: 'accepted' } as const;
    }

    failures.push(now);
    failuresByIp.set(ip, failures);
    if (failures.length >= LOGIN_ATTEMPT_LIMIT)
      return rateLimited(failures[0], cutoff);
    return { outcome: 'invalid_password' } as const;
  };

  return { login };
};
