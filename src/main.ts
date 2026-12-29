import "@fontsource/alegreya-sans/latin-400.css";
import "@fontsource/alegreya-sans/latin-500.css";
import "@fontsource/alegreya-sans/latin-500-italic.css";
import "@fontsource/alegreya-sans/latin-800.css";
import "./style.css";
import { startApp } from "./app.ts";

function deviceStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked by the browser
  }
}

void startApp(document.getElementById("app")!, deviceStorage());
