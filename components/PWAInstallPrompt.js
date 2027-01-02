'use client';

import { useEffect, useState } from 'react';

export default function PWAInstallPrompt() {
  const [installEvent, setInstallEvent] = useState(null);
  const [showIOSHelp, setShowIOSHelp] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (event) => {
      event.preventDefault();
      setInstallEvent(event);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) setInstalled(true);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  };

  if (installed) return null;

  return (
    <>
      {(installEvent || /iPhone|iPad|iPod/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : '')) && (
        <div className="fixed bottom-4 left-3 right-3 z-[90] mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-blue-200 bg-white p-3 shadow-xl">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-brand-blue">Install SBA on your phone</p>
            <p className="text-xs text-slate-500">Open learning faster and keep recently visited pages available.</p>
          </div>
          {installEvent ? (
            <button onClick={install} className="rounded-full bg-brand-blue px-4 py-2 text-xs font-bold text-white">Install</button>
          ) : (
            <button onClick={() => setShowIOSHelp(true)} className="rounded-full bg-brand-blue px-4 py-2 text-xs font-bold text-white">How to add</button>
          )}
          <button aria-label="Dismiss install prompt" onClick={() => { setInstallEvent(null); setShowIOSHelp(false); }} className="px-1 text-lg text-slate-400">×</button>
        </div>
      )}
      {showIOSHelp && (
        <div role="dialog" aria-modal="true" aria-label="Add SBA to Home Screen" className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6">
            <h2 className="text-lg font-extrabold text-brand-blue">Add SBA to your Home Screen</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
              <li>Open this page in Safari.</li>
              <li>Tap the Share button.</li>
              <li>Choose “Add to Home Screen”, then tap Add.</li>
            </ol>
            <button onClick={() => setShowIOSHelp(false)} className="mt-5 w-full rounded-full bg-brand-blue px-4 py-3 font-bold text-white">Got it</button>
          </div>
        </div>
      )}
    </>
  );
}
