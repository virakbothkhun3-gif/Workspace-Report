interface TelegramSafeAreaInset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface TelegramWebAppLike {
  ready?: () => void;
  expand?: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  viewportStableHeight?: number;
  viewportHeight?: number;
  safeAreaInset?: TelegramSafeAreaInset;
  contentSafeAreaInset?: TelegramSafeAreaInset;
  onEvent?: (eventType: string, handler: () => void) => void;
  offEvent?: (eventType: string, handler: () => void) => void;
  platform?: string;
  initData?: string;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppLike;
    };
  }
}

function getTelegramWebApp(): TelegramWebAppLike | null {
  if (typeof window === 'undefined') return null;
  const tg = window.Telegram?.WebApp;
  if (!tg) return null;
  // Ignore empty stub loaded in normal desktop/mobile browsers outside Telegram
  const hasTelegramContext =
    Boolean(tg.initData && tg.initData.length > 0) ||
    (typeof tg.platform === 'string' && tg.platform !== '' && tg.platform !== 'unknown');
  return hasTelegramContext ? tg : null;
}

function applyTelegramMetrics(tg: TelegramWebAppLike | null) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  if (!tg) {
    root.style.setProperty('--app-height', '100dvh');
    root.style.setProperty('--tg-safe-top', 'env(safe-area-inset-top, 0px)');
    root.style.setProperty('--tg-safe-bottom', 'env(safe-area-inset-bottom, 0px)');
    root.style.setProperty('--tg-safe-left', 'env(safe-area-inset-left, 0px)');
    root.style.setProperty('--tg-safe-right', 'env(safe-area-inset-right, 0px)');
    return;
  }

  root.dataset.telegramWebapp = 'true';

  const stableHeight = Number(tg.viewportStableHeight || tg.viewportHeight || 0);
  if (Number.isFinite(stableHeight) && stableHeight > 200) {
    root.style.setProperty('--app-height', `${Math.round(stableHeight)}px`);
  } else {
    root.style.setProperty('--app-height', '100dvh');
  }

  const safeTop = Math.max(0, Number(tg.safeAreaInset?.top || 0));
  const contentTop = Math.max(0, Number(tg.contentSafeAreaInset?.top || 0));
  const safeBottom = Math.max(0, Number(tg.safeAreaInset?.bottom || 0));
  const contentBottom = Math.max(0, Number(tg.contentSafeAreaInset?.bottom || 0));
  const safeLeft = Math.max(0, Number(tg.safeAreaInset?.left || 0));
  const safeRight = Math.max(0, Number(tg.safeAreaInset?.right || 0));

  const totalTop = Math.round(safeTop + contentTop);
  const totalBottom = Math.round(safeBottom + contentBottom);

  root.style.setProperty(
    '--tg-safe-top',
    totalTop > 0 ? `${totalTop}px` : 'env(safe-area-inset-top, 0px)'
  );
  root.style.setProperty(
    '--tg-safe-bottom',
    totalBottom > 0 ? `${totalBottom}px` : 'env(safe-area-inset-bottom, 0px)'
  );
  root.style.setProperty(
    '--tg-safe-left',
    safeLeft > 0 ? `${Math.round(safeLeft)}px` : 'env(safe-area-inset-left, 0px)'
  );
  root.style.setProperty(
    '--tg-safe-right',
    safeRight > 0 ? `${Math.round(safeRight)}px` : 'env(safe-area-inset-right, 0px)'
  );
}

export function syncTelegramThemeColors(isDark: boolean): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.setHeaderColor?.(isDark ? '#061822' : '#005D7B');
    tg.setBackgroundColor?.(isDark ? '#061822' : '#FFFFFF');
  } catch {
    // Ignore unsupported Telegram client versions
  }
}

export function initTelegramWebApp(isDark: boolean): () => void {
  let activeTg: TelegramWebAppLike | null = null;
  let bound = false;

  const handleMetricsChange = () => {
    applyTelegramMetrics(activeTg);
  };

  const setup = () => {
    const tg = getTelegramWebApp();
    if (!tg) {
      applyTelegramMetrics(null);
      return;
    }
    activeTg = tg;
    try {
      tg.ready?.();
      tg.expand?.();
      tg.disableVerticalSwipes?.();
    } catch {
      // Ignore unsupported Telegram client methods
    }
    applyTelegramMetrics(tg);
    syncTelegramThemeColors(isDark);

    if (!bound && typeof tg.onEvent === 'function') {
      bound = true;
      tg.onEvent('viewportChanged', handleMetricsChange);
      tg.onEvent('safeAreaChanged', handleMetricsChange);
      tg.onEvent('contentSafeAreaChanged', handleMetricsChange);
    }
  };

  setup();

  // Also bind when the async telegram-web-app.js script finishes loading
  const scriptEl = document.querySelector('script[src*="telegram-web-app.js"]');
  const handleScriptLoad = () => setup();
  if (scriptEl && !activeTg) {
    scriptEl.addEventListener('load', handleScriptLoad, { once: true });
  }

  return () => {
    if (scriptEl) {
      scriptEl.removeEventListener('load', handleScriptLoad);
    }
    if (bound && activeTg && typeof activeTg.offEvent === 'function') {
      activeTg.offEvent('viewportChanged', handleMetricsChange);
      activeTg.offEvent('safeAreaChanged', handleMetricsChange);
      activeTg.offEvent('contentSafeAreaChanged', handleMetricsChange);
    }
  };
}
