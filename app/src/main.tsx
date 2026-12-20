import ReactDOM from "react-dom/client";
import App from "./App";
import "./App.css";

function disable_context_menu(event: MouseEvent) {
  event.preventDefault();
}

document.addEventListener("contextmenu", disable_context_menu, true);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <App />,
);
