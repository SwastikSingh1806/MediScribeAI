import React, { createContext, useContext, useEffect, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

interface ThemeContextType {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: ThemePreference) => void;
  toggleTheme: () => void;
  isThinClient2DMode: boolean;
  setThinClient2DMode: (enabled: boolean) => void;
  toggleThinClient2DMode: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const computeResolvedTheme = (pref: ThemePreference, systemIsDark: boolean): ResolvedTheme => {
  if (pref === "system") {
    return systemIsDark ? "dark" : "light";
  }
  return pref;
};

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    if (typeof window === "undefined") return "system";
    const saved = localStorage.getItem("mediscribe_theme_pref");
    if (saved === "light" || saved === "dark" || saved === "system") {
      return saved;
    }
    return "system";
  });

  const [systemIsDark, setSystemIsDark] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const resolvedTheme = computeResolvedTheme(theme, systemIsDark);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === "dark") {
      root.classList.add("dark");
      root.classList.remove("light");
    } else {
      root.classList.add("light");
      root.classList.remove("dark");
    }

    if (theme === "system") {
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = (e: MediaQueryListEvent) => {
        setSystemIsDark(e.matches);
      };
      mediaQuery.addEventListener("change", handler);
      return () => mediaQuery.removeEventListener("change", handler);
    }
  }, [theme, resolvedTheme]);

  const setTheme = (newTheme: ThemePreference) => {
    setThemeState(newTheme);
    localStorage.setItem("mediscribe_theme_pref", newTheme);
  };

  const toggleTheme = () => {
    if (resolvedTheme === "dark") {
      setTheme("light");
    } else {
      setTheme("dark");
    }
  };

  const [isThinClient2DMode, setIsThinClient2DMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("mediscribe_thin_client_2d") === "true";
  });

  const setThinClient2DMode = (enabled: boolean) => {
    setIsThinClient2DMode(enabled);
    localStorage.setItem("mediscribe_thin_client_2d", String(enabled));
  };

  const toggleThinClient2DMode = () => {
    setThinClient2DMode(!isThinClient2DMode);
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        setTheme,
        toggleTheme,
        isThinClient2DMode,
        setThinClient2DMode,
        toggleThinClient2DMode,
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
