import "@fontsource-variable/national-park/wght.css";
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
