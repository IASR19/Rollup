import { describe, expect, it } from 'vitest';

import { chipTones, noteTones, themeVariablesCss, tokens } from './tokens';

const block = (selector: string) => {
  const start = themeVariablesCss.indexOf(selector);
  return themeVariablesCss.slice(start, themeVariablesCss.indexOf('}', start));
};

describe('theme tokens', () => {
  it('every color variable used by the components is declared in the light and the dark theme', () => {
    const used = [
      ...Object.values(tokens),
      ...Object.values(chipTones).flatMap((t) => Object.values(t)),
      ...Object.values(noteTones).flatMap((t) => Object.values(t)),
    ]
      .filter((v): v is string => typeof v === 'string' && v.startsWith('var('))
      .map((v) => v.slice(4, -1));
    expect(used.length).toBeGreaterThan(40);
    const light = block('[data-theme="light"]');
    const dark = block('[data-theme="dark"]');
    for (const name of used) {
      expect(light).toContain(`${name}:`);
      expect(dark).toContain(`${name}:`);
    }
  });

  it('dark theme has its own surfaces and text (not a copy of the light one)', () => {
    expect(block('[data-theme="dark"]')).toContain('--rl-canvas: #0B1724;');
    expect(block('[data-theme="dark"]')).toContain('--rl-ink: #E6EDF5;');
    expect(block('[data-theme="light"]')).toContain('--rl-white: #FFFFFF;');
  });
});
