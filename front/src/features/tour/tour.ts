/**
 * The guided tour, without React: what a step is, how the steps of one page are put together and
 * what a page change does to a running tour. The texts live in steps.ts.
 */

export interface TourStep {
  /** data-tour name of the element to highlight; none = a balloon in the middle of the screen. */
  target?: string;
  title: string;
  body: string;
  /** The highlighted element stays clickable (the menu item to the next page, the tour button). */
  clickThrough?: boolean;
  /** Shown only to the superadmin (e.g. "Novo projeto"). */
  superAdminOnly?: boolean;
  /** "Ir para …": the button that moves the tour to the next page (also works on phones, where the menu is hidden). */
  goTo?: { path: string; label: string };
}

/** The steps of one page. The tour of a role is a list of these, in order. */
export interface TourSegment {
  key: string;
  /** Exact pathname of the page. */
  path: string;
  /** As the menu shows it. */
  label: string;
  steps: TourStep[];
}

/** Where a running tour is. */
export interface TourRun {
  segment: number;
  step: number;
}

/** data-tour name of the "Ver tutorial" button (side menu, and the top bar on phones). */
export const TOUR_BUTTON = 'tour-button';

/** data-tour name of a menu item. */
export const navTarget = (path: string) => `nav:${path}`;

/** Last step of the whole tour: where to see it again. */
export const FINAL_STEP: TourStep = {
  target: TOUR_BUTTON,
  title: 'Para ver de novo',
  body: 'Pronto! O tutorial fica sempre em “Ver tutorial”. Quando quiser rever alguma parte, é só clicar aqui.',
};

/** Shown after skipping: the tutorial is never lost. */
export const SKIP_HINT: TourStep = {
  target: TOUR_BUTTON,
  title: 'Você pode ver quando quiser',
  body: 'O tutorial fica sempre aqui, em “Ver tutorial”. É só clicar para começar de novo, a qualquer momento.',
  clickThrough: true,
};

/**
 * The steps shown on one page: its own, then the way to the next page (the real menu item, which
 * can be clicked) or, on the last page, where to see the tour again.
 */
export function stepsOf(segments: TourSegment[], index: number): TourStep[] {
  const segment = segments[index];
  if (!segment) return [];
  const next = segments[index + 1];
  const last: TourStep = next
    ? {
        target: navTarget(next.path),
        title: `Próxima tela: ${next.label}`,
        body: `Clique em “${next.label}” no menu para continuar o tutorial lá.`,
        clickThrough: true,
        goTo: { path: next.path, label: next.label },
      }
    : FINAL_STEP;
  return [...segment.steps, last];
}

/** "3 de 20": the step counted across every page of the tour. */
export function positionOf(segments: TourSegment[], run: TourRun) {
  let before = 0;
  let total = 0;
  segments.forEach((_, i) => {
    const n = stepsOf(segments, i).length;
    if (i < run.segment) before += n;
    total += n;
  });
  return { current: before + run.step + 1, total };
}

/**
 * What arriving at a page does to a running tour: its own page keeps it, the next page (the person
 * clicked the menu item of the last step) moves it there, any other page ends it.
 */
export function afterNavigation(segments: TourSegment[], run: TourRun, pathname: string): TourRun | 'stay' | 'end' {
  const at = segments.findIndex((s) => s.path === pathname);
  if (at === run.segment) return 'stay';
  if (at !== -1 && at === run.segment + 1) return { segment: at, step: 0 };
  return 'end';
}
