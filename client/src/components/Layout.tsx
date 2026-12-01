import { Suspense } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { BookHeart, Camera, ChartColumn, Images, LogOut, Shirt, Sparkles, UserRound } from "lucide-react";
import { useLogout } from "../hooks/useLogout";
import { DevCrash } from "./DevCrash";
import { ErrorBoundary } from "./ErrorBoundary";
import { LoadingState } from "./LoadingState";
import { OfflineBanner } from "./OfflineBanner";
import { RouteErrorFallback } from "./RouteErrorFallback";
import { Toaster } from "./Toaster";
import { UserAvatar } from "./UserAvatar";
import { selectUser } from "../store/authSlice";
import { selectDraftCount } from "../store/builderSlice";
import { useAppSelector } from "../store/hooks";

// `end: true` = active only on that exact URL. /outfits needs it so it isn't
// also highlighted on /outfits/new; /wardrobe stays active on /wardrobe/new.
const NAV_LINKS = [
  { to: "/wardrobe", label: "Wardrobe", end: false, icon: Shirt },
  { to: "/outfits/new", label: "Create Outfit", end: true, icon: Sparkles },
  { to: "/outfits", label: "Saved Outfits", end: true, icon: BookHeart },
  { to: "/looks/new", label: "Daily Look", end: true, icon: Camera },
  { to: "/looks", label: "My Looks", end: true, icon: Images },
  { to: "/insights", label: "Insights", end: true, icon: ChartColumn },
  { to: "/profile", label: "Profile", end: true, icon: UserRound },
];

export function Layout() {
  const user = useAppSelector(selectUser);
  // The outfit builder's cart: shown as a badge on "Create Outfit"
  const draftCount = useAppSelector(selectDraftCount);
  const logout = useLogout();
  const { pathname } = useLocation();

  return (
    <div className="min-h-dvh bg-background">
      {/* Hidden until a keyboard user tabs to it; lets them jump past the nav. */}
      <a
        href="#main"
        className="sr-only z-30 rounded-control bg-ink px-4 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Nav only appears once the user is loaded, i.e. logged in. */}
      {user && (
        <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
            <Link
              to="/"
              className="rounded-control font-display text-2xl font-semibold tracking-[0.3em] text-ink transition-colors duration-200 hover:text-accent-strong"
            >
              STYLED
            </Link>

            {/* On mobile the links drop to their own row (order-last + w-full) and scroll sideways. */}
            <nav
              aria-label="Main"
              className="order-last -mx-1 flex w-full gap-1 overflow-x-auto px-1 pb-1 md:order-none md:w-auto md:flex-1 md:pb-0"
            >
              {NAV_LINKS.map(({ to, label, end, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm transition-colors duration-200 ${
                      isActive
                        ? "bg-accent-soft font-medium text-accent-strong"
                        : "text-ink-muted hover:bg-surface hover:text-ink"
                    }`
                  }
                >
                  <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  {label}
                  {to === "/outfits/new" && draftCount > 0 && (
                    <span className="flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-on-accent tabular-nums">
                      {draftCount}
                      <span className="sr-only">{draftCount === 1 ? " item selected" : " items selected"}</span>
                    </span>
                  )}
                </NavLink>
              ))}
            </nav>

            {/* Avatar → profile. ml-auto pushes it and Logout to the right on mobile. */}
            <Link
              to="/profile"
              aria-label={`Profile of ${user.name}`}
              className="ml-auto flex size-11 shrink-0 items-center justify-center rounded-full transition-opacity duration-200 hover:opacity-80 md:ml-0"
            >
              <UserAvatar user={user} className="size-9 text-sm" />
            </Link>

            <button
              type="button"
              onClick={logout}
              className="flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium text-ink-muted transition-colors duration-200 hover:border-ink-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 md:ml-0"
            >
              <LogOut className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Logout
            </button>
          </div>
        </header>
      )}

      <OfflineBanner />
      {/* ?crash= test switch: development builds only (the whole branch is removed from production builds) */}
      {import.meta.env.DEV && <DevCrash where="layout" />}

      <main id="main" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 md:py-10 lg:px-8">
        {/* One error boundary per route: key={pathname} gives every page its own boundary, so a
            crash only replaces that page (the nav keeps working) and navigating away recovers. */}
        <ErrorBoundary key={pathname} name={`route ${pathname}`} fallback={(props) => <RouteErrorFallback {...props} />}>
          {import.meta.env.DEV && <DevCrash where="page" />}
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>

      <Toaster />
    </div>
  );
}
