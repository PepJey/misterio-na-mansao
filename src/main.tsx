import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// theme.css entra pelo app.css no index.html do link oficial.

const queryClient = new QueryClient();
const rootEl = document.querySelector<HTMLElement>("[data-mansao-root]");
if (!rootEl) throw new Error("missing mansao root element");

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
