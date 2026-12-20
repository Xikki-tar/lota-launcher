import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useBackend, apiGet, apiPost, backendUrl } from "../lib/BackendContext";
import { useI18n } from "../lib/I18nContext";
import type { PageContext } from "../components/Layout";
import LoadingDots from "../components/LoadingDots";
import styles from "./Friends.module.css";
import { isAppHidden } from "../lib/appVisibility";

const RANK_GRADIENTS: Record<number, [string, string]> = {
  1: ["#269ff5", "#005eff"],
  2: ["#fff600", "#9e9300"],
  3: ["#e26bff", "#06ff76"],
  4: ["#c8ff6b", "#9fc1ff"],
  5: ["#d363ff", "#7600b0"],
  6: ["#0e2f29", "#79d8bb"],
  7: ["#00719a", "#5ce8f4"],
  8: ["#6112f4", "#4c168e"],
  9: ["#ffb300", "#ff3d00"],
};

const RANK_TAGS: Record<number, string> = {
  1: "Б", 2: "А", 3: "И", 4: "Т", 5: "Eld", 6: "Jr", 7: "Tm", 8: "Drk", 9: "Own",
};

function formatDt(value: string | undefined): string {
  if (!value) return "";
  try {
    const dt = new Date(value.replace("Z", "+00:00"));
    if (isNaN(dt.getTime())) return value;
    const d = dt.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
    const t = dt.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    return `${d} ${t}`;
  } catch { return value; }
}

interface FriendUser {
  id?: number;
  username?: string;
  online?: boolean;
  status?: string;
  sub_level?: number;
  joined_at?: string;
}

interface FriendEntry {
  user?: FriendUser;
  id?: number;
  username?: string;
  online?: boolean;
  status?: string;
  sub_level?: number;
  joined_at?: string;
  created_at?: string;
}

interface FriendsResponse {
  friends?: FriendEntry[];
  incoming?: FriendEntry[];
  outgoing?: FriendEntry[];
}

type Tab = keyof FriendsResponse;

function extractUser(entry: FriendEntry): FriendUser {
  return entry.user?.id || entry.user?.username ? entry.user : entry;
}

function FriendCard({ entry, src, actions }: {
  entry: FriendEntry; src?: string; actions: React.ReactNode;
}) {
  const user = extractUser(entry);
  const name = user.username || "—";
  const date = formatDt(entry.created_at ?? user.joined_at);
  const level = user.sub_level ?? 0;
  const colors = RANK_GRADIENTS[level];
  const [loaded, set_loaded] = useState("");
  return (
    <div className={styles.row}>
      <span className={styles.avatar} aria-hidden="true">
        {(!src || loaded !== src) && name[0].toUpperCase()}
        {src && <img key={src} src={src} loading="lazy" alt="" onLoad={() => set_loaded(src)}
          onError={event => { event.currentTarget.hidden = true; }} />}
      </span>
      <div className={styles.details}>
        <div className={styles.name}>
          <span>{name}</span>
          {colors && <small style={{ background: `linear-gradient(120deg, ${colors.join(",")})`,
            color: [5, 6, 8].includes(level) ? "#fff" : "#101010" }}>{RANK_TAGS[level]}</small>}
        </div>
        {date && <time>{date}</time>}
      </div>
      {actions}
    </div>
  );
}

function FriendForm({ port, onSuccess }: {
  port: number | null; onSuccess: () => void;
}) {
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function handleSend() {
    const nick = username.trim();
    if (busy) return;
    if (!nick) { setStatusMsg(t("friends_search_placeholder", "Введите никнейм.")); return; }
    setBusy(true); setStatusMsg(t("friends_action_sending", "Отправляю запрос..."));
    try {
      const res = await apiPost<{ ok: boolean; status: number; data: Record<string, unknown> }>(
        port, "/friends/request", { username: nick }
      );
      setBusy(false);
      if (!res || res.status === 0) { setStatusMsg(t("toast_no_connection", "Нет подключения к серверу.")); return; }
      if (res.ok) { setUsername(""); setStatusMsg(""); onSuccess(); return; }
      const err = String((res.data as Record<string, unknown>)?.error ?? "").toLowerCase();
      const map: Record<string, string> = {
        user_not_found:       t("friends_search_not_found", "Пользователь не найден."),
        already_friends:      t("friends_error_already_friends", "Этот пользователь уже у тебя в друзьях."),
        request_already_sent: t("friends_error_request_sent", "Заявка уже отправлена."),
        cannot_friend_self:   t("friends_error_self", "Нельзя отправить заявку самому себе."),
        cannot_add_self:      t("friends_error_self", "Нельзя отправить заявку самому себе."),
        self_request:         t("friends_error_self", "Нельзя отправить заявку самому себе."),
      };
      setStatusMsg(map[err] ?? t("error_server", "Ошибка сервера."));
    } catch { setBusy(false); setStatusMsg(t("toast_no_connection", "Нет подключения к серверу.")); }
  }

  return (
    <form className={styles.request} onSubmit={event => { event.preventDefault(); handleSend(); }}>
      <label htmlFor="friend_name">{t("friends_nav_add", "Добавить друга")}</label>
      <input id="friend_name" placeholder={t("friends_search_placeholder", "Введите никнейм")}
        value={username} onChange={event => { setUsername(event.target.value); setStatusMsg(""); }} disabled={busy} />
      <button className={styles.primary} disabled={busy || !username.trim()}>
        {t("friends_add_dialog_confirm", "Отправить")}
      </button>
      {statusMsg && <div role="status">{statusMsg}</div>}
    </form>
  );
}

const icons = {
  requests: "M3 5h18v14H3zM3 6l9 7 9-7",
  friends: "M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 4a4 4 0 0 1 0 8m2 2a5 5 0 0 1 4 5v2",
  incoming: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  outgoing: "M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5",
};

export default function Friends() {
  const port = useBackend();
  const { t } = useI18n();
  const { home_scroll } = useOutletContext<PageContext>();
  const [data, setData] = useState<FriendsResponse>({});
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("friends");
  const requests = tab !== "friends";
  const request_panel = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [query, set_query] = useState("");
  const [offline, set_offline] = useState(false);
  const [failed, set_failed] = useState(false);
  const [heads, set_heads] = useState<Record<string, string>>({});
  const revision = useRef(0);
  const entries = data[tab] ?? [];
  const names = JSON.stringify([...new Set(entries.map(entry => extractUser(entry).username).filter(Boolean))].sort());

  useEffect(() => {
    if (!port) return;
    load();
    const timer = setInterval(() => { if (!isAppHidden()) load(); }, 7_000);
    return () => { clearInterval(timer); revision.current++; };
  }, [port]);

  useEffect(() => {
    if (!port || names === "[]") return;
    let cancelled = false;
    const players: string[] = JSON.parse(names);
    async function load_heads() {
      const result = {};
      try {
        for (let i = 0; i < players.length && !cancelled; i += 50) {
          const response = await apiPost<{ heads: Record<string, string> }>(
            port, "/friends/profiles", { players: players.slice(i, i + 50) }
          );
          Object.assign(result, response.heads);
        }
        if (!cancelled) set_heads(result);
      } catch {
        return;
      }
    }
    load_heads();
    const timer = setInterval(() => { if (!isAppHidden()) load_heads(); }, 120_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [port, names]);

  async function load() {
    const current = ++revision.current;
    try {
      const res = await apiGet<{ ok: boolean; data?: { result?: FriendsResponse } }>(port, "/friends", 0);
      if (current !== revision.current) return;
      const result = res.data?.result;
      if (!res.ok || !result) { set_offline(true); return; }
      set_offline(false);
      setData({
        friends: Array.isArray(result.friends) ? result.friends : [],
        incoming: Array.isArray(result.incoming) ? result.incoming : [],
        outgoing: Array.isArray(result.outgoing) ? result.outgoing : [],
      });
    } catch { if (current === revision.current) set_offline(true); }
    finally { if (current === revision.current) setLoading(false); }
  }

  function switchTab(next: Tab) {
    setTab(next);
    set_query("");
    set_failed(false);
    home_scroll.current?.scrollTo({ top: 0 });
  }

  async function doAction(id: number | undefined, action?: "accept" | "decline") {
    if (!id || busy) return;
    setBusy(true);
    set_failed(false);
    try {
      const res = await apiPost<{ ok: boolean }>(port, action ? "/friends/respond" : "/friends/remove",
        { friend_user_id: id, action });
      set_failed(!res.ok);
      await load();
    } catch { set_failed(true); }
    finally { setBusy(false); }
  }

  const titles = {
    friends: t("friends_nav_friends", "Друзья"),
    requests: t("friends_nav_requests", "Заявки"),
    incoming: t("friends_section_incoming", "Входящие"),
    outgoing: t("friends_section_outgoing", "Исходящие"),
  };
  const empty = {
    friends: t("friends_empty_friends", "Список друзей пока пуст."),
    incoming: t("friends_empty_incoming", "Входящих заявок нет."),
    outgoing: t("friends_empty_outgoing", "Исходящих заявок нет."),
  };
  const filter = query.trim().toLowerCase();
  const visible = entries.filter(entry => !filter || extractUser(entry).username?.toLowerCase().includes(filter));
  const placeholder = t("friends_filter", "Поиск по нику");

  return (
    <main className={styles.friends}>
      <aside>
        <div className={styles.label}>{t("friends_sidebar_title", "Управление")}</div>
        {(["friends", "requests"] as const).map(key => (
          <button key={key} aria-pressed={key === "requests" ? requests : !requests}
            onClick={() => switchTab(key === "friends" ? "friends" : "incoming")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[key]} /></svg>
            {titles[key]}<span>{key === "friends" ? data.friends?.length ?? "—" : data.incoming?.length ?? "—"}</span>
          </button>
        ))}
      </aside>
      <section>
        <div ref={request_panel} hidden={!requests}>
          <FriendForm port={port} onSuccess={() => {
            if (request_panel.current && !request_panel.current.hidden) switchTab("outgoing");
            load();
          }} />
        </div>
        <div className={styles.toolbar}>
          {requests ? (
            <div className={styles.directions} role="group" aria-label={titles.requests}>
              {(["incoming", "outgoing"] as const).map(key => (
                <button key={key} aria-pressed={tab === key} onClick={() => switchTab(key)}>
                  {titles[key]}<span>{data[key]?.length ?? "—"}</span>
                </button>
              ))}
            </div>
          ) : <h1>{t("friends_tab_friends", "Список друзей")}</h1>}
          <label>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
            <input type="search" aria-label={placeholder} placeholder={placeholder} value={query}
              onChange={event => { set_query(event.target.value); home_scroll.current?.scrollTo({ top: 0 }); }} />
          </label>
        </div>
        {(offline || failed) && <div role="alert">{offline ? t("toast_no_connection", "Нет подключения к серверу.") : t("error_server", "Ошибка сервера.")}</div>}
        <div className={styles.list} ref={home_scroll}>
          {loading ? <div className={styles.empty}><LoadingDots /></div> : visible.length ? visible.map(entry => {
            const user = extractUser(entry);
            const hash = heads[user.username ?? ""];
            return (
              <FriendCard key={user.id ?? user.username} entry={entry}
                src={hash ? backendUrl(port, "/friends/head/" + hash) : undefined}
                actions={<>
                  {tab === "incoming" && <button className={styles.primary} disabled={busy || !user.id}
                    onClick={() => doAction(user.id, "accept")}>{t("friends_accept", "Принять")}</button>}
                  <button disabled={busy || !user.id} onClick={() => doAction(user.id, tab === "incoming" ? "decline" : undefined)}>
                    {tab === "incoming" ? t("friends_decline", "Отклонить") :
                      tab === "friends" ? t("friends_remove", "Удалить") : t("friends_cancel", "Отменить")}
                  </button>
                </>} />
            );
          }) : !offline && (
            <div className={styles.empty}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[tab]} /></svg>
              {filter ? t("friends_search_not_found", "Пользователь не найден.") : empty[tab]}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
