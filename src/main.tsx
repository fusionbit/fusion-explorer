import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

const root = document.getElementById("root") as HTMLElement;

function renderApp() {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

// Give the splash a brief moment on fast launches. Slow launches already spent
// that time loading the app, and reduced-motion users can continue immediately.
const splashDelay = 700 - performance.now();
if (splashDelay > 0 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  window.setTimeout(renderApp, splashDelay);
} else {
  renderApp();
}
