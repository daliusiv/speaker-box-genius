import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Catalog } from "./Catalog.tsx";
import { markClassicScrollbars } from "../scrollbars.ts";
import "@fontsource-variable/inter/opsz.css";
import "../../styles.css";
import "../tokens.css";
import "../ui.css";
import "../../checks.css";
import "./catalog.css";

// As the app does (main.tsx), so the catalogue's bars are the app's.
markClassicScrollbars();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Catalog />
  </StrictMode>,
);
