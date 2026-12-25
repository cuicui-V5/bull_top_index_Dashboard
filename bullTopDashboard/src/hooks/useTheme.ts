import { useCallback, useEffect, useState } from "react";
import type { ThemeMode } from "@/types/market";

const STORAGE_KEY = "theme";

function readInitialMode(): ThemeMode {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored === "dark" || stored === "light" || stored === "system") {
            return stored;
        }
    } catch {
        // Ignore storage errors
    }
    return "dark";
}

function getSystemPrefersDark(): boolean {
    if (typeof window === "undefined" || !window.matchMedia) return true;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function useTheme() {
    const [mode, setModeState] = useState<ThemeMode>(readInitialMode);
    const [systemDark, setSystemDark] = useState<boolean>(getSystemPrefersDark);

    const isDark = mode === "dark" || (mode === "system" && systemDark);

    useEffect(() => {
        const root = document.documentElement;
        if (isDark) {
            root.classList.add("dark");
        } else {
            root.classList.remove("dark");
        }
    }, [isDark]);

    // Respond to OS color-scheme changes dynamically (Modern Web Guidance)
    useEffect(() => {
        if (typeof window === "undefined" || !window.matchMedia) return;
        const mq = window.matchMedia("(prefers-color-scheme: dark)");
        const handleChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
        mq.addEventListener("change", handleChange);
        return () => mq.removeEventListener("change", handleChange);
    }, []);

    const setMode = useCallback((next: ThemeMode) => {
        setModeState(next);
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch {
            // Ignore storage errors
        }
    }, []);

    const toggleTheme = useCallback(() => {
        setMode(isDark ? "light" : "dark");
    }, [isDark, setMode]);

    return { mode, isDark, setMode, toggleTheme };
}
