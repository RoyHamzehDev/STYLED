import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router";
import { AppErrorFallback } from "./components/AppErrorFallback";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { store } from "./store";
import App from "./App.tsx";
import "./index.css";

// <Provider> makes the Redux store (app state + RTK Query cache) available to every component.
// The global ErrorBoundary catches rendering errors outside the pages (each page has its own, in Layout).
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter>
        <ErrorBoundary name="app" fallback={(props) => <AppErrorFallback {...props} />}>
          <App />
        </ErrorBoundary>
      </BrowserRouter>
    </Provider>
  </StrictMode>,
);
