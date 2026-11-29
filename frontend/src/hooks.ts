import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export type Theme = "light" | "dark";

const THEME_KEY = "orbweaver-theme";

export const isJsdom = (): boolean =>
  typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");

/** Scroll behaviour that honours `prefers-reduced-motion`. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth";
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function initialTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  try {
    const stored = window.localStorage?.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // storage unavailable (private mode) — fall through
  }
  return "dark";
}

/**
 * Dark-first theme with a light option, persisted locally and mirrored on `<html data-theme>`.
 * A layout effect sets the attribute before any child's passive effect runs, so canvases that
 * read CSS variables in `useEffect` always see the new palette (no stale colours after a toggle).
 */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  useLayoutEffect(() => {
    if (typeof document !== "undefined") document.documentElement.dataset.theme = theme;
    try {
      window.localStorage?.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => (t === "light" ? "dark" : "light")), []);
  return [theme, toggle];
}

/**
 * `true` once the element has scrolled into view (fires once). In jsdom / without
 * IntersectionObserver everything counts as visible so content is never hidden.
 */
export function useInView<T extends Element>(threshold = 0.25): [(el: T | null) => void, boolean] {
  const [seen, setSeen] = useState<boolean>(
    () => typeof IntersectionObserver === "undefined" || isJsdom(),
  );
  const observer = useRef<IntersectionObserver | null>(null);
  const ref = useCallback(
    (el: T | null) => {
      observer.current?.disconnect();
      if (!el || seen || typeof IntersectionObserver === "undefined") return;
      observer.current = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setSeen(true);
            observer.current?.disconnect();
          }
        },
        { threshold },
      );
      observer.current.observe(el);
    },
    [seen, threshold],
  );
  useEffect(() => () => observer.current?.disconnect(), []);
  return [ref, seen];
}

/**
 * Calm display value: follows `value` at most once per `ms`, but updates immediately when
 * `resetKey` changes (e.g. the classification label), so a new state is never shown late.
 */
export function useThrottledValue<T>(value: T, ms: number, resetKey: unknown): T {
  const [shown, setShown] = useState<T>(value);
  const lastAt = useRef<number>(0);
  const lastKey = useRef<unknown>(resetKey);
  useEffect(() => {
    const now = Date.now();
    if (lastKey.current !== resetKey || now - lastAt.current >= ms) {
      lastKey.current = resetKey;
      lastAt.current = now;
      setShown(value);
      return;
    }
    const timer = setTimeout(
      () => {
        lastAt.current = Date.now();
        setShown(value);
      },
      ms - (now - lastAt.current),
    );
    return () => clearTimeout(timer);
  }, [value, ms, resetKey]);
  return shown;
}

/** Counts 0 → `target` over `durationMs` once `run` turns true (ease-out cubic). */
export function useCountUp(target: number, run: boolean, durationMs = 1400): number {
  const [value, setValue] = useState<number>(() =>
    isJsdom() || prefersReducedMotion() ? target : 0,
  );
  useEffect(() => {
    if (!run) return;
    if (isJsdom() || prefersReducedMotion() || typeof requestAnimationFrame === "undefined") {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setValue(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, run, durationMs]);
  return value;
}

/** Reads a CSS custom property from an element (canvas colours follow the active theme). */
export function cssVar(el: Element, name: string, fallback: string): string {
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  return v || fallback;
}
