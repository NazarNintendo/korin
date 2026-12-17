import { createContext, useContext } from "react";

export type Language = "en" | "uk";
export type Translate = (english: string, ukrainian: string) => string;
export const english: Translate = (text) => text;
const ukrainian: Translate = (_, text) => text;
export const translation = { en: english, uk: ukrainian };

export const LocaleContext = createContext<{
  language: Language;
  t: Translate;
  setLanguage: (language: Language) => void;
}>({
  language: "en",
  t: english,
  setLanguage: () => undefined,
});

export const useLocale = () => useContext(LocaleContext);

const ukrainianGenerations = new Intl.PluralRules("uk");
export function generationLabel(depth: number, language: Language) {
  if (language === "en")
    return `${depth} ${depth === 1 ? "generation" : "generations"}`;
  return `${depth} ${ukrainianGenerations.select(depth) === "many" ? "поколінь" : "покоління"}`;
}
