import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ConsentBanner } from "@/components/consent-banner";
import { DocPage } from "@/docs/doc-page";
import terms from "../docs/terms-of-use.md?raw";
import "./lib/posthog";
import "./index.css";

// Entry for /terms (terms.html): the terms of use and the cookie banner, without the landing's 3D.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DocPage title="terms of use" markdown={terms} />
    <ConsentBanner />
  </StrictMode>,
);
