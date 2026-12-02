import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useMemo,
} from "react";
import type { ColorPalette, ThemeMode } from "../../electron/preload/types";
import { getStoredTheme, persistTheme } from "../services/api";
import { api } from "../services/api";

const THEME_STORAGE_KEY = "cotizfy_theme";
const PALETTE_STORAGE_KEY = "cotizfy_palette";
const DATA_PALETTES: Record<ColorPalette, string[]> = {
  classic: [
    "#0d9488",
    "#2563eb",
    "#f59e0b",
    "#8b5cf6",
    "#ec4899",
    "#14b8a6",
    "#f97316",
    "#64748b",
    "#84cc16",
    "#06b6d4",
  ],
  bolton: ["#1032CF", "#E06D22"],
};

interface ThemeContextType {
  theme: ThemeMode;
  effectiveTheme: "light" | "dark";
  palette: ColorPalette;
  dataColors: string[];
  setTheme: (theme: ThemeMode) => void;
  setPalette: (palette: ColorPalette) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null;
      if (saved === "light" || saved === "dark" || saved === "system") {
        return saved;
      }
    }
    return "system";
  });

  const [systemIsDark, setSystemIsDark] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  });
  const [palette, setPaletteState] = useState<ColorPalette>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(PALETTE_STORAGE_KEY);
      if (saved === "classic" || saved === "bolton") return saved;
    }
    return "classic";
  });

  // Calculate actual rendered theme
  const effectiveTheme: "light" | "dark" = useMemo(() => {
    if (theme === "dark") return "dark";
    if (theme === "light") return "light";
    return systemIsDark ? "dark" : "light";
  }, [theme, systemIsDark]);

  // Apply .dark class to root html element
  useEffect(() => {
    const root = document.documentElement;
    if (effectiveTheme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [effectiveTheme]);

  useEffect(() => {
    document.documentElement.dataset.palette = palette;
  }, [palette]);

  // Listen to OS system color-scheme changes
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemIsDark(e.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    api
      .getAppPalette()
      .then((stored) => {
        if (stored === "classic" || stored === "bolton") {
          setPaletteState(stored);
          localStorage.setItem(PALETTE_STORAGE_KEY, stored);
        }
      })
      .catch((err) => console.warn("Could not load app color palette:", err));
  }, []);

  // Sync preference with SQLite on startup
  useEffect(() => {
    getStoredTheme().then((stored) => {
      if (
        stored &&
        (stored === "light" || stored === "dark" || stored === "system")
      ) {
        setThemeState((current) => {
          if (current !== stored) {
            localStorage.setItem(THEME_STORAGE_KEY, stored);
            return stored;
          }
          return current;
        });
      }
    });
  }, []);

  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
    localStorage.setItem(THEME_STORAGE_KEY, newTheme);
    persistTheme(newTheme).catch((err) => {
      console.warn("Failed to persist theme in SQLite:", err);
    });
  };

  const setPalette = (newPalette: ColorPalette) => {
    setPaletteState(newPalette);
    localStorage.setItem(PALETTE_STORAGE_KEY, newPalette);
    api.setAppPalette(newPalette).catch((err) => {
      console.warn("Failed to persist color palette in SQLite:", err);
    });
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        effectiveTheme,
        palette,
        dataColors: DATA_PALETTES[palette],
        setTheme,
        setPalette,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
};
