import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useBackend, apiGet, apiPost, apiDelete, invalidateCache } from "../lib/BackendContext";
import { useI18n } from "../lib/I18nContext";
import styles from "./Login.module.css";

interface ApiResp {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
}

function extractStatus(data: Record<string, unknown>): string {
  const nested = data.data;
  const merged = typeof nested === "object" && nested !== null
    ? { ...data, ...nested as Record<string, unknown> }
    : data;
  for (const key of ["status", "state", "registration_status", "telegram_status"]) {
    const v = String(merged[key] ?? "").trim().toLowerCase();
    if (v) return v;
  }
  for (const key of ["verified", "confirmed", "telegram_verified", "is_verified"]) {
    if (merged[key] === true) return "verified";
  }
  if (merged.completed === true) return "completed";
  return "";
}

function normalizeTelegramUrl(url: string): string {
  return url.replace("LotaTest_bot", "LotaManagerBot");
}

type RegStep = "choice" | "waiting" | "complete";

interface RegistrationProps {
  port: number | null;
  onClose: () => void;
  onSuccess: () => void;
}

function Registration({ port, onClose, onSuccess }: RegistrationProps) {
  const { t } = useI18n();
  const [step, setStep] = useState<RegStep>("choice");
  const [linkToken, setLinkToken] = useState("");
  const [telegramUrl, setTelegramUrl] = useState("");
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [restoring, set_restoring] = useState(true);
  const [copied, set_copied] = useState(false);
  const [manual_link, set_manual_link] = useState(false);

  useEffect(() => {
    let active = true;
    apiGet<{ link_token?: string; telegram_url?: string }>(port, "/register/link", 0)
      .then(saved => {
        if (active && saved?.link_token && saved.telegram_url) {
          setLinkToken(saved.link_token);
          setTelegramUrl(normalizeTelegramUrl(saved.telegram_url));
          setStep("waiting");
        }
      })
      .catch(() => {})
      .finally(() => { if (active) set_restoring(false); });
    return () => { active = false; };
  }, [port]);

  useEffect(() => {
    function handle_escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", handle_escape);
    return () => document.removeEventListener("keydown", handle_escape);
  }, [busy, onClose]);

  useEffect(() => {
    if (step !== "waiting" || !linkToken || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll_status() {
      try {
        const res = await apiGet<ApiResp>(port, `/register/poll?link_token=${encodeURIComponent(linkToken)}`, 0);
        if (!active) return;
        const status = extractStatus(res.data ?? {});
        if (res.status === 404 || res.status === 410 || ["expired", "denied", "completed"].includes(status)) {
          resetToChoice();
          if (res.status === 404) setError(t("register_invalid_link", "Ссылка не найдена. Создайте новую."));
          else if (status === "denied") setError(t("register_denied", "Регистрация отклонена."));
          else if (status === "completed") setError(t("register_already_completed", "Эта регистрация уже завершена."));
          else setError(t("register_link_expired", "Ссылка истекла. Запросите новую."));
          return;
        }
        if (res.ok && ["verified", "confirmed", "approved", "success"].includes(status)) {
          setError("");
          setStep("complete");
          return;
        }
        setError(res.ok ? "" : res.status === 0 ? t("toast_no_connection", "Нет подключения к серверу.") : t("error_server", "Ошибка сервера."));
      } catch {
        if (active) setError(t("toast_no_connection", "Нет подключения к серверу."));
      }
      if (active) timer = setTimeout(poll_status, 3000);
    }
    poll_status();
    return () => { active = false; clearTimeout(timer); };
  }, [port, linkToken, step, busy]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => set_copied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  function resetToChoice() {
    setLinkToken("");
    setTelegramUrl("");
    set_copied(false);
    set_manual_link(false);
    setUsername("");
    setError("");
    setStep("choice");
    apiDelete(port, "/register/link").catch(() => {});
  }

  async function requestTelegramLink() {
    if (busy || restoring) return;
    setError("");
    setBusy(true);
    try {
      const res = await apiPost<ApiResp>(port, "/register/telegram-link");
      if (res.status === 429) { setError(t("register_rate_limited", "Слишком много запросов. Попробуйте позже.")); return; }
      if (!res.status) { setError(t("toast_no_connection", "Нет подключения к серверу.")); return; }
      const token = String(res.data?.link_token ?? "").trim();
      const url = normalizeTelegramUrl(String(res.data?.telegram_url ?? "").trim());
      if (!res.ok || !token || !url) { setError(t("error_server", "Ошибка сервера.")); return; }
      await apiPost(port, "/register/link", { link_token: token, telegram_url: url });
      set_copied(false);
      set_manual_link(false);
      setLinkToken(token);
      setTelegramUrl(url);
      setStep("waiting");
    } catch { setError(t("toast_no_connection", "Нет подключения к серверу.")); }
    finally { setBusy(false); }
  }

  async function completeRegistration() {
    if (!username.trim()) { setError(t("error_enter_login", "Введите никнейм.")); return; }
    setBusy(true); setError("");
    try {
      const res = await apiPost<ApiResp>(port, "/register/complete", { link_token: linkToken, username: username.trim() });
      if (!res.ok && res.status === 0) { setError(t("toast_no_connection", "Нет подключения к серверу.")); return; }
      if (res.status === 200 && res.ok) {
        await apiDelete(port, "/register/link").catch(() => {});
        await apiPost(port, "/auth/save", {
          token: String(res.data.token ?? ""),
          username: String(res.data.username ?? ""),
          status: String(res.data.status ?? "active"),
          sub_level: Number(res.data.sub_level ?? 0),
          player_uuid: String(res.data.player_uuid ?? ""),
        });
        invalidateCache("/auth/load");
        onSuccess();
        return;
      }
      const err = String(res.data.error ?? "").trim().toLowerCase();
      if (res.status === 412) { setError(t("register_username_required", "Ник обязателен.")); return; }
      if (res.status === 409 && err === "username_taken") { setError(t("register_username_taken", "Ник уже занят.")); return; }
      if (res.status === 409 && err === "telegram_not_verified") { setError(t("register_not_verified", "Telegram ещё не подтверждён.")); return; }
      if (res.status === 409) { setError(t("register_already_completed", "Эта регистрация уже завершена.")); return; }
      if (res.status === 410) { resetToChoice(); setError(t("register_link_expired", "Ссылка истекла. Запросите новую.")); return; }
      if (res.status === 400 && err.startsWith("bad_username")) { setError(t("register_username_invalid", "Ник 4-32 символа, только латиница, цифры и _.")); return; }
      setError(t("error_server", "Ошибка сервера."));
    } catch { setError(t("toast_no_connection", "Нет подключения к серверу.")); }
    finally { setBusy(false); }
  }

  async function openTelegram() {
    try { await invoke("plugin:opener|open_url", { url: telegramUrl }); }
    catch { set_manual_link(true); }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(telegramUrl);
      set_copied(true);
    } catch { set_manual_link(true); }
  }

  const number = step === "choice" ? 1 : step === "waiting" ? 2 : 3;

  return (
    <section className={styles.panel} aria-labelledby="registration_title">
      <div className={styles.steps} aria-live="polite">
        <span>0{number} / 03</span>
        {[1, 2, 3].map(index => <i key={index} data-done={index <= number} />)}
      </div>
      <h1 id="registration_title">{t("register_links_title", "Регистрация")}</h1>
      {step === "choice" && (
        <>
          <p>{t("register_links_subtitle", "Подтверди аккаунт через бота в Telegram, затем выбери ник.")}</p>
          <button className={styles.primary} onClick={requestTelegramLink} disabled={busy || restoring}>
            <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M1 9 19 2l-3 16-6-5-3 3v-4l9-8L5 11Z" /></svg>
            {busy ? t("register_creating_link", "Создаю ссылку…") : t("register_telegram", "Telegram")}
          </button>
        </>
      )}
      {step === "waiting" && (
        <>
          <p role="status">{t("register_waiting_text", "Открой Telegram и подтверди регистрацию в боте. Лаунчер сам перейдёт к следующему шагу.")}</p>
          <button className={styles.primary} onClick={openTelegram} disabled={busy} autoFocus>
            {t("register_open_link", "Открыть Telegram")}
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9" /></svg>
          </button>
          <button className={styles.secondary} onClick={copyLink} disabled={busy} aria-live="polite">
            {copied ? t("play_error_copied", "Скопировано") : t("register_copy_link", "Скопировать ссылку")}
          </button>
          {manual_link && <input readOnly aria-label="Telegram" value={telegramUrl} onFocus={event => event.target.select()} />}
          <button className={styles.link} onClick={requestTelegramLink} disabled={busy}>
            {busy ? t("register_creating_link", "Создаю ссылку…") : t("register_retry_link", "Создать другую ссылку")}
          </button>
        </>
      )}
      {step === "complete" && (
        <form onSubmit={event => { event.preventDefault(); if (!busy) completeRegistration(); }}>
          <p>{t("register_verified_text", "Telegram подтверждён. Выбери ник для входа в лаунчер.")}</p>
          <label htmlFor="register_name">{t("login_placeholder_username", "Никнейм")}</label>
          <input id="register_name" autoComplete="username" value={username}
            onChange={event => setUsername(event.target.value)} disabled={busy} autoFocus />
          <button className={styles.primary} disabled={busy}>
            {busy ? "…" : t("register_complete_button", "Завершить регистрацию")}
          </button>
        </form>
      )}
      {error && <div role="alert" className={styles.error}>{error}</div>}
      <button className={styles.link} onClick={onClose} disabled={busy} autoFocus>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M14 8H2m5-5L2 8l5 5" /></svg>
        {t("back_to_login", "Вернуться ко входу")}
      </button>
    </section>
  );
}

interface LoginProps {
  onLogin?: () => void;
}

export default function Login({ onLogin }: LoginProps) {
  const port = useBackend();
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [show_password, set_show_password] = useState(false);
  const [showRegister, setShowRegister] = useState(false);

  async function handleLogin() {
    if (!username.trim()) { setError(t("error_enter_login", "Введите никнейм.")); return; }
    if (!code.trim()) { setError(t("error_enter_code", "Введите пароль.")); return; }
    setBusy(true); setError("");
    try {
      const res = await apiPost<ApiResp>(port, "/login", { username: username.trim(), code: code.trim() });
      if (!res.ok && res.status === 0) { setError(t("toast_no_connection", "Нет подключения к серверу.")); return; }
      if (res.status === 200 && res.ok) {
        const d = res.data;
        await apiPost(port, "/auth/save", {
          token: String(d.token ?? ""),
          username: String(d.username ?? username.trim()),
          status: String(d.status ?? "active"),
          sub_level: Number(d.sub_level ?? 0),
          player_uuid: String(d.player_uuid ?? ""),
        });
        invalidateCache("/auth/load");
        onLogin?.();
        return;
      }
      const err = String(res.data.error ?? "").trim().toLowerCase();
      if (err === "missing_username") { setError(t("error_enter_login", "Введите никнейм.")); return; }
      if (err === "missing_code") { setError(t("error_enter_code", "Введите пароль.")); return; }
      if (err === "user_not_found") { setError(t("error_bad_login", "Пользователь не найден.")); return; }
      if (err === "invalid_credentials") { setError(t("error_bad_code", "Неверный пароль.")); return; }
      if (err === "inactive") { setError(t("error_inactive_account", "Аккаунт заблокирован.")); return; }
      if (res.status >= 500) { setError(t("error_server", "Ошибка сервера. Попробуйте позже.")); return; }
      setError(t("error_auth", "Ошибка авторизации."));
    } catch {
      setError(t("toast_no_connection", "Нет подключения к серверу."));
    } finally { setBusy(false); }
  }

  function onRegisterSuccess() {
    setShowRegister(false);
    onLogin?.();
  }

  return (
    <main className={styles.page}>
      {showRegister ? (
        <Registration port={port} onClose={() => setShowRegister(false)} onSuccess={onRegisterSuccess} />
      ) : (
        <form className={styles.panel} onSubmit={event => { event.preventDefault(); if (!busy) handleLogin(); }}>
          <h1>{t("login_title", "Вход в аккаунт")}</h1>
          <label htmlFor="login_name">{t("login_placeholder_username", "Никнейм")}</label>
          <input id="login_name" autoComplete="username" value={username} autoFocus disabled={busy}
            onChange={event => setUsername(event.target.value)} />
          <label htmlFor="login_password">{t("login_placeholder_code", "Пароль")}</label>
          <div className={styles.password}>
            <input id="login_password" type={show_password ? "text" : "password"} autoComplete="current-password"
              value={code} onChange={event => setCode(event.target.value)} disabled={busy} />
            <button type="button" disabled={busy} aria-pressed={show_password}
              aria-label={t("show_password", "Показать пароль")} onClick={() => set_show_password(!show_password)}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M1 10Q10 -2 19 10Q10 22 1 10Z" />
                <circle cx="10" cy="10" r="2.6" />
                {show_password && <path d="m3 3 14 14" />}
              </svg>
            </button>
          </div>
          {error && <div role="alert" className={styles.error}>{error}</div>}
          <button className={styles.primary} disabled={busy}>
            {busy ? "…" : t("login_button", "Войти")}
          </button>
          <button type="button" className={styles.link} disabled={busy}
            onClick={() => { setError(""); set_show_password(false); setShowRegister(true); }}>
            {t("register_button", "Зарегистрироваться")}
          </button>
        </form>
      )}
    </main>
  );
}
