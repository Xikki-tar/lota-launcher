import { useEffect, useRef, useState } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import TitleBar from "./components/TitleBar";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Home from "./pages/Home";
import Library from "./pages/Library";
import Settings from "./pages/Settings";
import Account from "./pages/Account";
import Friends from "./pages/Friends";
import ErrorBoundary from "./components/ErrorBoundary";
import UpdateDialog from "./components/UpdateDialog";
import { BackendProvider, backendHeaders, setBackendKey } from "./lib/BackendContext";
import { I18nProvider } from "./lib/I18nContext";
import { checkForUpdate, isInAppUpdateMode, type UpdateCheckResult } from "./lib/update";
import failure from "./components/ErrorBoundary.module.css";
import "./App.css";

type AppState = "loading" | "failed" | "login" | "main";

async function resolveKey(): Promise<string> {
  const envKey = String(import.meta.env.VITE_BACKEND_KEY ?? "");
  if (envKey) return envKey;
  return invoke<string>("backend_key");
}

async function resolvePort(): Promise<number> {
  // дев: порт из env, продакшн: tauri стартует питон и отдаёт порт
  const envPort = Number(import.meta.env.VITE_BACKEND_PORT);
  if (envPort) return envPort;

  return invoke<number>("backend_start");
}

export default function App() {
  const [state, setState] = useState<AppState>("loading");
  const [startupError, setStartupError] = useState("");
  const [backendPort, setBackendPort] = useState<number | null>(null);
  const update_shown = useRef(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [displayVersion, setDisplayVersion] = useState("");

  useEffect(() => {
    initApp();
    invoke<string>("get_display_version").then(setDisplayVersion).catch(() => {});
  }, []);

  useEffect(() => {
    if (state !== "main") return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const version = await getVersion();
        const info = await checkForUpdate(backendPort, version);
        if (active && !update_shown.current && isInAppUpdateMode(info.mode) && info.update_available && info.url) setUpdateInfo(info);
      } catch { /* ignore — silent background check */ }
    }, 3000);
    return () => { active = false; clearTimeout(timer); };
  }, [state, backendPort]);

  async function initApp() {
    setState("loading");
    try {
      setBackendKey(await resolveKey());
      const port = await resolvePort();
      console.log("[App] port resolved:", port);
      setBackendPort(port);
      const res = await fetch(`http://127.0.0.1:${port}/auth/load`, { headers: backendHeaders() });
      if (!res.ok) throw new Error(`auth/load: HTTP ${res.status}`);
      const auth = await res.json();
      console.log("[App] auth/load →", JSON.stringify(auth));
      setState(auth?.token ? "main" : "login");
    } catch (e) {
      console.error("[App] initApp failed:", e);
      setStartupError(e instanceof Error ? e.message : String(e));
      setState("failed");
    }
  }

  if (state === "loading") {
    return (
      <div className="app">
        <TitleBar version={displayVersion ? `v${displayVersion}` : undefined} />
        <main className="splash" role="status" aria-label="Загрузка Lota Launcher">
          <div className="splashBrand">
            <img src="/logo.png" alt="" draggable={false} />
            <strong>Lota Launcher</strong>
            <div className="splashPixels" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          </div>
        </main>
      </div>
    );
  }

  if (state === "failed") {
    return (
      <div className="app">
        <TitleBar version={displayVersion ? `v${displayVersion}` : undefined} />
        <main className={failure.root} role="alert">
          <section>
            <h1>Не удалось запустить лаунчер</h1>
            <p>Не удалось получить данные от фонового процесса. Попробуй ещё раз.</p>
            {startupError && (
              <details>
                <summary>Подробности ошибки</summary>
                <pre tabIndex={0}>{startupError}</pre>
              </details>
            )}
            <footer>
              <button onClick={initApp}>Повторить</button>
            </footer>
          </section>
        </main>
      </div>
    );
  }

  return (
    <BackendProvider value={backendPort}>
      <I18nProvider>
      <HashRouter>
        <div className="app">
          <TitleBar version={displayVersion ? `v${displayVersion}` : undefined} />
          <div className="content">
            <ErrorBoundary>
            <Routes>
              <Route
                path="/login"
                element={state === "main"
                  ? <Navigate to="/home" replace />
                  : <Login onLogin={() => setState("main")} />}
              />
              <Route element={<Layout onLogout={() => setState("login")} />}>
                <Route path="/home" element={<Home />} />
                <Route path="/library" element={<Library />} />
                <Route path="/settings" element={<Settings on_update={info => { update_shown.current = true; setUpdateInfo(info); }} />} />
                <Route path="/account" element={<Account />} />
                <Route path="/friends" element={<Friends />} />
              </Route>
              <Route path="*" element={<Navigate to={state === "main" ? "/home" : "/login"} replace />} />
            </Routes>
            </ErrorBoundary>
          </div>
        </div>
        {updateInfo && (
          <UpdateDialog port={backendPort} info={updateInfo} onClose={() => setUpdateInfo(null)} />
        )}
      </HashRouter>
      </I18nProvider>
    </BackendProvider>
  );
}
