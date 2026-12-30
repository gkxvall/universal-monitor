import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { startDisplay } from "./display";
import { startShare } from "./share";

function route() {
  const [name, code = ""] = location.hash.slice(1).split("=");
  const page = name === "display" || name === "share" ? name : "home";
  for (const el of document.querySelectorAll<HTMLElement>("[data-page]")) el.hidden = el.dataset.page !== page;
  document.body.dataset.at = page;
  scrollTo(0, 0);
  if (page === "display") void startDisplay();
  if (page === "share") {
    startShare(code);
    if (document.getElementById("share")!.dataset.state === "join") document.getElementById("code-input")!.focus();
  }
}

addEventListener("hashchange", route);
route();
