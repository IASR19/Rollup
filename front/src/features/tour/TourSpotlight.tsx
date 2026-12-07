import { Box, Button, IconButton, Portal } from '@mui/material';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';

import { tokens } from '@/theme/tokens';

import type { TourStep } from './tour';

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 6;
const GAP = 12;
const MARGIN = 12;
const WIDTH = 360;
// A target that is not on screen yet (the page is still loading) gets this long before the balloon
// falls back to the middle of the screen.
const GRACE_MS = 700;
const Z = 1350;
const SHADE = 'rgba(8, 18, 30, .62)';

/** The first visible element with this data-tour name (the same name may exist hidden, e.g. in the closed phone menu). */
function findTarget(name: string | undefined): HTMLElement | null {
  if (!name) return null;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(name)}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/** The target's box on screen (padded, clipped to the window). */
function holeOf(el: HTMLElement): Rect {
  const r = el.getBoundingClientRect();
  const top = Math.max(r.top - PAD, 0);
  const left = Math.max(r.left - PAD, 0);
  const bottom = Math.min(r.bottom + PAD, window.innerHeight);
  const right = Math.min(r.right + PAD, window.innerWidth);
  return { top, left, width: Math.max(right - left, 0), height: Math.max(bottom - top, 0) };
}

const same = (a: Rect | null, b: Rect | null) =>
  a === b ||
  (!!a &&
    !!b &&
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height));

/** Where the balloon goes: below, above, right or left of the hole, else at the bottom of the window. */
function placeBalloon(hole: Rect | null, w: number, h: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampX = (x: number) => Math.min(Math.max(x, MARGIN), vw - w - MARGIN);
  const clampY = (y: number) => Math.min(Math.max(y, MARGIN), vh - h - MARGIN);
  if (!hole) return { top: clampY((vh - h) / 2), left: clampX((vw - w) / 2) };
  const centerX = clampX(hole.left + hole.width / 2 - w / 2);
  if (hole.top + hole.height + GAP + h <= vh - MARGIN) return { top: hole.top + hole.height + GAP, left: centerX };
  if (hole.top - GAP - h >= MARGIN) return { top: hole.top - GAP - h, left: centerX };
  if (hole.left + hole.width + GAP + w <= vw - MARGIN) return { top: clampY(hole.top), left: hole.left + hole.width + GAP };
  if (hole.left - GAP - w >= MARGIN) return { top: clampY(hole.top), left: hole.left - GAP - w };
  return { top: vh - h - MARGIN, left: centerX };
}

/**
 * One step of the guided tour: the screen is shaded except around the target, and a balloon
 * explains it. Clicks outside the balloon are blocked; the target itself only takes clicks when the
 * step allows it (the menu item that leads to the next page). Esc skips the tour.
 */
export function TourSpotlight({
  step,
  position,
  nextLabel,
  onNext,
  onBack,
  onSkip,
}: {
  step: TourStep;
  position?: { current: number; total: number };
  nextLabel: string;
  onNext: () => void;
  onBack?: () => void;
  onSkip: () => void;
}) {
  const [hole, setHole] = useState<Rect | null>(null);
  const [graceOver, setGraceOver] = useState(!step.target);
  const [size, setSize] = useState({ w: WIDTH, h: 180 });
  const balloon = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  // The shade and a centered balloon follow the window size.
  const [, onResize] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Follows the target every frame: it may load late, move on scroll or change size.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const el = findTarget(step.target);
      if (el && !scrolled.current) {
        scrolled.current = true;
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      const next = el ? holeOf(el) : null;
      setHole((cur) => (same(cur, next) ? cur : next));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const timer = window.setTimeout(() => setGraceOver(true), GRACE_MS);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [step.target]);

  const waiting = !!step.target && !hole && !graceOver;

  // The balloon's real size decides where it fits.
  useLayoutEffect(() => {
    const el = balloon.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
  }, [step, waiting, hole]);

  // Keyboard: Esc skips; the focus goes to the balloon when it shows up and stays there (or on the
  // clickable target).
  const skipRef = useRef(onSkip);
  useEffect(() => {
    skipRef.current = onSkip;
  });
  useEffect(() => {
    if (waiting) return;
    balloon.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        skipRef.current();
      }
    };
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Node | null;
      if (!t || balloon.current?.contains(t)) return;
      if (step.clickThrough && findTarget(step.target)?.contains(t)) return;
      balloon.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
    };
  }, [waiting, step.clickThrough, step.target]);

  const vw = typeof window === 'undefined' ? 0 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 0 : window.innerHeight;
  const place = placeBalloon(hole, size.w, size.h);
  const shade = { position: 'fixed', background: SHADE, zIndex: Z } as const;

  return (
    <Portal>
      {hole ? (
        <>
          <Box aria-hidden sx={{ ...shade, top: 0, left: 0, width: vw, height: hole.top }} />
          <Box aria-hidden sx={{ ...shade, top: hole.top + hole.height, left: 0, width: vw, height: Math.max(vh - hole.top - hole.height, 0) }} />
          <Box aria-hidden sx={{ ...shade, top: hole.top, left: 0, width: hole.left, height: hole.height }} />
          <Box aria-hidden sx={{ ...shade, top: hole.top, left: hole.left + hole.width, width: Math.max(vw - hole.left - hole.width, 0), height: hole.height }} />
          <Box
            aria-hidden
            sx={{
              position: 'fixed',
              ...hole,
              zIndex: Z,
              borderRadius: `${tokens.radius}px`,
              boxShadow: `0 0 0 2px ${tokens.accent}`,
              // The step decides whether the highlighted element can be used.
              pointerEvents: step.clickThrough ? 'none' : 'auto',
            }}
          />
        </>
      ) : (
        <Box aria-hidden sx={{ ...shade, inset: 0 }} />
      )}

      {!waiting && (
        <Box
          ref={balloon}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-title"
          aria-describedby="tour-body"
          tabIndex={-1}
          sx={{
            position: 'fixed',
            top: place.top,
            left: place.left,
            width: `min(${WIDTH}px, calc(100vw - ${2 * MARGIN}px))`,
            zIndex: Z + 1,
            background: tokens.white,
            color: tokens.ink,
            border: `1px solid ${tokens.line}`,
            borderTop: `3px solid ${tokens.accent}`,
            borderRadius: `${tokens.radius}px`,
            boxShadow: `0 12px 32px ${tokens.dialogShadow}`,
            p: 2.25,
            outline: 'none',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
            <Box>
              {position && (
                <Box sx={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: tokens.muted, fontVariantNumeric: 'tabular-nums' }}>
                  {position.current} de {position.total}
                </Box>
              )}
              <Box id="tour-title" component="h2" sx={{ m: 0, mt: 0.25, fontFamily: tokens.fontDisplay, fontSize: 17, fontWeight: 800, letterSpacing: '-0.01em' }}>
                {step.title}
              </Box>
            </Box>
            <IconButton aria-label="Fechar o tutorial" size="small" onClick={onSkip} sx={{ mt: -0.5, mr: -0.75 }}>
              <X size={16} />
            </IconButton>
          </Box>
          <Box id="tour-body" sx={{ mt: 1, fontSize: 14, lineHeight: 1.5, color: tokens.label }}>
            {step.body}
          </Box>
          <Box sx={{ mt: 2, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            {position && (
              <Button variant="link" size="small" onClick={onSkip}>
                Pular
              </Button>
            )}
            <Box sx={{ flex: 1 }} />
            {onBack && (
              <Button variant="outline" size="small" onClick={onBack}>
                Voltar
              </Button>
            )}
            <Button variant="cta" size="small" onClick={onNext}>
              {nextLabel}
            </Button>
          </Box>
        </Box>
      )}
    </Portal>
  );
}
