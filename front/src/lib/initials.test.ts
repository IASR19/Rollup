import { describe, expect, it } from 'vitest';

import { AVATAR_COLORS, avatarColor, initials } from './initials';

describe('initials', () => {
  it('first and last name', () => {
    expect(initials('Thales Augusto Aires Ribeiro')).toBe('TR');
    expect(initials('fernando damião')).toBe('FD');
    expect(initials('Ângela da Silva')).toBe('ÂS');
  });

  it('skips particles and symbols; one name gives one letter', () => {
    expect(initials('Maria dos Santos')).toBe('MS');
    expect(initials('João de')).toBe('J');
    expect(initials('  Itamar  ')).toBe('I');
    expect(initials('(Telequipe) Rafael Lima')).toBe('TL');
    expect(initials('   ')).toBe('?');
  });
});

describe('avatarColor', () => {
  it('is stable per name and from the palette', () => {
    expect(avatarColor('Thales Ribeiro')).toBe(avatarColor(' thales ribeiro '));
    expect(AVATAR_COLORS).toContain(avatarColor('Fernando Damião'));
  });
});
