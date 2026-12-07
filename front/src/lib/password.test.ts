import { describe, expect, it } from 'vitest';

import { generatePassword, PASSWORD_RULE } from './password';

describe('generatePassword', () => {
  it('always meets the password rule and avoids look-alike characters', () => {
    for (let i = 0; i < 200; i++) {
      const p = generatePassword();
      expect(p).toHaveLength(12);
      expect(PASSWORD_RULE.test(p)).toBe(true);
      expect(p).not.toMatch(/[0O1lI]/);
    }
  });
});
