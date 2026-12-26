import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "../lib/I18nContext";
import { win } from "../lib/tauri";
import styles from "./TitleBar.module.css";

const appWin = getCurrentWindow();
const IS_MAC = navigator.userAgent.includes("Mac");

interface Props {
  title?: string;
  version?: string;
}

export default function TitleBar({ title = "Lota Launcher", version }: Props) {
  const { t } = useI18n();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    appWin.isMaximized().then(setMaximized).catch(() => {});
    const unlisten = appWin.onResized(() => {
      appWin.isMaximized().then(setMaximized).catch(() => {});
    });
    return () => { unlisten.then(fn => fn()).catch(() => {}); };
  }, []);

  return (
    <div className={`${styles.bar} ${IS_MAC ? styles.mac : ""}`} data-tauri-drag-region>

      <div className={styles.left} data-tauri-drag-region>
        <div className={styles.logoWrap}>
          <img src="/logo.png" className={styles.logo} alt="" draggable={false} />
        </div>

        <span className={styles.title} data-tauri-drag-region>{title}</span>
        {version && <span className={styles.version} data-tauri-drag-region>{version}</span>}
      </div>

      {!IS_MAC && (
        <div className={styles.controls}>
          <button className={styles.btn} aria-label={t("window_minimize", "Свернуть")} onClick={() => win.minimize()}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 11h12" /></svg>
          </button>
          <button className={styles.btn} onClick={() => win.toggleMaximize()}
            aria-label={maximized ? t("window_restore", "Восстановить") : t("window_maximize", "Развернуть")}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d={maximized ? "M3 6h7v7H3z M6 4V3h7v7h-1" : "M3 3h10v10H3z"} />
            </svg>
          </button>
          <button className={`${styles.btn} ${styles.close}`} aria-label={t("btn_close", "Закрыть")} onClick={() => win.close()}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 3 10 10M13 3 3 13" /></svg>
          </button>
        </div>
      )}

    </div>
  );
}
