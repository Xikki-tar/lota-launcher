import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useBackend, apiGet, apiPost, apiDelete, invalidateCache, backendUrl } from "../lib/BackendContext";
import { useI18n } from "../lib/I18nContext";
import { type Localized, langCode, loc } from "../lib/localized";
import { trackTask, isTracking, useProgress } from "../lib/progressStore";
import type { PageContext } from "../components/Layout";
import Picker from "../components/Picker";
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
  const dialog = useRef<HTMLDialogElement>(null);

  const sourceBuilds = builds.filter(b => !b.is_instance && !b._server);

  const [source_key, set_source_key] = useState(sourceBuilds[0]?._build_key);
  const build_index = sourceBuilds.findIndex(build => build._build_key === source_key);
  const source = mode === "edit" ? instance : sourceBuilds[build_index];
  const [draft_name, set_name] = useState<string>();
  const [draft_desc, set_desc] = useState<string>();
  const [draft_image, set_image] = useState<string>();
  const name = draft_name ?? source?.name ?? "";
  const desc = draft_desc ?? loc(source?.description, lang);
  const image = draft_image ?? source?.image ?? "";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  async function handleSubmit() {
    if (!name.trim()) { setErr(t("library_instance_error_name", "Введите название экземпляра.")); return; }
    if (!source) { setErr(t("library_instance_error_build", "Нет доступных сборок.")); return; }
    setBusy(true); setErr("");
    try {
      const fields = { name: name.trim(), description: desc.trim(), image: image.trim() };
      const result = mode === "create"
        ? await apiPost<{ ok: boolean }>(port, "/library/instance/create", {
            ...fields, build: source, _source_build_id: source.id,
          })
        : await apiPost<{ ok: boolean }>(port, "/library/instance/update", { ...fields, id: source.id });
      if (!result.ok) throw new Error("instance_save_failed");
      invalidateCache("/library/catalog");
      onSaved();
      onClose();
    } catch { setErr(t("instance_save_failed", "Не удалось сохранить экземпляр.")); }
    finally { setBusy(false); }
  }

  async function handleDelete() {
    if (!instance) return;
    setBusy(true);
    try {
      const result = await apiDelete<{ ok: boolean }>(port, "/library/instance", { id: instance.id });
      if (!result.ok) throw new Error("instance_delete_failed");
      invalidateCache("/library/catalog");
      onSaved();
      onClose();
    } catch { setErr(t("instance_delete_failed", "Не удалось удалить экземпляр.")); }
    finally { setBusy(false); }
  }

  async function onImageFile() {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (typeof path === "string") set_image(path);
  }

  return (
    <dialog ref={dialog} className={styles.instancePanel} aria-labelledby="instance_title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => { if (!busy && event.target === event.currentTarget) onClose(); }}>
      <form onSubmit={event => { event.preventDefault(); if (!busy) handleSubmit(); }}>
        <h2 id="instance_title">{mode === "create"
          ? t("library_instance_title", "Новый экземпляр")
          : t("instance_edit_title", "Изменить экземпляр")}</h2>
        <fieldset disabled={busy}>
          {mode === "create" && (
            <div>
              <label id="build_label" htmlFor="build_picker">{t("library_instance_build", "Версия сборки")}</label>
              <Picker id="build" options={sourceBuilds.map(b => [b.name, b.version].filter(Boolean).join(" · "))}
                selected={build_index} choose={index => set_source_key(sourceBuilds[index]._build_key)} empty={t("library_instance_error_build", "Нет доступных сборок")} />
            </div>
          )}
          <div>
            <label htmlFor="instance_name">{t("library_instance_name", "Название")}</label>
            <input id="instance_name" value={name} autoFocus
              onChange={event => set_name(event.target.value)} />
          </div>
          <div>
            <label htmlFor="instance_desc">{t("library_instance_desc", "Описание")}</label>
            <textarea id="instance_desc" rows={3} value={desc}
              onChange={event => set_desc(event.target.value)} />
          </div>
          <div>
            <label htmlFor="instance_image">{t("library_instance_image", "Картинка")}</label>
            <div className={styles.instanceRow}>
              <input id="instance_image" value={image}
                onChange={event => set_image(event.target.value)} />
              <button type="button" className={styles.ghostBtn} onClick={onImageFile}>{t("library_instance_browse", "Обзор")}</button>
            </div>
          </div>
        </fieldset>
        {err && <div role="alert" className={styles.instanceError}>{err}</div>}
        <footer>
          {mode === "edit" && (
            <button type="button" className={styles.btnSecondary} onClick={handleDelete} disabled={busy}>
              {t("library_instance_delete", "Удалить")}
            </button>
          )}
          <button type="button" className={styles.ghostBtn} onClick={onClose} disabled={busy}>
            {t("library_instance_cancel", "Отмена")}
          </button>
          <button type="submit" className={styles.btnAccent} disabled={busy || !source}>
            {busy ? "…" : mode === "create" ? t("library_instance_create", "Создать") : t("library_instance_save", "Сохранить")}
          </button>
        </footer>
      </form>
    </dialog>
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
