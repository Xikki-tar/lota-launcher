import { useEffect, useRef, useState } from "react";
import { useBackend, apiGet, backendUrl } from "../lib/BackendContext";
import { useI18n } from "../lib/I18nContext";
import { type Localized, langCode, loc } from "../lib/localized";
import { useOutletContext } from "react-router-dom";
import type { PageContext } from "../components/Layout";
import LoadingDots from "../components/LoadingDots";
import styles from "./Home.module.css";

function newsImageUrl(port: number | null, path: string | undefined): string | null {
  if (!path || !port) return null;
  return backendUrl(port, `/news/image?path=${encodeURIComponent(path)}`);
}

interface NewsItem {
  id?: string;
  type?: string | Localized;
  title?: string | Localized;
  date?: string | Localized;
  body?: string | Localized;
  details?: string | Localized;
  changes?: (string | Localized)[];
  image?: string;
}

interface ActiveBuild {
  name?: string;
  version?: string;
  automatic?: boolean;
  background?: string;
  minecraft?: string;
  loader?: string;
}

function news_changes(item: NewsItem, lang: ReturnType<typeof langCode>) {
  return (item.changes ?? []).map(change => loc(change, lang).trim()).filter(Boolean);
}

function short_change(text: string) {
  const chars = Array.from(text);
  const limit = Math.min(56, Math.floor(chars.length * 0.7));
  const prefix = chars.slice(0, limit).join("");
  const boundary = prefix.lastIndexOf(" ");
  return (boundary > limit / 2 ? prefix.slice(0, boundary) : prefix.trimEnd()) + "…";
}

function NewsCard({ item, port, onOpen }: { item: NewsItem; port: number | null; onOpen: (item: NewsItem) => void }) {
  const { t, language } = useI18n();
  const lang = langCode(language);
  const imgSrc = newsImageUrl(port, item.image);

  const title = loc(item.title, lang) || "—";
  const date = loc(item.date, lang);
  const summary = loc(item.body, lang) || loc(item.details, lang);
  const changes = news_changes(item, lang).slice(0, 3);
  const more = t("news_more", "Читать далее");

  return (
    <article className={styles.card}>
      {imgSrc && (
        <img
          className={styles.thumbnail}
          src={imgSrc}
          alt=""
          loading="lazy"
          onError={event => { event.currentTarget.hidden = true; }}
          key={imgSrc}
        />
      )}
      <div className={styles.copy}>
        <h3 className={styles.cardTitle}>{title}</h3>
        {summary && <p className={styles.cardBody}>{summary}</p>}
        {changes.length > 0 && (
          <ul className={styles.changes} aria-label={t("news_changes", "Список изменений")}>
            {changes.map((change, index) => (
              <li key={index}>{index === 2 ? short_change(change) : change}</li>
            ))}
          </ul>
        )}
        <div className={styles.cardFooter}>
          <button
            className={styles.more}
            aria-label={`${more} — ${title}`}
            aria-haspopup="dialog"
            onClick={() => onOpen(item)}
          >
            {more}
          </button>
          {date && <time>{date}</time>}
        </div>
      </div>
    </article>
  );
}

interface OverlayProps {
  item: NewsItem;
  port: number | null;
  onClose: () => void;
}

function NewsOverlay({ item, port, onClose }: OverlayProps) {
  const { t, language } = useI18n();
  const lang = langCode(language);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = loc(item.details, lang) || loc(item.body, lang);
  const changes = news_changes(item, lang);
  const image = newsImageUrl(port, item.image);
  const date = loc(item.date, lang);
  const close_label = t("btn_close", "Закрыть");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      className={styles.overlay}
      ref={dialog}
      aria-labelledby="news_title"
      onClose={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className={styles.panel}>
        <div className={styles.heading}>
          <h2 id="news_title">{loc(item.title, lang) || "—"}</h2>
          <button aria-label={close_label} title={close_label} onClick={() => dialog.current?.close()}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M4 16L16 4" /></svg>
          </button>
        </div>
        <div className={styles.story} tabIndex={0}>
          {image && <img src={image} alt="" onError={event => { event.currentTarget.hidden = true; }} />}
          {date && <time>{date}</time>}
          {body && <p>{body}</p>}
          {changes.length > 0 && (
            <>
              <h3>{t("news_changes", "Список изменений")}</h3>
              <ul className={styles.changes}>
                {changes.map((change, index) => <li key={index}>{change}</li>)}
              </ul>
            </>
          )}
          <button onClick={() => dialog.current?.close()}>{close_label}</button>
        </div>
      </div>
    </dialog>
  );
}

export default function Home() {
  const port = useBackend();
  const { t } = useI18n();
  const { home_scroll, play_button, play_status } = useOutletContext<PageContext>();
  const news_section = useRef<HTMLElement>(null);
  const [build, set_build] = useState<ActiveBuild>({});
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<NewsItem | null>(null);

  useEffect(() => { loadNews(); }, [port]);

  useEffect(() => {
    let active = true;
    async function load_build() {
      for (const path of ["/library/active", "/library/active?fresh=1"]) {
        try {
          const result = await apiGet<ActiveBuild>(port, path, 0);
          if (!active) return;
          if (result.name) set_build(result);
        } catch {
          if (!active) return;
        }
      }
    }
    load_build();
    return () => { active = false; };
  }, [port]);

  async function loadNews() {
    setLoading(true);
    try {
      const data = await apiGet<{ items?: NewsItem[] }>(port, "/news", 0);
      setNews(data?.items ?? []);
    } catch {
      setNews([]);
    } finally {
      setLoading(false);
    }
    refreshNewsFreshness();
  }

  async function refreshNewsFreshness() {
    try {
      const data = await apiGet<{ items?: NewsItem[] }>(port, "/news?fresh=1", 0);
      if (data?.items) setNews(data.items);
    } catch { /* ignore */ }
  }

  const name = build.name?.trim() || "Lota";
  const suffix = build.loader && build.minecraft ? ` ${build.loader}${build.minecraft}`.toLowerCase() : "";
  const title = suffix && name.toLowerCase().endsWith(suffix) ? name.slice(0, -suffix.length) : name;
  const title_size = Math.min(7, 68 / title.length);
  const subtitle = [
    build.version && `v${String(build.version).replace(/^v/i, "")}`,
    build.loader,
    build.minecraft,
  ].filter(Boolean).join(" · ");

  return (
    <>
      <div className={styles.page} ref={home_scroll}>
        <div className={styles.content}>
          <section className={styles.banner}>
            {port && build.background && (
              <img
                className={styles.landscape}
                key={build.background}
                src={backendUrl(port, `/library/image?path=${encodeURIComponent(build.background)}`)}
                alt=""
                onError={event => { event.currentTarget.hidden = true; }}
              />
            )}
            <div className={styles.build}>
              <small>{build.automatic || !build.name
                ? t("home_auto", "Автовыбор сборки")
                : t("home_selected", "Выбранная сборка")}</small>
              <h1 title={name} style={{ fontSize: `clamp(24px, ${title_size}vw, min(8vh, 74px))` }}>{title}</h1>
              <p title={subtitle}>{subtitle}</p>
              {play_button}
            </div>
          </section>
          {play_status}
          <section className={styles.news} ref={news_section}>
            <h2>
              <button onClick={() => news_section.current?.scrollIntoView({ block: "start" })}>
                {t("news_title", "Новости")}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 6 7 7 7-7m-14 7 7 7 7-7" /></svg>
              </button>
            </h2>
            {loading ? (
              <div className={styles.empty}><LoadingDots label={t("loading", "Загрузка")} /></div>
            ) : news.length === 0 ? (
              <div className={styles.empty}>{t("news_empty", "Новостей пока нет.")}</div>
            ) : (
              news.map((item, i) => <NewsCard key={item.id ?? i} item={item} port={port} onOpen={setSelected} />)
            )}
          </section>
        </div>
      </div>
      {selected && (
        <NewsOverlay item={selected} port={port} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
