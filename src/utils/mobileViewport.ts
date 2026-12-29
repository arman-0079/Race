type OrientationWithLock = ScreenOrientation & {
  lock?: (orientation: 'landscape' | 'landscape-primary' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
};

type DocumentWithWebkitFS = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type ElementWithWebkitFS = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touchSmall =
    typeof navigator !== 'undefined' &&
    navigator.maxTouchPoints > 0 &&
    Math.min(window.innerWidth, window.innerHeight) <= 920;
  return uaMobile || coarse || touchSmall;
}

export function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.visualViewport?.width ?? window.innerWidth;
  const h = window.visualViewport?.height ?? window.innerHeight;
  return h > w * 1.02;
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as DocumentWithWebkitFS;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as ElementWithWebkitFS;
  return Boolean(el.requestFullscreen || el.webkitRequestFullscreen);
}

/**
 * Safely requests fullscreen and attempts to lock screen orientation to landscape.
 * Must be called inside a user gesture handler; iOS Safari and desktop browsers may
 * silently reject orientation.lock(), which is safely ignored.
 */
export async function enterFullscreenAndLandscape(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  let entered = isFullscreenActive();

  if (!entered) {
    const el = document.documentElement as ElementWithWebkitFS;
    try {
      if (typeof el.requestFullscreen === 'function') {
        try {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await el.requestFullscreen();
        }
        entered = true;
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
        entered = true;
      }
    } catch {
      // Browser denied fullscreen or requires a different gesture
    }
  }

  try {
    const orient = window.screen?.orientation as OrientationWithLock | undefined;
    if (orient && typeof orient.lock === 'function') {
      await orient.lock('landscape');
    }
  } catch {
    // Expected on iOS Safari and non-fullscreen desktop browsers
  }

  return entered || isFullscreenActive();
}

export async function exitFullscreenMode(): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    const orient = window.screen?.orientation as OrientationWithLock | undefined;
    if (orient && typeof orient.unlock === 'function') {
      orient.unlock();
    }
  } catch {
    // ignore
  }

  const doc = document as DocumentWithWebkitFS;
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // ignore
  }
}

export async function toggleFullscreenLandscape(): Promise<boolean> {
  if (isFullscreenActive()) {
    await exitFullscreenMode();
    return false;
  }
  return enterFullscreenAndLandscape();
}
