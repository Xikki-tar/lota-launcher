import { useEffect, useRef, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useBackend, apiGet, apiPost, invalidateCache } from "../lib/BackendContext";
import { useI18n } from "../lib/I18nContext";
import type { PageContext } from "../components/Layout";
import UpdateDialog from "../components/UpdateDialog";
import LoadingDots from "../components/LoadingDots";
import { checkForUpdate, isInAppUpdateMode, type UpdateCheckResult, type UpdateMode } from "../lib/update";
import styles from "./Settings.module.css";

const LANGUAGES = ["Українська", "Русский", "English"];
const IS_LINUX = navigator.userAgent.includes("Linux");

interface SettingsData {
  language?: string;
  java_path?: string;
  mem_min_mb?: number;
  mem_max_mb?: number;
  jvm_args?: string;
  auto_java_version?: boolean;
  disable_openal?: boolean;
  debug_mode?: boolean;
}

interface JavaCandidate {
  path: string;
  major: number | null;
}

let save_queue = Promise.resolve();

function memory_error(data: SettingsData) {
  const min = data.mem_min_mb ?? 1024;
  const max = data.mem_max_mb ?? 4096;
  if ([min, max].some(value => !Number.isInteger(value) || value < 256 || value > 65536)) return "settings_range";
  return min > max ? "settings_memory_warning" : "";
}

function LanguagePicker({ value, choose }: { value: string; choose: (language: string) => void }) {
  const { t } = useI18n();
  const selected = LANGUAGES.includes(value) ? value : "Русский";
  const [active, set_active] = useState<string | null>(null);
  const expanded = active !== null;

  function select_language(language: string) {
    set_active(null);
    if (language !== selected) choose(language);
  }

  function handle_key(event: React.KeyboardEvent<HTMLButtonElement>) {
    const index = LANGUAGES.indexOf(active ?? selected);
    switch (event.key) {
      case "ArrowDown": set_active(LANGUAGES[(index + 1) % LANGUAGES.length]); break;
      case "ArrowUp": set_active(LANGUAGES[(index + LANGUAGES.length - 1) % LANGUAGES.length]); break;
      case "Home": set_active(LANGUAGES[0]); break;
      case "End": set_active(LANGUAGES[LANGUAGES.length - 1]); break;
      case "Escape": set_active(null); break;
      case "Enter":
      case " ":
        if (active) select_language(active);
        else set_active(selected);
        break;
      default: return;
    }
    event.preventDefault();
  }

  return (
    <div className={styles.row}>
      <label id="language_label" htmlFor="language_picker">{t("settings_group_language", "Язык")}</label>
      <div className={styles.language}>
        <button id="language_picker" type="button" role="combobox" aria-expanded={expanded}
          aria-labelledby="language_label" aria-controls="language_options"
          aria-activedescendant={active ? "language_" + LANGUAGES.indexOf(active) : undefined}
          onClick={event => { event.currentTarget.focus(); set_active(expanded ? null : selected); }}
          onBlur={() => set_active(null)} onKeyDown={handle_key}>
          {selected}
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" /></svg>
        </button>
        <div id="language_options" role="listbox" aria-labelledby="language_label" hidden={!expanded}>
          {LANGUAGES.map((language, index) => (
            <div key={language} id={"language_" + index} role="option" aria-selected={language === selected}
              data-active={active === language || undefined}
              onMouseDown={event => event.preventDefault()} onMouseMove={() => set_active(language)}
              onClick={() => select_language(language)}>
              {language}
              {language === selected && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m2 8 4 4 8-8" /></svg>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Settings() {
  const port = useBackend();
  const { t, refresh: refreshI18n } = useI18n();
  const { home_scroll, onDebugModeChange } = useOutletContext<PageContext>();
  const [form, setForm] = useState<SettingsData>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const pending = useRef<SettingsData>({});
  const failed = useRef<SettingsData>({});
  const delay = useRef<number | undefined>(undefined);
  const revision = useRef(0);
  const [saveError, setSaveError] = useState("");
  const [javaInfo, setJavaInfo] = useState<{ path: string; major: number | null; found: boolean } | null>(null);
  const [javaList, setJavaList] = useState<JavaCandidate[]>([]);
  const [scanning, setScanning] = useState(false);
  const [params] = useSearchParams();
  const initial_section = params.get("section");
  const [section, set_section] = useState<"launcher" | "game" | "java">(
    initial_section === "java" || initial_section === "game" ? initial_section : "launcher"
  );
  const [load_failed, set_load_failed] = useState(false);

  const [appVersion, setAppVersion] = useState("");
  const [displayVersion, setDisplayVersion] = useState("");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMode, setUpdateMode] = useState<UpdateMode>(null);
  const [updateNote, setUpdateNote] = useState("");
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

  useEffect(() => {
    load();
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [port]);
  useEffect(() => { if (port) scanJava(false); }, [port]);
  useEffect(() => { getVersion().then(setAppVersion).catch(() => {}); }, []);
  useEffect(() => { invoke<string>("get_display_version").then(setDisplayVersion).catch(() => {}); }, []);

  // тихая проверка режима апдейта (и заодно наличия обновления для appimage) при заходе в настройки
  useEffect(() => {
    if (!appVersion) return;
    checkForUpdate(port, appVersion).then(info => {
      setUpdateMode(info.mode);
      if (isInAppUpdateMode(info.mode) && info.update_available && info.url) setUpdateInfo(info);
    }).catch(() => {});
  }, [port, appVersion]);

  async function handleCheckUpdate() {
    setCheckingUpdate(true);
    setUpdateNote("");
    try {
      const info = await checkForUpdate(port, appVersion);
      setUpdateMode(info.mode);
      if (!isInAppUpdateMode(info.mode)) return;
      if (info.update_available && info.url) {
        setUpdateInfo(info);
      } else {
        setUpdateNote(t("update_none_found", "Обновлений не найдено."));
      }
    } catch {
      setUpdateNote(t("error_conn_refused", "Ошибка соединения."));
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleRestartToUpdater() {
    setCheckingUpdate(true);
    setUpdateNote("");
    try {
      const play = await apiGet<{ state?: string }>(port, "/play/state", 0);
      if (play.state === "running" || play.state === "launched") {
        setUpdateNote(t("update_game_running", "Нельзя обновиться, пока игра запущена."));
        return;
      }
      if (!window.confirm(t("update_restart_confirm", "Перезапустить лаунчер для проверки обновлений?"))) {
        return;
      }
      await invoke("restart_to_updater");
    } catch {
      setUpdateNote(t("error_conn_refused", "Ошибка соединения."));
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function load() {
    if (!port) return;
    setLoading(true);
    set_load_failed(false);
    try {
      await save_queue;
      const data = await apiGet<SettingsData>(port, "/settings", 0);
      setForm(data);
    } catch { set_load_failed(true); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    const path = (form.java_path ?? "").trim();
    if (!path || !port) { setJavaInfo(null); return; }
    const timer = setTimeout(() => {
      apiGet<{ path: string; major: number | null; found: boolean }>(port, `/java/version?path=${encodeURIComponent(path)}`, 0)
        .then(info => setJavaInfo({ ...info, path }))
        .catch(() => setJavaInfo(null));
    }, 400);
    return () => clearTimeout(timer);
  }, [form.java_path, port]);

  function save() {
    window.clearTimeout(delay.current);
    const changes = pending.current;
    if (!Object.keys(changes).length) return;
    pending.current = {};
    const current = ++revision.current;
    setSaving(true);
    setSaveError("");
    save_queue = save_queue.then(async () => {
      const patch = { ...failed.current, ...changes };
      try {
        const result = await apiPost<{ ok: boolean }>(port, "/settings", patch);
        if (!result.ok) throw new Error("settings");
        failed.current = {};
        invalidateCache("/settings");
        if (typeof patch.debug_mode === "boolean") onDebugModeChange(patch.debug_mode);
        if (patch.language !== undefined) await refreshI18n();
      } catch {
        failed.current = patch;
        if (current === revision.current) setSaveError("settings_save_error");
      } finally {
        if (current === revision.current) setSaving(false);
      }
    });
  }

  function change(patch: SettingsData, defer = false) {
    const next = { ...form, ...patch };
    setForm(next);
    if ("mem_min_mb" in patch || "mem_max_mb" in patch) {
      delete pending.current.mem_min_mb;
      delete pending.current.mem_max_mb;
      if (memory_error(next)) return;
      patch = { mem_min_mb: next.mem_min_mb ?? 1024, mem_max_mb: next.mem_max_mb ?? 4096 };
    }
    Object.assign(pending.current, patch);
    window.clearTimeout(delay.current);
    if (defer) delay.current = window.setTimeout(save, 350);
    else save();
  }

  async function scanJava(pick: boolean) {
    setScanning(true);
    try {
      const res = await apiGet<{ candidates: JavaCandidate[] }>(port, "/java/scan", 0);
      const cands = res?.candidates ?? [];
      setJavaList(cands);
      const best = cands.find(c => c.major === 21) ?? cands[0];
      if (pick && best) chooseJava(best.path);
    } catch { /* ignore */ }
    finally { setScanning(false); }
  }

  async function handleBrowse() {
    const path = await open({ multiple: false, directory: false });
    if (typeof path === "string") chooseJava(path);
  }

  function chooseJava(path: string, defer = false) {
    change({ java_path: path, auto_java_version: false }, defer);
  }

  const warning = memory_error(form);
  const autoJava = form.auto_java_version ?? true;
  const javaPath = (form.java_path ?? "").trim();
  const javaVersionLabel = !javaPath || !javaInfo || javaInfo.path !== javaPath
    ? t("settings_java_version", "Версия: —")
    : javaInfo.found
      ? t("settings_java_version_value", "Версия: Java {major}").replace("{major}", String(javaInfo.major ?? "?"))
      : t("settings_java_not_found", "Версия: Java не найдена");

  const titles = {
    launcher: t("settings_launcher", "Лаунчер"),
    game: t("settings_game", "Игра"),
    java: t("settings_group_java", "Java"),
  };
  const icons = {
    launcher: "M0 1h16v14H0zM2 5v8h12V5zM2 2v1h1V2zM4 2v1h1V2zM6 6h2v1h2v1h2v2h-2v1H8v1H6z",
    game: "M6 0h4v1h2v1h2v1h2v10h-2v1h-2v1h-2v1H6v-1H4v-1H2v-1H0V3h2V2h2V1h2zM6 2v1H4v1h2v1h4V4h2V3h-2V2zM2 6v6h2v1h2v1h1V8H6V7H4V6zM14 6h-2v1h-2v1H9v6h1v-1h2v-1h2z",
    java: "M5 0h2v2H6v2H4V2h1zM9 0h2v2h-1v2H8V2h1zM1 5h14v1h1v4h-1v1h-3v1h-2v1H3v-1H2v-1H1zM3 7v3h1v1h5v-1h1V7zM12 7v2h2V7zM0 14h14v2H0z",
  };

  return (
    <div className={styles.settings}>
      <aside>
        <div className={styles.label}>{t("settings_title", "Настройки")}</div>
        {(["launcher", "game", "java"] as const).map(key => (
          <button key={key} aria-pressed={section === key}
            onClick={() => { save(); set_section(key); home_scroll.current?.scrollTo({ top: 0 }); }}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path fillRule="evenodd" d={icons[key]} /></svg>
            {titles[key]}
          </button>
        ))}
        <footer aria-live="polite">
          {saving && <div role="status">{t("settings_saving", "Сохраняю…")}</div>}
          {saveError && <>
            <div role="alert">{t(saveError, "Не удалось сохранить настройки.")}</div>
            <button onClick={() => { pending.current = { ...failed.current, ...pending.current }; save(); }}>
              {t("btn_retry", "Попробовать снова")}
            </button>
          </>}
        </footer>
      </aside>

      <div className={styles.content} ref={home_scroll}>
        <h1>{titles[section]}</h1>
        {loading ? <LoadingDots /> : load_failed ? (
          <div className={styles.row}>
            <span role="alert">{t("error_conn_refused", "Ошибка соединения.")}</span>
            <button onClick={load}>{t("btn_retry", "Попробовать снова")}</button>
          </div>
        ) : (
          <fieldset onBlur={save}>
            {section === "launcher" && (
              <>
                <LanguagePicker value={form.language ?? "Русский"} choose={language => change({ language })} />
                <div className={styles.row} title={t("settings_themes_text")}>
                  {t("btn_themes", "Темы")}
                  <small>{t("settings_soon", "Скоро")}</small>
                </div>
                <label className={styles.row}>
                  <span>{t("settings_debug", "Режим отладки")}<small>{t("settings_logs", "Показывать консоль логов")}</small></span>
                  <input type="checkbox" role="switch" checked={form.debug_mode === true}
                    onChange={event => change({ debug_mode: event.target.checked })} />
                </label>
                <div className={styles.row}>
                  <span>{t("settings_group_updates", "Обновления")}
                    <small>{t("update_current_version", "Текущая версия:")} {displayVersion || appVersion || "—"}</small>
                  </span>
                  {(isInAppUpdateMode(updateMode) || updateMode === "external") && (
                    <button disabled={checkingUpdate} onClick={updateMode === "external" ? handleRestartToUpdater : handleCheckUpdate}>
                      {checkingUpdate ? t("update_checking", "Проверяю...") : t("update_btn_check", "Проверить обновления")}
                    </button>
                  )}
                </div>
                {updateNote && <small role="status">{updateNote}</small>}
              </>
            )}
            {section === "game" && (
              <>
                <div className={styles.group}>
                  {t("settings_memory", "Оперативная память")}
                  <div className={styles.memory}>
                    {(["mem_min_mb", "mem_max_mb"] as const).map(key => (
                      <label key={key}>
                        <small>{key === "mem_min_mb" ? t("settings_min_mem", "Минимальный объём (MB)") : t("settings_max_mem", "Максимальный объём (MB)")}</small>
                        <input type="number" min={256} max={65536} step={256} aria-invalid={!!warning}
                          value={form[key] === 0 ? "" : form[key] ?? (key === "mem_min_mb" ? 1024 : 4096)}
                          onChange={event => change({ [key]: Number(event.target.value) }, true)} />
                      </label>
                    ))}
                  </div>
                  {warning && <small role="alert">{warning === "settings_range"
                    ? t(warning, "Укажи от 256 до 65 536 МБ целыми числами.")
                    : t(warning, "Минимальный объём не может быть больше максимального.")}</small>}
                </div>
                <label className={styles.group}>
                  {t("settings_jvm_args", "Аргументы JVM")}
                  <input type="text" placeholder="-XX:+UseG1GC -Dfile.encoding=UTF-8" value={form.jvm_args ?? ""}
                    onChange={event => change({ jvm_args: event.target.value }, true)} />
                </label>
                {IS_LINUX && (
                  <label className={styles.row}>
                    {t("settings_disable_openal", "Использовать системный OpenAL")}
                    <input type="checkbox" role="switch" checked={form.disable_openal ?? false}
                      onChange={event => change({ disable_openal: event.target.checked })} />
                  </label>
                )}
              </>
            )}
            {section === "java" && (
              <>
                <label className={styles.row}>
                  {t("settings_auto_java", "Автоматически (лаунчер сам скачает GraalVM 21)")}
                  <input type="checkbox" role="switch" checked={autoJava}
                    onChange={event => change({ auto_java_version: event.target.checked })} />
                </label>
                <div className={styles.group}>
                  <label htmlFor="java_path">{t("settings_path", "Путь к Java")}</label>
                  <div className={styles.path}>
                    <input id="java_path" type="text" placeholder={t("settings_java_path_placeholder", "Путь к Java")}
                      value={form.java_path ?? ""} onChange={event => chooseJava(event.target.value, true)} />
                    <button onClick={handleBrowse}>{t("btn_browse", "Обзор")}</button>
                  </div>
                  <small>{javaPath && javaVersionLabel + " · "}{t("settings_java_recommended", "Рекомендуемая версия: Java 21")}</small>
                </div>
                <div className={styles.listHeader}>
                  {t("settings_installed", "Найденные установки")}
                  <button disabled={scanning} onClick={() => scanJava(true)}>
                    {scanning ? t("settings_searching", "Ищу Java…") : t("btn_auto_detect", "Найти Java")}
                  </button>
                </div>
                {javaList.length === 0 && !scanning && <small>{t("settings_no_java", "Установки Java не найдены")}</small>}
                {javaList.map(candidate => (
                  <button key={candidate.path} className={styles.candidate}
                    aria-pressed={!autoJava && javaPath === candidate.path} onClick={() => chooseJava(candidate.path)}>
                    <span>Java {candidate.major ?? "?"}</span>
                    <small title={candidate.path}>{candidate.path}</small>
                  </button>
                ))}
              </>
            )}
          </fieldset>
        )}
      </div>
      {updateInfo && <UpdateDialog port={port} info={updateInfo} onClose={() => setUpdateInfo(null)} />}
    </div>
  );
}
