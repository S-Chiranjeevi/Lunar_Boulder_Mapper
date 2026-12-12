import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

declare global {
  interface Window {
    __moonsafeDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isWebKit = /WebKit/.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isWebKit && !isOtherIosBrowser;
}

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    typeof window !== 'undefined' ? (window.__moonsafeDeferredInstallPrompt ?? null) : null,
  );
  const [visible, setVisible] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [iosHint, setIosHint] = useState(false);

  useEffect(() => {
    if (isStandaloneMode()) return;

    if (window.__moonsafeDeferredInstallPrompt) {
      setDeferredPrompt(window.__moonsafeDeferredInstallPrompt);
      setVisible(true);
    } else if (isIosSafari()) {
      setIosHint(true);
      setVisible(true);
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      window.__moonsafeDeferredInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
      setIosHint(false);
      setVisible(true);
    };

    const onAppInstalled = () => {
      window.__moonsafeDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      setVisible(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  if (!visible || isStandaloneMode()) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        window.__moonsafeDeferredInstallPrompt = null;
        setDeferredPrompt(null);
      }
      setVisible(false);
    } finally {
      setInstalling(false);
    }
  }

  function handleCancel() {
    setVisible(false);
  }

  return (
    <div
      className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 left-4 sm:left-auto sm:w-96 z-50 rounded-lg border border-sky-400/40 bg-[#081122]/95 backdrop-blur-md p-4 shadow-2xl text-slate-100"
      role="dialog"
      aria-labelledby="pwa-install-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/icons/icon-192.png"
            alt="MoonSafe icon"
            className="w-10 h-10 rounded-lg border border-slate-700 bg-[#050b16] shrink-0"
          />
          <div className="min-w-0">
            <h2 id="pwa-install-title" className="text-sm font-semibold text-white">
              Install MoonSafe App
            </h2>
            <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
              {iosHint
                ? 'Install on your home screen for fullscreen lunar screening and camera capture.'
                : 'Install MoonSafe on your device for instant launch and standalone camera access.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCancel}
          className="text-slate-400 hover:text-white p-1 cursor-pointer shrink-0"
          aria-label="Cancel app install"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {iosHint ? (
        <div className="mt-3 rounded border border-slate-700/80 bg-[#050b16] px-3 py-2 text-xs text-slate-300 flex items-center gap-2">
          <Share className="w-5 h-5 text-sky-400 shrink-0" />
          <span>
            Tap <strong>Share</strong> in Safari, then choose <strong>Add to Home Screen</strong>.
          </span>
        </div>
      ) : null}

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleCancel}
          className="ms-btn-secondary text-xs py-1.5 px-3"
        >
          Cancel
        </button>
        {!iosHint && (
          <button
            type="button"
            onClick={() => void handleInstall()}
            disabled={!deferredPrompt || installing}
            className="ms-btn-primary text-xs py-1.5 px-3.5"
          >
            <Download className="w-4 h-4" />
            <span>{installing ? 'Installing…' : 'Install'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
