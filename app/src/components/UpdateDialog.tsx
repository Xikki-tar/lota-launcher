import { useEffect, useId, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "../lib/I18nContext";
import { pollUpdateTask, startUpdateInstall, type UpdateCheckResult } from "../lib/update";
import { trackTask } from "../lib/progressStore";
import DownloadProgress from "./DownloadProgress";
import { langCode } from "../lib/localized";
import styles from "./UpdateDialog.module.css";

interface UpdateDialogProps {
  port: number | null;
  info: UpdateCheckResult;
  onClose: () => void;
}

type Phase = "confirm" | "installing" | "error";

export default function UpdateDialog({ port, info, onClose }: UpdateDialogProps) {
  const { t, language } = useI18n();
  const dialog_id = useId();
  const [attempt, set_attempt] = useState(0);
  const [phase, setPhase] = useState<Phase>("confirm");
  const [error, setError] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  const version = info.version?.replace(/^v/i, "");
  const size = info.size && info.size > 0
    ? new Intl.NumberFormat(langCode(language), { style: "unit", unit: "megabyte", maximumFractionDigits: 1 }).format(info.size / 1000000)
    : null;

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  function handleInstall() {
    const url = info.url;
    if (!url || phase === "installing") return;
    setPhase("installing");
    setError("");

    let taskId: string | null = null;
    let startAttempts = 0;
    set_attempt(attempt + 1);
    trackTask(dialog_id + "-" + (attempt + 1), async () => {
      if (!taskId) {
        startAttempts++;
        try {
          const res = await startUpdateInstall(port, {
            url,
            sha256: info.sha256,
            size: info.size,
            version: info.version,
          });
          if (res.ok && res.task_id) { taskId = res.task_id; return { started: true }; }
        } catch { /* ignore */ }
        if (startAttempts >= 5) return { state: "error", error: "start_failed" };
        return {};
      }
      return await pollUpdateTask(port, taskId);
    }, {
      onDone: async res => {
        const path = (res.result as { relaunch_path?: string } | null)?.relaunch_path;
        try {
          if (!path) throw new Error("missing_path");
          await invoke("apply_update", { path });
        } catch {
          setPhase("error");
          setError(t("update_install_failed", "Не удалось запустить обновление."));
        }
      },
      onError: err => {
        setPhase("error");
        setError(err && err !== "start_failed" ? err : t("update_install_failed", "Не удалось запустить обновление."));
      },
    });
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="update_title"
      onCancel={event => { event.preventDefault(); if (phase !== "installing") onClose(); }}
      onClick={event => { if (phase !== "installing" && event.target === event.currentTarget) onClose(); }}>
      <section>
        <header>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M7 0h2v7h2V5h2v3h-2v2H9v2H7v-2H5V8H3V5h2v2h2zM1 11h2v3h10v-3h2v5H1z" />
          </svg>
          <h2 id="update_title">{t("update_dialog_title", "Обновление лаунчера")}</h2>
        </header>
        {(version || size) && (
          <div className={styles.release}>
            {version && <strong>v{version}</strong>}
            {size && <span>{size}</span>}
          </div>
        )}
        {phase === "installing" ? (
          <>
            <p role="status">{t("update_installing", "Скачиваю и устанавливаю обновление...")}</p>
            <DownloadProgress id={dialog_id + "-" + attempt} />
          </>
        ) : (
          <>
            {phase === "error"
              ? <p role="alert">{error}</p>
              : <p>{t("update_prompt", "После установки лаунчер перезапустится.")}</p>}
            <footer>
              <button onClick={onClose}>
                {phase === "error" ? t("btn_close", "Закрыть") : t("update_btn_later", "Позже")}
              </button>
              <button className={styles.primary} onClick={handleInstall}>
                {phase === "error" ? t("btn_retry", "Попробовать снова") : t("update_btn_install", "Обновить")}
              </button>
            </footer>
          </>
        )}
      </section>
    </dialog>
  );
}
