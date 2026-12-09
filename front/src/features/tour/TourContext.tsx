import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { useAuth } from '@/context/AuthContext';

import { TOURS } from './steps';
import { afterNavigation, positionOf, SKIP_HINT, stepsOf, type TourRun } from './tour';
import { TourSpotlight } from './TourSpotlight';
import { TourWelcome } from './TourWelcome';

interface TourState {
  /** Key of the tour segment on screen (e.g. 'activities'), while the tour runs on this page. */
  activeSegment: string | null;
  /** "Ver tutorial": asks whether to run the tour again. */
  openReplay: () => void;
}

const TourContext = createContext<TourState | null>(null);

/**
 * The guided tour of the signed-in role (one place for the whole app). It opens by itself once per
 * account (the server keeps "already seen"), runs page by page, and comes back only through
 * "Ver tutorial". Each page only reads `activeSegment`; the highlight and the balloon are drawn here.
 */
export function TourProvider({ children }: { children: ReactNode }) {
  const { user, markTutorialSeen } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const segments = useMemo(
    () =>
      user
        ? TOURS[user.role].map((s) => ({ ...s, steps: s.steps.filter((st) => !st.superAdminOnly || user.superAdmin) }))
        : [],
    [user],
  );

  const [welcome, setWelcome] = useState<'auto' | 'manual' | null>(null);
  const [run, setRun] = useState<TourRun | null>(null);
  const [hint, setHint] = useState(false);
  // Opened by itself in this visit already (a re-render or StrictMode must not open it twice).
  const autoOpened = useRef(false);
  // A page the tour itself is moving to: until it is on screen, the old page does not end the tour.
  const pendingPath = useRef<string | null>(null);

  useEffect(() => {
    if (!user || user.tutorialSeen || user.mustChangePassword || autoOpened.current) return;
    autoOpened.current = true;
    setWelcome('auto');
  }, [user]);

  const moveTo = useCallback(
    (next: TourRun) => {
      const path = segments[next.segment]?.path;
      setRun(next);
      if (path && path !== pathname) {
        pendingPath.current = path;
        navigate(path);
      }
    },
    [segments, pathname, navigate],
  );

  // Leaving the tour's page ends it (as skipping); the menu item of the last step moves it on.
  useEffect(() => {
    if (!run) return;
    if (pendingPath.current) {
      if (pathname !== pendingPath.current) return;
      pendingPath.current = null;
    }
    const after = afterNavigation(segments, run, pathname);
    if (after === 'stay') return;
    if (after === 'end') {
      setRun(null);
      setHint(true);
    } else setRun(after);
  }, [pathname, run, segments]);

  const start = () => {
    if (welcome === 'auto') markTutorialSeen();
    setWelcome(null);
    setHint(false);
    moveTo({ segment: 0, step: 0 });
  };

  const skipWelcome = () => {
    // Skipping the first time also counts as seen; skipping a replay changes nothing stored.
    if (welcome === 'auto') markTutorialSeen();
    setWelcome(null);
    setHint(true);
  };

  const skip = () => {
    setRun(null);
    setHint(true);
  };

  const openReplay = useCallback(() => {
    pendingPath.current = null;
    setRun(null);
    setHint(false);
    setWelcome('manual');
  }, []);

  const steps = run ? stepsOf(segments, run.segment) : [];
  const step = run ? steps[run.step] : undefined;
  // The tour's page is on screen (while the tour moves to another page, it is not yet).
  const onPage = !!run && segments[run.segment]?.path === pathname;

  const next = () => {
    if (!run || !step) return;
    if (step.goTo) moveTo({ segment: run.segment + 1, step: 0 });
    else if (run.step < steps.length - 1) setRun({ ...run, step: run.step + 1 });
    else setRun(null);
  };

  const back = () => {
    if (!run) return;
    if (run.step > 0) setRun({ ...run, step: run.step - 1 });
    else if (run.segment > 0) moveTo({ segment: run.segment - 1, step: stepsOf(segments, run.segment - 1).length - 1 });
  };

  const activeSegment = onPage && run ? (segments[run.segment]?.key ?? null) : null;
  const value = useMemo(() => ({ activeSegment, openReplay }), [activeSegment, openReplay]);
  const position = run ? positionOf(segments, run) : null;
  const isLast = !!run && run.segment === segments.length - 1 && run.step === steps.length - 1;

  return (
    <TourContext.Provider value={value}>
      {children}
      <TourWelcome mode={welcome} onStart={start} onSkip={skipWelcome} />
      {onPage && step && position && (
        <TourSpotlight
          key={`${run?.segment}-${run?.step}`}
          step={step}
          position={position}
          nextLabel={step.goTo ? `Ir para ${step.goTo.label}` : isLast ? 'Concluir' : 'Próximo'}
          onNext={next}
          onBack={position.current > 1 ? back : undefined}
          onSkip={skip}
        />
      )}
      {hint && !run && !welcome && <TourSpotlight key="hint" step={SKIP_HINT} nextLabel="Entendi" onNext={() => setHint(false)} onSkip={() => setHint(false)} />}
    </TourContext.Provider>
  );
}

/** The tour around this page (null outside the signed-in area). */
export function useTour(): TourState | null {
  return useContext(TourContext);
}
