/** Light and dark. The script in index.html applies the saved choice before the first paint; this keeps it up to date. */
import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { cx } from "./ui.tsx";

type Choice = "device" | "light" | "dark";
const KEY = "stellar-trust.theme";
const device = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

const choice = (): Choice => {
  const v = localStorage.getItem(KEY);
  return v === "light" || v === "dark" ? v : "device";
};
const isDark = () => (choice() === "device" ? device.matches : choice() === "dark");

function apply() {
  document.documentElement.dataset.theme = isDark() ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isDark() ? "#0c1526" : "#ffffff");
  listeners.forEach((f) => f());
}
function choose(c: Choice) {
  if (c === "device") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, c);
  apply();
}
device.addEventListener("change", apply);
// Another tab changed it.
addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) apply(); });

export const onTheme = (f: () => void) => {
  listeners.add(f);
  return () => { listeners.delete(f); };
};

export function ThemeToggle({ className, label }: { className?: string; label?: boolean }) {
  const dark = useSyncExternalStore(onTheme, isDark);
  const Icon = dark ? Sun : Moon;
  const text = dark ? "Light mode" : "Dark mode";
  return (
    <button type="button" aria-label={label ? undefined : text} title={label ? undefined : text} onClick={() => choose(dark ? "light" : "dark")} className={className}>
      <Icon className={label ? "size-5" : "size-4"} aria-hidden />{label && text}
    </button>
  );
}

const CHOICES: [Choice, string][] = [["device", "Match device"], ["light", "Light"], ["dark", "Dark"]];
export function ThemeChoice() {
  const now = useSyncExternalStore(onTheme, choice);
  return (
    <div role="group" aria-label="Appearance" className="grid w-full max-w-sm grid-cols-3 gap-1 rounded-full bg-canvas p-1 ring-1 ring-inset ring-line">
      {CHOICES.map(([c, text]) => (
        <button key={c} type="button" aria-pressed={now === c} onClick={() => choose(c)} className={cx("min-h-11 rounded-full px-1 text-sm lg:min-h-9", now === c ? "bg-fill font-medium text-on-fill" : "text-muted hover:text-ink")}>{text}</button>
      ))}
    </div>
  );
}
