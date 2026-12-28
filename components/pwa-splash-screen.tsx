
"use client";

import { useEffect, useState } from "react";

export default function PwaSplashScreen() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const hide = () => setVisible(false);

    if (document.readyState === "complete") {
      hide();
    } else {
      window.addEventListener("load", hide, { once: true });
    }

    const fallback = window.setTimeout(hide, 5000);

    return () => {
      window.removeEventListener("load", hide);
      window.clearTimeout(fallback);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        display: "grid",
        placeItems: "center",
        background: "#FFFFFF",
      }}
      aria-label="Memuat ERP Sistem"
    >
      <img
        src="/icons/icon-512.png"
        alt="ESA CELL"
        style={{
          width: 112,
          height: 112,
          objectFit: "contain",
        }}
      />
    </div>
  );
}
