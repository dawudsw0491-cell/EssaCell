"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isIosDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export default function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    setIos(isIosDevice());
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setInstalled(standalone);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setHelpOpen(false);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (installed) return;
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      setInstallPrompt(null);
      return;
    }
    setHelpOpen(true);
  }

  if (installed) return null;

  return (
    <>
      <button type="button" className="pwa-install-button" onClick={() => void install()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3" /></svg>
        <span>Unduh Aplikasi</span>
      </button>
      {helpOpen && (
        <div className="pwa-install-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setHelpOpen(false);
        }}>
          <section className="pwa-install-dialog" role="dialog" aria-modal="true" aria-labelledby="pwa-install-title">
            <button type="button" className="pwa-install-close" aria-label="Tutup" onClick={() => setHelpOpen(false)}>×</button>
            <h2 id="pwa-install-title">Pasang ERP Sistem</h2>
            {ios ? (
              <ol>
                <li>Buka halaman ini melalui Safari.</li>
                <li>Tekan tombol <strong>Bagikan</strong> pada bilah Safari.</li>
                <li>Pilih <strong>Tambahkan ke Layar Utama</strong>, lalu tekan <strong>Tambah</strong>.</li>
              </ol>
            ) : (
              <ol>
                <li>Buka menu browser (ikon tiga titik).</li>
                <li>Pilih <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.</li>
                <li>Ikuti konfirmasi pemasangan.</li>
              </ol>
            )}
            <p>Jika pilihan pemasangan belum muncul, buka situs melalui browser yang mendukung pemasangan aplikasi.</p>
          </section>
        </div>
      )}
    </>
  );
}
