import { Component, ErrorInfo, ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useI18n } from "../lib/I18nContext";
import styles from "./ErrorBoundary.module.css";

interface BoundaryProps {
  children: ReactNode;
  resetKey: string;
}

interface BoundaryState {
  error: Error | null;
  componentStack: string;
}

interface FallbackProps {
  error: Error;
  componentStack: string;
  onRetry: () => void;
}

function ErrorFallback({ error, componentStack, onRetry }: FallbackProps) {
  const { t } = useI18n();
  const trace = [error.stack || error.message || error.name, componentStack.trim()].filter(Boolean).join("\n\n");
  return (
    <main className={styles.root} role="alert">
      <section>
        <h1>{t("render_error_title", "Что-то пошло не так")}</h1>
        <p>{t("render_error_hint", "Не удалось показать страницу. Попробуй ещё раз или перезагрузи интерфейс.")}</p>
        <details>
          <summary>{t("play_error_details", "Подробности ошибки")}</summary>
          <pre tabIndex={0}>{trace}</pre>
        </details>
        <footer>
          <button onClick={onRetry}>{t("btn_retry", "Попробовать снова")}</button>
          <button onClick={() => window.location.reload()}>{t("btn_reload", "Перезагрузить")}</button>
        </footer>
      </section>
    </main>
  );
}

class Boundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null, componentStack: "" };

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? "" });
  }

  componentDidUpdate(prev: BoundaryProps) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.reset();
  }

  reset = () => this.setState({ error: null, componentStack: "" });

  render() {
    if (!this.state.error) return this.props.children;
    return <ErrorFallback error={this.state.error} componentStack={this.state.componentStack} onRetry={this.reset} />;
  }
}

export default function ErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  return <Boundary resetKey={location.pathname}>{children}</Boundary>;
}
