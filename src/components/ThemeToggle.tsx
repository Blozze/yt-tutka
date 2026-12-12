"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "yt-tutka-theme";

export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      const initialTheme: "light" | "dark" = stored === "dark" ? "dark" : "light";
      setTheme(initialTheme);
      document.documentElement.classList.toggle("dark", initialTheme === "dark");
    } catch {
      setTheme("light");
      document.documentElement.classList.remove("dark");
    }
  }, []);

  const isDark = theme === "dark";

  function toggleTheme() {
    const nextTheme: "light" | "dark" = isDark ? "light" : "dark";
    setTheme(nextTheme);
    document.documentElement.classList.toggle("dark", nextTheme === "dark");
    try {
      localStorage.setItem(STORAGE_KEY, nextTheme);
    } catch {
      // Selaustila ilman localStorage-oikeutta
    }
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Vaihda vaaleaan teemaan" : "Vaihda tummaan teemaan"}
      title={isDark ? "Vaihda vaaleaan tilaan" : "Vaihda tummaan tilaan"}
      className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A] dark:border-[#1E293B] dark:bg-[#151E32] dark:text-[#94A3B8] dark:hover:border-[#334155] dark:hover:text-[#F8FAFC] transition-colors shrink-0"
    >
      {isDark ? (
        <>
          <Sun className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden lg:inline">Vaalea</span>
        </>
      ) : (
        <>
          <Moon className="h-3.5 w-3.5 text-[#475569]" />
          <span className="hidden lg:inline">Tumma</span>
        </>
      )}
    </button>
  );
}
