// First on purpose: a Google sign-in answer in the URL is taken out of the
// address bar before any other module reads the location.
import "./lib/directGoogleSignIn";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./assets/index.css";
import ErrorBoundary from "./components/common/ErrorBoundary";
import { LoadingProvider } from "./components/common/LoadingState";
import { markLoginPerf } from "./lib/loginPerf";
import { installAssetRecovery } from "./lib/assetRecovery";
import { installBuildVersionGuard } from "./lib/buildVersionGuard";
// Last on purpose: Tailwind must follow every other entry stylesheet.
import "./assets/tailwind.css";

if (
  typeof window !== "undefined" &&
  window.location.hostname.endsWith("github.io") &&
  window.location.pathname.startsWith("/westory") &&
  !window.location.hash
) {
  window.location.replace(
    `${window.location.origin}${window.location.pathname}${window.location.search}#/`,
  );
}

markLoginPerf("westory-app-load-start");
installAssetRecovery();
installBuildVersionGuard();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <LoadingProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </LoadingProvider>
  </React.StrictMode>,
);
