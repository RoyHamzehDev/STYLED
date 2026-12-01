import { lazy } from "react";
import { Route, Routes } from "react-router";
import { GuestRoute } from "./components/GuestRoute";
import { Layout } from "./components/Layout";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { RegisterPage } from "./pages/RegisterPage";

// Code splitting: each page below becomes its own JavaScript file, downloaded the first time the
// page opens, so the first load stays small. (The pages use named exports; lazy() needs a default.)
// While a page downloads, <Suspense> in Layout shows a loading state; if the download fails
// (offline), the route's error boundary shows its retry button.
const DailyLookPage = lazy(() => import("./pages/DailyLookPage").then((m) => ({ default: m.DailyLookPage })));
const InsightsPage = lazy(() => import("./pages/InsightsPage").then((m) => ({ default: m.InsightsPage })));
const LookDetailPage = lazy(() => import("./pages/LookDetailPage").then((m) => ({ default: m.LookDetailPage })));
const MyLooksPage = lazy(() => import("./pages/MyLooksPage").then((m) => ({ default: m.MyLooksPage })));
const OutfitBuilderPage = lazy(() => import("./pages/OutfitBuilderPage").then((m) => ({ default: m.OutfitBuilderPage })));
const OutfitFromPhotoPage = lazy(() => import("./pages/OutfitFromPhotoPage").then((m) => ({ default: m.OutfitFromPhotoPage })));
const OutfitDetailPage = lazy(() => import("./pages/OutfitDetailPage").then((m) => ({ default: m.OutfitDetailPage })));
const OutfitsPage = lazy(() => import("./pages/OutfitsPage").then((m) => ({ default: m.OutfitsPage })));
const ItemFormPage = lazy(() => import("./pages/ItemFormPage").then((m) => ({ default: m.ItemFormPage })));
const ProfilePage = lazy(() => import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const WardrobePage = lazy(() => import("./pages/WardrobePage").then((m) => ({ default: m.WardrobePage })));

export default function App() {
  return (
    <Routes>
      {/* Layout route: renders the nav, then the matching child page in its <Outlet />. */}
      <Route element={<Layout />}>
        {/* Logged-in users get redirected away from these. */}
        <Route element={<GuestRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>

        {/* Everything nested here requires a logged-in user. */}
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/wardrobe" element={<WardrobePage />} />
          <Route path="/wardrobe/new" element={<ItemFormPage />} />
          <Route path="/wardrobe/:id/edit" element={<ItemFormPage />} />
          <Route path="/outfits/new" element={<OutfitBuilderPage />} />
          {/* Static segments win over :id in React Router, so /outfits/from-photo never matches /outfits/:id */}
          <Route path="/outfits/from-photo" element={<OutfitFromPhotoPage />} />
          <Route path="/outfits" element={<OutfitsPage />} />
          <Route path="/outfits/:id" element={<OutfitDetailPage />} />
          <Route path="/outfits/:id/edit" element={<OutfitBuilderPage />} />
          <Route path="/looks" element={<MyLooksPage />} />
          <Route path="/looks/new" element={<DailyLookPage />} />
          <Route path="/looks/:id" element={<LookDetailPage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
