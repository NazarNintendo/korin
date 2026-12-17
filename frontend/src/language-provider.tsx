import { useEffect, useState, type ReactNode } from "react";
import { LocaleContext, translation, type Language } from "./locale";

const preferenceKey = "korin.language";

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, select] = useState<Language>(() => {
    try {
      return localStorage.getItem(preferenceKey) === "uk" ? "uk" : "en";
    } catch {
      return "en";
    }
  });
  const t = translation[language];
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t("korin · Family archive", "корінь · Родинний архів");
  }, [language, t]);

  function setLanguage(next: Language) {
    select(next);
    try {
      localStorage.setItem(preferenceKey, next);
    } catch {
      // The language can still change in this tab without browser storage.
    }
  }

  return (
    <LocaleContext.Provider value={{ language, t, setLanguage }}>
      {children}
    </LocaleContext.Provider>
  );
}
