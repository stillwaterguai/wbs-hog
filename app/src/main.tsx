import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerDemoServiceWorker } from "@/lib/pwa";
import App from "./App";
import "./index.css";

registerDemoServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
