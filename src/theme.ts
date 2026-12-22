import { useState } from "react";

const KEY = "gorunum";
const isDark = () => document.documentElement.dataset.theme === "dark";

/** Telefonda uygulamanın üstündeki çubuk da görünüme uysun. */
function showBar(dark: boolean) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#151b1f" : "#ffffff");
}
showBar(isDark());

/** Koyu görünüm bu cihazda hatırlanır; ilk boyamadan önce index.html uygular. */
export function useDark(): [boolean, () => void] {
  const [dark, setDark] = useState(isDark);
  return [dark, () => {
    const next = !isDark();
    if (next) document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    showBar(next);
    try { localStorage.setItem(KEY, next ? "dark" : "light"); } catch { /* gizli pencerede saklanamaz */ }
    setDark(next);
  }];
}
