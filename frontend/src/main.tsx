import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/lora/latin-400.css";
import "@fontsource/lora/latin-600.css";
import "@fontsource/lora/cyrillic-400.css";
import "@fontsource/lora/cyrillic-600.css";
import "@fontsource/source-sans-3/latin-400.css";
import "@fontsource/source-sans-3/latin-600.css";
import "@fontsource/source-sans-3/cyrillic-400.css";
import "@fontsource/source-sans-3/cyrillic-600.css";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import { App } from "./app";
import { LanguageProvider } from "./language-provider";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </StrictMode>,
);
