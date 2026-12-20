import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useBackend, apiGet, apiPost, backendHeaders, backendUrl } from "../lib/BackendContext";
import { useI18n } from "../lib/I18nContext";
import type { PageContext } from "../components/Layout";
import LoadingDots from "../components/LoadingDots";
import styles from "./Account.module.css";

interface AccountData {
  username?: string;
  status?: string;
  sub_level?: number;
  player_uuid?: string;
  telegram_linked?: boolean;
  discord_linked?: boolean;
  error?: string;
}

const RANK_NAMES: Record<number, string> = {
  1: "Барон",
  2: "Аристократ",
  3: "Инвестор",
  4: "Тестер",
  5: "Старейшина",
  6: "Junior",
  7: "Team",
  8: "Дракон",
  9: "Автор",
};

function AccountDialog({ title, children, close }: {
  title: string; children: React.ReactNode; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className={styles.dialog} aria-label={title} onCancel={close}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
    </dialog>
  );
}

function ModelPicker({ onChoose, onClose }: { onChoose: (m: "classic" | "slim") => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <AccountDialog title={t("account_skin_model_title", "Модель скина")} close={onClose}>
        <button onClick={() => onChoose("classic")}>{t("account_skin_model_classic", "Classic")}</button>
        <button onClick={() => onChoose("slim")}>{t("account_skin_model_slim", "Slim")}</button>
        <button className={styles.btnDialogClose} onClick={onClose}>{t("btn_close", "Закрыть")}</button>
    </AccountDialog>
  );
}

function DiscordDialog({ command, discordUrl, onClose }: { command: string; discordUrl: string; onClose: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  function copyCommand() {
    navigator.clipboard.writeText(command).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  }

  return (
    <AccountDialog title={t("account_discord_link_title", "Привязка Discord")} close={onClose}>
        <div className={styles.dialogText}>
          {t("account_discord_link_text", "Перейди по ссылке и вставь команду в личке с ботом, чтобы слинковать аккаунты.")}
        </div>
        <div className={styles.dialogCommand}>{command}</div>
        <div className={styles.dialogBtns}>
          {discordUrl && (
            <button onClick={() => { openUrl(discordUrl).catch(() => {}); }}>
              {t("account_discord_open", "Открыть Discord")}
            </button>
          )}
          <button className={styles.btnDialogPrimary} onClick={copyCommand}>
            {copied ? t("account_discord_command_copied", "Скопировано!") : t("account_discord_copy", "Скопировать команду")}
          </button>
          <button className={styles.btnDialogClose} onClick={onClose}>{t("btn_close", "Закрыть")}</button>
        </div>
    </AccountDialog>
  );
}

type Point = [number, number, number];
type SkinFace = {
  origin: Point; right: Point; down: Point;
  u: number; v: number; width: number; height: number; outer: boolean;
};

function skin_faces(slim: boolean, legacy: boolean) {
  const faces: SkinFace[] = [];
  const arm = slim && !legacy ? 3 : 4;
  function box(x: number, y: number, w: number, h: number, d: number,
               u: number, v: number, padding = 0, mirror = false) {
    const left = x - w / 2 - padding;
    const right = x + w / 2 + padding;
    const top = y - padding;
    const bottom = y + h + padding;
    const z = d / 2 + padding;
    function face(origin: Point, end: Point, lower: Point, tx: number, ty: number, width: number, height: number) {
      faces.push({ origin, right: end, down: lower, u: u + tx + (mirror ? width : 0), v: v + ty,
        width: mirror ? -width : width, height, outer: padding > 0 });
    }
    face([left, top, z], [right, top, z], [left, bottom, z], d, d, w, h);
    face([right, top, -z], [left, top, -z], [right, bottom, -z], d + w + d, d, w, h);
    face([left, top, -z], [left, top, z], [left, bottom, -z], mirror ? d + w : 0, d, d, h);
    face([right, top, z], [right, top, -z], [right, bottom, z], mirror ? 0 : d + w, d, d, h);
    face([left, top, -z], [right, top, -z], [left, top, z], d, 0, w, d);
    face([left, bottom, z], [right, bottom, z], [left, bottom, -z], d + w, 0, w, d);
  }
  box(0, -16, 8, 8, 8, 0, 0);
  box(0, -8, 8, 12, 4, 16, 16);
  box(-4 - arm / 2, -8, arm, 12, 4, 40, 16);
  box(4 + arm / 2, -8, arm, 12, 4, legacy ? 40 : 32, legacy ? 16 : 48, 0, legacy);
  box(-2, 4, 4, 12, 4, 0, 16);
  box(2, 4, 4, 12, 4, legacy ? 0 : 16, legacy ? 16 : 48, 0, legacy);
  box(0, -16, 8, 8, 8, 32, 0, 0.5);
  if (!legacy) {
    box(0, -8, 8, 12, 4, 16, 32, 0.25);
    box(-4 - arm / 2, -8, arm, 12, 4, 40, 32, 0.25);
    box(4 + arm / 2, -8, arm, 12, 4, 48, 48, 0.25);
    box(-2, 4, 4, 12, 4, 0, 32, 0.25);
    box(2, 4, 4, 12, 4, 0, 48, 0.25);
  }
  return faces;
}

function draw_skin(frame: ImageData, depth: Float32Array, pixels: Uint8ClampedArray,
                   faces: SkinFace[], yaw: number, pitch: number) {
  const { width, height, data } = frame;
  const scale = Math.min(width / 20, height / 35);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  function project([x, y, z]: Point): Point {
    const distance = z * c - x * s;
    return [width / 2 + scale * (x * c + z * s), height / 2 + scale * (y * cp + distance * sp),
      distance * cp - y * sp];
  }
  data.fill(0);
  depth.fill(-Infinity);
  for (const face of faces) {
    const [x, y, z] = project(face.origin);
    const [rx, ry, rz] = project(face.right);
    const [dx, dy, dz] = project(face.down);
    const ax = rx - x, ay = ry - y, bx = dx - x, by = dy - y;
    const det = ax * by - ay * bx;
    if (det < 0.001) continue;
    const start_x = Math.max(0, Math.floor(x + Math.min(0, ax) + Math.min(0, bx)));
    const end_x = Math.min(width, Math.ceil(x + Math.max(0, ax) + Math.max(0, bx)));
    const start_y = Math.max(0, Math.floor(y + Math.min(0, ay) + Math.min(0, by)));
    const end_y = Math.min(height, Math.ceil(y + Math.max(0, ay) + Math.max(0, by)));
    const light = 0.72 + 0.28 * det / Math.hypot(ax, ay, (rz - z) * scale) / Math.hypot(bx, by, (dz - z) * scale);
    for (let py = start_y; py < end_y; py++) {
      for (let px = start_x; px < end_x; px++) {
        const a = ((px + 0.5 - x) * by - (py + 0.5 - y) * bx) / det;
        const b = ((py + 0.5 - y) * ax - (px + 0.5 - x) * ay) / det;
        if (a < 0 || a >= 1 || b < 0 || b >= 1) continue;
        const distance = z + a * (rz - z) + b * (dz - z);
        const index = py * width + px;
        if (distance < depth[index]) continue;
        const u = face.u + Math.sign(face.width) * Math.floor(a * Math.abs(face.width)) - (face.width < 0 ? 1 : 0);
        const v = face.v + Math.floor(b * face.height);
        const source = (v * 64 + u) * 4;
        const alpha = face.outer ? pixels[source + 3] / 255 : 1;
        if (!alpha) continue;
        const target = 4 * index;
        const behind = data[target + 3] / 255 * (1 - alpha);
        for (let channel = 0; channel < 3; channel++) {
          data[target + channel] = (pixels[source + channel] * light * alpha + data[target + channel] * behind) / (alpha + behind);
        }
        data[target + 3] = 255 * (alpha + behind);
        depth[index] = distance;
      }
    }
  }
}

function SkinViewer({ src }: { src: string }) {
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, set_failed] = useState(false);
  const hint = t("account_rotate", "Тяните мышью или крутите колёсико. Двойной щелчок вернёт вид спереди.");

  useEffect(() => {
    const view = canvas.current!;
    const context = view.getContext("2d");
    if (!context) { set_failed(true); return; }
    const controller = new AbortController();
    let yaw = -0.34, pitch = 0.12;
    let last_x = 0, last_y = 0;
    let pending = 0;
    let texture: ImageData;
    let faces: SkinFace[];
    let frame: ImageData;
    let depth: Float32Array;
    async function load_texture() {
      const response = await fetch(src, { signal: controller.signal });
      if (!response.ok) throw new Error("skin unavailable");
      const bitmap = await createImageBitmap(await response.blob());
      const buffer = document.createElement("canvas");
      buffer.width = bitmap.width;
      buffer.height = bitmap.height;
      const reader = buffer.getContext("2d")!;
      reader.drawImage(bitmap, 0, 0);
      bitmap.close();
      if (controller.signal.aborted) return;
      texture = reader.getImageData(0, 0, buffer.width, buffer.height);
      faces = skin_faces(response.headers.get("X-Skin-Model") === "slim", buffer.height === 32);
      schedule();
    }
    function schedule() {
      if (!texture || pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        const ratio = Math.min(devicePixelRatio, 840 / Math.max(view.clientWidth, view.clientHeight, 1));
        const width = Math.round(view.clientWidth * ratio);
        const height = Math.round(view.clientHeight * ratio);
        if (!width || !height) return;
        if (!frame || frame.width !== width || frame.height !== height) {
          view.width = width;
          view.height = height;
          frame = new ImageData(width, height);
          depth = new Float32Array(width * height);
        }
        draw_skin(frame, depth, texture.data, faces, yaw, pitch);
        context!.putImageData(frame, 0, 0);
      });
    }
    function rotate(horizontal: number, vertical: number) {
      yaw += horizontal;
      pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch + vertical));
      schedule();
    }
    function reset() {
      yaw = pitch = 0;
      schedule();
    }
    function start(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0) return;
      view.setPointerCapture(event.pointerId);
      last_x = event.clientX;
      last_y = event.clientY;
    }
    function move(event: PointerEvent) {
      if (!event.isPrimary || !view.hasPointerCapture(event.pointerId)) return;
      rotate((event.clientX - last_x) * 0.015, (event.clientY - last_y) * 0.012);
      last_x = event.clientX;
      last_y = event.clientY;
    }
    function scroll(event: WheelEvent) {
      event.preventDefault();
      const delta = event.deltaX || event.deltaY;
      rotate(Math.sign(delta) * Math.min(Math.PI / 6, Math.abs(delta) * (event.deltaMode ? 0.15 : 0.005)), 0);
    }
    function key(event: KeyboardEvent) {
      const step = Math.PI / 12;
      switch (event.key) {
        case "ArrowLeft": rotate(-step, 0); break;
        case "ArrowRight": rotate(step, 0); break;
        case "ArrowUp": rotate(0, -step); break;
        case "ArrowDown": rotate(0, step); break;
        case "Home": reset(); break;
        default: return;
      }
      event.preventDefault();
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(view);
    view.addEventListener("pointerdown", start);
    view.addEventListener("pointermove", move);
    view.addEventListener("wheel", scroll, { passive: false });
    view.addEventListener("dblclick", reset);
    view.addEventListener("keydown", key);
    load_texture().catch(() => { if (!controller.signal.aborted) set_failed(true); });
    return () => {
      controller.abort();
      observer.disconnect();
      cancelAnimationFrame(pending);
      view.removeEventListener("pointerdown", start);
      view.removeEventListener("pointermove", move);
      view.removeEventListener("wheel", scroll);
      view.removeEventListener("dblclick", reset);
      view.removeEventListener("keydown", key);
    };
  }, [src]);

  return failed ? <span>{t("skin_no_skin", "Нет скина")}</span> : (
    <canvas ref={canvas} tabIndex={0} title={hint} aria-label={t("account_skin", "Скин персонажа") + ". " + hint} />
  );
}

export default function Account() {
  const port = useBackend();
  const { t } = useI18n();
  const { onLogout, home_scroll, skin_version, refresh_skin } = useOutletContext<PageContext>();
  const [data, setData] = useState<AccountData | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [uploading, set_uploading] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [discordState, setDiscordState] = useState<{ command: string; url: string } | null>(null);
  const [discordBusy, setDiscordBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelRef = useRef<"classic" | "slim">("classic");

  const revision = useRef(0);

  useEffect(() => {
    if (!port) return;
    load();
    return () => { revision.current++; };
  }, [port]);

  async function load() {
    const current = ++revision.current;
    try {
      const profile = await apiGet<AccountData>(port, "/account", 0);
      if (current !== revision.current) return;
      setData(profile);
      if (profile.discord_linked === true) setDiscordState(null);
    } catch {
      if (current === revision.current) setData({ error: "unavailable" });
    } finally {
      if (current === revision.current) setLoading(false);
    }
  }

  function openSkinPicker() {
    setMessage(null);
    setShowModelPicker(true);
  }

  function onModelChosen(model: "classic" | "slim") {
    modelRef.current = model;
    setShowModelPicker(false);
    fileInputRef.current?.click();
  }

  async function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !port) return;
    e.target.value = "";

    set_uploading(true);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("model", modelRef.current);

    try {
      const r = await fetch(`http://127.0.0.1:${port}/account/skin/upload`, { method: "POST", body: formData, headers: backendHeaders() });
      const res = await r.json();
      if (res.ok) {
        setMessage({ text: t("account_skin_uploaded", "Скин загружен."), ok: true });
        refresh_skin();
      } else {
        const errMap: Record<string, string> = {
          skin_too_large:      t("account_skin_too_large",      "Скин слишком большой. Максимальный размер: {max_human}.").replace("{max_human}", "16 KiB"),
          skin_bad_dimensions: t("account_skin_bad_dimensions", "Размер скина должен быть 64×32 или 64×64."),
          skin_bad_format:     t("account_skin_bad_format",     "Файл должен быть PNG-скином."),
          conn_refused:        t("error_conn_refused",          "Ошибка соединения."),
        };
        const reason = errMap[res.error] ?? String(res.error ?? "");
        const text = res.saved
          ? t("account_skin_server_failed", "Скин сохранён в лаунчере, но не загружен на сервер:\n{error}").replace("{error}", reason)
          : t("account_skin_save_failed", "Не удалось сохранить скин:\n{error}").replace("{error}", reason);
        if (res.saved) refresh_skin();
        setMessage({ text, ok: false });
      }
    } catch {
      setMessage({ text: t("error_conn_refused", "Ошибка соединения."), ok: false });
    } finally {
      set_uploading(false);
    }
  }

  async function handleDiscordLink() {
    if (discordBusy || !port) return;
    setMessage(null);
    setDiscordBusy(true);
    try {
      const res = await apiPost<{ ok: boolean; data?: { discord_command?: string; command?: string; url?: string; error?: string } }>(
        port, "/account/discord/link"
      );
      const command = res?.data?.discord_command ?? res?.data?.command;
      if (res?.ok && command) {
        setDiscordState({ command, url: res.data?.url ?? "" });
      } else if (res?.data?.error === "already_linked" || res?.data?.error === "discord_already_linked") {
        load();
        setMessage({ text: t("account_discord_already_linked", "Discord уже привязан к этому аккаунту."), ok: true });
      } else {
        setMessage({ text: t("account_discord_link_failed", "Не удалось получить ссылку для привязки Discord."), ok: false });
      }
    } catch {
      setMessage({ text: t("error_conn_refused", "Ошибка соединения."), ok: false });
    } finally {
      setDiscordBusy(false);
    }
  }

  const session_error = data?.error === "invalid_token" || data?.error === "no_token";
  const username = data?.username || "—";
  const level = data?.sub_level ?? 0;
  const isActive = (data?.status || "") === "active";
  const rankName = RANK_NAMES[level] ?? t("account_no_subscription", "Нет подписки");
  const skin_src = port ? backendUrl(port, `/skin/texture?_v=${skin_version}`) : null;

  return (
    <div className={styles.account}>
      <section className={styles.preview}>
        <div className={styles.model}>
          {skin_src && <SkinViewer key={skin_src} src={skin_src} />}
        </div>
        <button className={styles.primary} onClick={openSkinPicker} disabled={uploading}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 2 6l2 6 3-1v10h10V11l3 1 2-6-6-3a4 4 0 0 1-8 0Z" /></svg>
          {t("btn_change_skin", "Изменить скин")}
        </button>
      </section>
      <div className={styles.profile} ref={home_scroll}>
        <div className={styles.label}>{t("account_profile", "Профиль")}</div>
        {loading ? <LoadingDots /> : data?.username ? (
          <>
            <h1>{username}</h1>
            <dl>
              <div><dt>{t("account_level", "Уровень")}</dt><dd>{rankName}</dd></div>
              <div>
                <dt>{t("account_updates", "Доступ к обновлениям")}</dt>
                <dd className={isActive ? styles.active : styles.inactive}>
                  {isActive ? t("account_enabled", "Открыт") : t("account_disabled", "Закрыт")}
                </dd>
              </div>
              {(["telegram_linked", "discord_linked"] as const).map(key => typeof data[key] === "boolean" && (
                <div key={key}>
                  <dt>{key === "telegram_linked" ? "Telegram" : "Discord"}</dt>
                  <dd className={data[key] === true ? styles.active : styles.unlinked}>
                    {data[key] === true ? t("account_linked", "Привязан") :
                      t("account_unlinked", "Не привязан")}
                    {key === "discord_linked" && data[key] === false && (
                      <button onClick={handleDiscordLink} disabled={discordBusy} aria-label={t("btn_link_discord", "Привязать Discord")}>
                        {discordBusy ? "..." : t("account_link", "Привязать")}
                      </button>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}
        {session_error ? <p role="alert">{t("play_error_session", "Сессия истекла. Войди в аккаунт заново.")}</p> :
          !loading && (data?.error || !data?.username) && (
            <div className={styles.retry}>
              <span role="alert">{t("error_conn_refused", "Ошибка соединения.")}</span>
              <button onClick={() => { setLoading(true); load(); }}>{t("btn_retry", "Попробовать снова")}</button>
            </div>
          )}
        {message && <p role="status" className={message.ok ? styles.active : styles.inactive}>{message.text}</p>}
        <button className={styles.logout} onClick={onLogout}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5" /></svg>
          {t("profile_logout", "Выйти из аккаунта")}
        </button>
      </div>
      {showModelPicker && (
        <ModelPicker onChoose={onModelChosen} onClose={() => setShowModelPicker(false)} />
      )}
      {discordState && (
        <DiscordDialog command={discordState.command} discordUrl={discordState.url} onClose={() => { setDiscordState(null); load(); }} />
      )}

      <input ref={fileInputRef} type="file" accept=".png,image/png" style={{ display: "none" }} onChange={onFileChosen} />
    </div>
  );
}
