import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useBackend, apiGet, apiPost, apiDelete, invalidateCache, backendUrl } from "../lib/BackendContext";
import { useI18n } from "../lib/I18nContext";
import { type Localized, langCode, loc } from "../lib/localized";
import { trackTask, isTracking, useProgress } from "../lib/progressStore";
import type { PageContext } from "../components/Layout";
import LoadingDots from "../components/LoadingDots";
import DownloadProgress from "../components/DownloadProgress";
import styles from "./Library.module.css";

interface Build {
  id: number | string;
  name?: string;
  version?: string;
  description?: string | Localized;
  image?: string;
  thumbnail?: string;
  is_instance?: boolean;
  _source_build_id?: number;
  _installed: boolean;
  _up_to_date: boolean;
  _build_key: string;
  _server?: boolean;
  _loader?: string;
}

interface TaskStatus { progress?: number; state?: string; error?: string | null; file?: string | null; speed?: number; }

interface OverlayState {
  mode: "create" | "edit";
  instance?: Build;
}

interface OverlayProps {
  mode: "create" | "edit";
  instance?: Build;
  builds: Build[];
  port: number | null;
  onClose: () => void;
  onSaved: () => void;
}

function InstanceOverlay({ mode, instance, builds, port, onClose, onSaved }: OverlayProps) {
  const { t, language } = useI18n();
  const lang = langCode(language);
  const [visible, setVisible] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sourceBuilds = builds.filter(b => !b.is_instance && !b._server);

  const [name, setName]   = useState(instance?.name ?? "");
  const [desc, setDesc]   = useState(loc(instance?.description, lang));
  const [image, setImage] = useState(instance?.image ?? "");
  const [buildIdx, setBuildIdx] = useState(0);
  const [busy, setBusy]   = useState(false);
  const [err, setErr]     = useState("");

  const nameDirty  = useRef(!!instance);
  const descDirty  = useRef(!!instance);
  const imageDirty = useRef(!!instance);

  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // подтягиваем данные из выбранной сборки при создании
  useEffect(() => {
    if (mode === "edit") return;
    const src = sourceBuilds[buildIdx];
    if (!src) return;
    if (!nameDirty.current)  setName(src.name ?? "");
    if (!descDirty.current)  setDesc(loc(src.description, lang));
    if (!imageDirty.current && src.image) setImage(src.image);
  }, [buildIdx]);

  function handleClose() {
    setVisible(false);
    closeTimer.current = setTimeout(onClose, 180);
  }

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  async function handleSubmit() {
    if (!name.trim()) { setErr(t("library_instance_error_name", "Введите название экземпляра.")); return; }
    if (mode === "create" && sourceBuilds.length === 0) { setErr(t("library_instance_error_build", "Нет доступных сборок.")); return; }
    setBusy(true); setErr("");
    try {
      if (mode === "create") {
        const src = sourceBuilds[buildIdx];
        await apiPost(port, "/library/instance/create", {
          name: name.trim(),
          description: desc.trim(),
          image: image.trim(),
          build: src,
          _source_build_id: src?.id,
        });
      } else if (instance) {
        await apiPost(port, "/library/instance/update", {
          id: instance.id,
          name: name.trim(),
          description: desc.trim(),
          image: image.trim(),
        });
      }
      invalidateCache("/library/catalog");
      onSaved();
      handleClose();
    } catch { setErr("Ошибка сохранения."); }
    finally { setBusy(false); }
  }

  async function handleDelete() {
    if (!instance) return;
    setBusy(true);
    try {
      await apiDelete(port, "/library/instance", { id: instance.id });
      invalidateCache("/library/catalog");
      onSaved();
      handleClose();
    } catch { setErr("Ошибка удаления."); }
    finally { setBusy(false); }
  }

  async function onImageFile() {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (typeof path === "string") { setImage(path); imageDirty.current = true; }
  }

  const overlayClass = `${styles.instanceOverlay} ${visible ? styles.instanceOverlayVisible : ""}`;

  return (
    <div className={overlayClass} onClick={e => e.target === e.currentTarget && handleClose()}>
      <div className={styles.instancePanel}>
        <div className={styles.instanceTitle}>
          {mode === "create" ? t("library_instance_title", "Новый экземпляр") : t("library_btn_edit_instance", "Изменить") + " экземпляр"}
        </div>
        <div className={styles.instanceSubtitle}>{t("library_instance_subtitle", "Задайте основные параметры сборки.")}</div>

        <div className={styles.instanceFieldLabel}>{t("library_instance_name", "Название")}</div>
        <input
          className={styles.instanceField}
          value={name}
          onChange={e => { setName(e.target.value); nameDirty.current = true; }}
          placeholder={t("library_instance_name", "Название экземпляра")}
        />

        <div className={styles.instanceFieldLabel}>{t("library_instance_desc", "Описание")}</div>
        <textarea
          className={styles.instanceTextarea}
          value={desc}
          onChange={e => { setDesc(e.target.value); descDirty.current = true; }}
          placeholder={t("library_instance_desc", "Описание (необязательно)")}
        />

        <div className={styles.instanceFieldLabel}>{t("library_instance_image", "Картинка")}</div>
        <div className={styles.instanceRow}>
          <input
            className={`${styles.instanceField} ${styles.instanceFieldGrow}`}
            value={image}
            onChange={e => { setImage(e.target.value); imageDirty.current = true; }}
            placeholder={t("library_instance_image", "Путь к изображению")}
          />
          <button className={styles.ghostBtn} onClick={onImageFile}>{t("library_instance_browse", "Обзор")}</button>
        </div>

        {mode === "create" && (
          <>
            <div className={styles.instanceFieldLabel}>{t("library_instance_build", "Версия сборки")}</div>
            <select
              className={styles.instanceField}
              value={buildIdx}
              onChange={e => setBuildIdx(Number(e.target.value))}
              disabled={sourceBuilds.length === 0}
            >
              {sourceBuilds.length === 0
                ? <option>{t("library_instance_error_build", "Нет доступных сборок")}</option>
                : sourceBuilds.map((b, i) => (
                    <option key={i} value={i}>{b.name ?? "—"} {b.version ?? ""}</option>
                  ))
              }
            </select>
          </>
        )}

        {err && <div className={styles.instanceError}>{err}</div>}

        <div className={styles.instanceBtns}>
          <button className={styles.ghostBtn} onClick={handleClose} disabled={busy}>{t("library_instance_cancel", "Отмена")}</button>
          {mode === "edit" && (
            <button className={styles.btnSecondary} onClick={handleDelete} disabled={busy}>{t("library_instance_delete", "Удалить")}</button>
          )}
          <button className={styles.btnAccent} onClick={handleSubmit} disabled={busy}>
            {busy ? "..." : mode === "create" ? t("library_instance_create", "Создать") : t("library_instance_save", "Сохранить")}
          </button>
        </div>
      </div>
    </div>
  );
}

function use_build_image(build: Build, port: number | null, compact = false) {
  const [failed, set_failed] = useState<string[]>([]);
  const path = [compact && build.thumbnail, build.image].find(value => value && !failed.includes(value));
  if (!path || !port) return { src: "/sunset.png" };
  return {
    src: backendUrl(port, `/library/image?path=${encodeURIComponent(path)}`),
    onError: () => set_failed(previous => [...previous, path]),
  };
}

function BuildListItem({ build, isActive, isSelected, isDeleting, onClick }: {
  build: Build;
  isActive: boolean;
  isSelected: boolean;
  isDeleting: boolean;
  onClick: () => void;
}) {
  const { t } = useI18n();
  const dlPct = useProgress(build._build_key);
  const title = build.name || `#${build.id}`;
  const name = build._server ? title.replace(/\s+server$/i, "") : title;
  const image = use_build_image(build, useBackend(), true);
  return (
    <button
      className={styles.buildItem}
      aria-pressed={isActive}
      title={title}
      onClick={onClick}
    >
      <img className={styles.thumbnail} {...image} loading="lazy" alt="" />
      <span className={styles.buildText}>
        <span className={styles.buildItemName}>{name}</span>
        <span className={styles.buildItemMeta}>
          {build.version && <span>v{String(build.version).replace(/^v/i, "")}</span>}
          {build._server ? (
            <span className={styles.server}>
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1 2h14v5H1zM1 9h14v5H1zM4 4.5h2M4 11.5h2" />
              </svg>
              {t("library_badge_server", "Серверная")}
            </span>
          ) : build._loader && <span>{build._loader}</span>}
        </span>
        {dlPct !== undefined && (
          <span className={styles.buildItemBar}>
            <span className={styles.buildItemFill} style={{ width: `${dlPct}%` }} />
          </span>
        )}
        {isDeleting && <span className={styles.buildItemMeta}>…</span>}
      </span>
      {isSelected && (
        <svg className={styles.selected} viewBox="0 0 18 18" role="img" aria-label={t("library_btn_selected", "Выбрана")}>
          <path d="m2 9 5 5 9-10" />
        </svg>
      )}
    </button>
  );
}

function InfoCard({ build, port }: { build: Build; port: number | null }) {
  const { language } = useI18n();
  const description = loc(build.description, langCode(language));
  const image = use_build_image(build, port);

  return (
    <>
      <div className={styles.cover}>
        <img className={styles.backdrop} src={image.src} alt="" />
        <img className={styles.art} {...image} alt="" />
        <div className={styles.title}>
          <h1>{build.name || `#${build.id}`}</h1>
          {build.version && <span>v{String(build.version).replace(/^v/i, "")}</span>}
        </div>
      </div>
      {description && <p className={styles.description}>{description}</p>}
    </>
  );
}

export default function Library() {
  const port = useBackend();
  const { t } = useI18n();
  const { home_scroll } = useOutletContext<PageContext>();
  const [builds, setBuilds] = useState<Build[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [activeBuild, setActiveBuild] = useState<Build | null>(null); // что показываем в инфопанели, не то что выбрано для запуска
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<Record<string, boolean>>({});
  const [overlay, setOverlay] = useState<OverlayState | null>(null);
  const activeDlPct = useProgress(activeBuild?._build_key ?? null);

  useEffect(() => {
    loadCatalog();
  }, [port]);

  function applyCatalog(data: { builds?: Build[]; selected_build?: string }) {
    const list = data.builds ?? [];
    setBuilds(list);
    setSelectedKey(data.selected_build ?? "");
    setActiveBuild(prev => {
      return list.find(b => b._build_key === prev?._build_key)
        ?? list.find(b => b._build_key === data.selected_build)
        ?? list.find(b => !b.is_instance && !b._server)
        ?? list[0] ?? null;
    });
  }

  async function loadCatalog(opts: { background?: boolean } = {}) {
    if (!opts.background) setLoading(true);
    try {
      const data = await apiGet<{ builds: Build[]; selected_build: string }>(port, "/library/catalog", 0);
      applyCatalog(data);
    } catch { /* ignore */ }
    finally { if (!opts.background) setLoading(false); }

    if (!opts.background) refreshCatalogFreshness();
  }

  async function refreshCatalogFreshness() {
    try {
      const data = await apiGet<{ builds: Build[]; selected_build: string }>(port, "/library/catalog?fresh=1", 0);
      applyCatalog(data);
    } catch { /* ignore */ }
  }

  async function handleSelect(build: Build) {
    setActiveBuild(build);
    if (build._server) return;
    try {
      await apiPost(port, "/library/select", { build_key: build._build_key });
      setSelectedKey(build._build_key);
    } catch { /* ignore */ }
  }

  function handleDownload(buildKey: string) {
    if (isTracking(buildKey)) return;
    let taskId: string | null = null;
    let startAttempts = 0;
    trackTask(buildKey, async () => {
      if (!taskId) {
        startAttempts++;
        try {
          const res = await apiPost<{ ok: boolean; task_id?: string }>(port, "/library/download", { build_key: buildKey });
          if (res.ok && res.task_id) { taskId = res.task_id; return { started: true }; }
        } catch { /* ignore */ }
        if (startAttempts >= 5) return { state: "error", error: "download_start_failed" };
        return {};
      }
      return await apiGet<TaskStatus>(port, `/task/${taskId}`, 0);
    }, {
      onDone: () => { invalidateCache("/library/catalog"); loadCatalog(); },
    });
  }

  async function handleDelete(buildKey: string) {
    setDeleting(prev => ({ ...prev, [buildKey]: true }));
    try {
      await apiDelete(port, "/library/build", { build_key: buildKey });
      invalidateCache("/library/catalog");
      await loadCatalog();
    } catch { /* ignore */ }
    finally { setDeleting(prev => { const n = { ...prev }; delete n[buildKey]; return n; }); }
  }

  async function handleOpenFolder(build: Build) {
    if (!port) return;
    try {
      const res = await apiGet<{ ok: boolean; path?: string }>(
        port, `/library/build/folder?build_key=${encodeURIComponent(build._build_key)}`, 0
      );
      if (res.ok && res.path) {
        await invoke("plugin:opener|reveal_item_in_dir", { paths: [res.path] }).catch(() => {});
      }
    } catch { /* ignore */ }
  }

  const dlPct = activeDlPct;
  const isDl  = dlPct !== undefined;
  const isDel = activeBuild ? !!deleting[activeBuild._build_key] : false;
  const userInstances = builds.filter(b => b.is_instance);
  const catalogBuilds = builds.filter(b => !b.is_instance);

  return (
    <div className={styles.library}>
      <aside className={styles.sidebar}>
        <div className={styles.catalog} ref={home_scroll}>
          <div className={styles.sidebarSection}>{t("library_tab_builds", "Доступные сборки")}</div>
          <div className={styles.buildList}>
            {!loading && catalogBuilds.length === 0 && (
              <div className={styles.empty}>{t("library_instance_error_build", "Нет доступных сборок")}</div>
            )}
            {catalogBuilds.map(build => (
              <BuildListItem
                key={build._build_key}
                build={build}
                isActive={activeBuild?._build_key === build._build_key}
                isSelected={selectedKey === build._build_key}
                isDeleting={!!deleting[build._build_key]}
                onClick={() => handleSelect(build)}
              />
            ))}
          </div>

          <div className={styles.sidebarSection}>{t("library_tab_instances", "Мои экземпляры")}</div>
          <div className={styles.buildList}>
            {!loading && userInstances.length === 0 && (
              <div className={styles.empty}>{t("library_instances_empty", "Экземпляров пока нет.")}</div>
            )}
            {userInstances.map(build => (
              <BuildListItem
                key={build._build_key}
                build={build}
                isActive={activeBuild?._build_key === build._build_key}
                isSelected={selectedKey === build._build_key}
                isDeleting={!!deleting[build._build_key]}
                onClick={() => handleSelect(build)}
              />
            ))}
          </div>
        </div>
        <button
          className={styles.btnAddInstance}
          onClick={() => setOverlay({ mode: "create" })}
        >
          <span aria-hidden="true">+</span> {t("library_btn_add_instance", "Добавить экземпляр")}
        </button>
      </aside>
      <section className={styles.details} key={activeBuild?._build_key}>
        {loading ? (
          <div className={styles.loading}><LoadingDots label="Загрузка" /></div>
        ) : !activeBuild ? (
          <div className={styles.infoEmpty}>
            <div className={styles.infoEmptyTitle}>{t("library_info_empty_title", "Выберите элемент")}</div>
            <div className={styles.infoEmptyBody}>
              {t("library_info_empty_body", "Нажмите на экземпляр, чтобы его изменить или выбрать.\nЧтобы добавить сборку, нажмите «Добавить экземпляр».")}
            </div>
          </div>
        ) : (
          <>
            <InfoCard build={activeBuild} port={port} />

            <div className={styles.infoActions}>
              <div className={styles.infoBadges}>
                {activeBuild._installed
                  ? <span className={`${styles.badge} ${activeBuild._up_to_date ? styles.badgeOk : styles.badgeWarn}`}>
                      {activeBuild._up_to_date ? t("library_current", "Актуальная") : t("library_outdated", "Устарела")}
                    </span>
                  : <span className={styles.badge}>{t("library_missing", "Не установлена")}</span>
                }
                {activeBuild._server && (
                  <span className={styles.badge}>{t("library_badge_server", "Серверная")}</span>
                )}
              </div>
              {(!activeBuild._installed || !activeBuild._up_to_date) && (
                <button
                  className={styles.btnAccent}
                  onClick={() => handleDownload(activeBuild._build_key)}
                  disabled={isDel || isDl}
                >
                  {isDl ? t("library_btn_downloading", "Скачивается...") : activeBuild._installed ? t("update_btn_install", "Обновить") : t("library_btn_download", "Скачать")}
                </button>
              )}

              {activeBuild.is_instance && activeBuild._installed && (
                <button
                  className={styles.btnPrimary}
                  onClick={() => setOverlay({ mode: "edit", instance: activeBuild })}
                >
                  {t("library_btn_edit_instance", "Изменить")}
                </button>
              )}

              {activeBuild._installed && (
                <button className={styles.btnGhost} onClick={() => handleOpenFolder(activeBuild)}>
                  {t("library_btn_open_folder", "Открыть папку")}
                </button>
              )}

              {activeBuild._installed && (
                <button
                  className={styles.btnSecondary}
                  onClick={() => handleDelete(activeBuild._build_key)}
                  disabled={isDel || isDl}
                >
                  {isDel ? "..." : t("library_instance_delete", "Удалить")}
                </button>
              )}
            </div>
            {isDl && <DownloadProgress id={activeBuild._build_key} />}
          </>
        )}
      </section>
      {overlay && (
        <InstanceOverlay
          mode={overlay.mode}
          instance={overlay.instance}
          builds={builds}
          port={port}
          onClose={() => setOverlay(null)}
          onSaved={loadCatalog}
        />
      )}
    </div>
  );
}
