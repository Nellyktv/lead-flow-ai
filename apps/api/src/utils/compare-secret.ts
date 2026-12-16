import { createHash, timingSafeEqual } from 'node:crypto';

export const hashSecret = (value: string) =>
  createHash('sha256').update(value).digest();

export const compareSecret = (expected: string) => {
  const expectedDigest = hashSecret(expected);
  return (supplied: string) =>
    timingSafeEqual(expectedDigest, hashSecret(supplied));
};
