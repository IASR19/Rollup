import { describe, expect, it } from 'vitest';

import { TOURS } from './steps';
import { afterNavigation, FINAL_STEP, navTarget, positionOf, stepsOf, type TourSegment } from './tour';

const segments: TourSegment[] = [
  { key: 'a', path: '/x', label: 'Tela A', steps: [{ title: 'A1', body: '' }, { title: 'A2', body: '' }] },
  { key: 'b', path: '/x/b', label: 'Tela B', steps: [{ title: 'B1', body: '' }] },
];

describe('guided tour', () => {
  it('ends each page on the real menu item of the next one, and the last page on "Ver tutorial"', () => {
    const first = stepsOf(segments, 0);
    expect(first.map((s) => s.title)).toEqual(['A1', 'A2', 'Próxima tela: Tela B']);
    expect(first[2]).toMatchObject({ target: navTarget('/x/b'), clickThrough: true, goTo: { path: '/x/b', label: 'Tela B' } });
    expect(stepsOf(segments, 1).at(-1)).toBe(FINAL_STEP);
  });

  it('counts the steps across pages', () => {
    expect(positionOf(segments, { segment: 0, step: 0 })).toEqual({ current: 1, total: 5 });
    expect(positionOf(segments, { segment: 1, step: 1 })).toEqual({ current: 5, total: 5 });
  });

  it('a page change keeps, moves on or ends the tour', () => {
    const run = { segment: 0, step: 2 };
    expect(afterNavigation(segments, run, '/x')).toBe('stay');
    expect(afterNavigation(segments, run, '/x/b')).toEqual({ segment: 1, step: 0 });
    expect(afterNavigation(segments, run, '/elsewhere')).toBe('end');
    // Going back a page by the menu is leaving the tour (the tour's own "Voltar" moves it itself).
    expect(afterNavigation(segments, { segment: 1, step: 0 }, '/x')).toBe('end');
  });

  it('every role has a tour, each page once, with text in every step', () => {
    for (const [role, tour] of Object.entries(TOURS)) {
      expect(tour.length, role).toBeGreaterThan(0);
      expect(new Set(tour.map((s) => s.path)).size, role).toBe(tour.length);
      for (const s of tour) for (const step of s.steps) expect(step.title && step.body, `${role} ${s.key}`).toBeTruthy();
    }
  });
});
