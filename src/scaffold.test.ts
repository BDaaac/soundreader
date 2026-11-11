import { expect, test } from 'vitest';
test('Web Crypto is available for stable book identities', async () => {
  expect(
    (
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode('soundreader'),
      )
    ).byteLength,
  ).toBe(32);
});
