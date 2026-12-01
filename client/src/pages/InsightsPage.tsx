import { Link } from "react-router";
import { BookHeart, CalendarCheck, Camera, ChartColumn, Heart, History, Plus, Shirt, Sparkles, type LucideIcon } from "lucide-react";
import { getErrorMessage } from "../api/errors";
import { useGetInsightsQuery } from "../api/insightsApi";
import type { ClothingItem, Insights, OutfitWear, WardrobeStats } from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { ItemImage } from "../components/ItemImage";
import { LoadingState } from "../components/LoadingState";
import { BUTTON_SECONDARY } from "../utils/buttons";
import { formatDay } from "../utils/format";

const UNWORN_SHOWN = 8;
const SECTION = "rounded-panel border border-border bg-background p-5 shadow-md sm:p-6";

// /insights: ONE GraphQL request (wardrobeStats + unwornItems + wearHistory), computed by the
// database views from the database step
export function InsightsPage() {
  const insightsQuery = useGetInsightsQuery({ recentWears: 10 });

  return (
    <div>
      <h1 className="text-3xl font-semibold md:text-4xl">Insights</h1>
      <p className="mt-2 mb-6 text-ink-muted md:mb-8">How you use your wardrobe.</p>

      {insightsQuery.isLoading ? (
        <LoadingState message="Crunching your wardrobe numbers..." />
      ) : insightsQuery.isError || !insightsQuery.data ? (
        <ErrorState title="We couldn't load your insights" message={getErrorMessage(insightsQuery.error)} onRetry={() => void insightsQuery.refetch()} />
      ) : (
        <InsightsContent insights={insightsQuery.data} />
      )}
    </div>
  );
}

function InsightsContent({ insights }: { insights: Insights }) {
  const { wardrobeStats: stats, unwornItems, wearHistory } = insights;

  return (
    <div className="space-y-6 md:space-y-8">
      <ul className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-5">
        <StatCard icon={Shirt} label="Items" value={stats.totalItems} />
        <StatCard icon={BookHeart} label="Outfits" value={stats.totalOutfits} />
        <StatCard icon={Heart} label="Favorites" value={stats.favoriteOutfits} />
        <StatCard icon={CalendarCheck} label="Times worn" value={stats.totalWears} />
        <StatCard icon={Camera} label="Need a photo" value={stats.itemsWithoutPhoto} />
      </ul>

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-8">
        <CategoryChart stats={stats} />
        <RecentWears wears={wearHistory} />
      </div>

      <UnwornItems items={unwornItems} />
    </div>
  );
}

function StatCard({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: number }) {
  return (
    <li className="rounded-card border border-border bg-background p-4 shadow-sm">
      <Icon className="size-5 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
      <p className="mt-3 font-display text-3xl font-semibold text-ink tabular-nums md:text-4xl">{value}</p>
      <p className="mt-1 text-sm text-ink-muted">{label}</p>
    </li>
  );
}

// Horizontal bars, longest = the biggest category. Each row also states its number in text,
// so the chart reads correctly without seeing the bars (they are aria-hidden).
function CategoryChart({ stats }: { stats: WardrobeStats }) {
  const rows = [
    { label: "Tops", value: stats.tops },
    { label: "Bottoms", value: stats.bottoms },
    { label: "Dresses", value: stats.dresses },
    { label: "Outerwear", value: stats.outerwear },
    { label: "Footwear", value: stats.footwear },
    { label: "Accessories", value: stats.accessories },
    { label: "Other", value: stats.other },
  ];
  const max = Math.max(1, ...rows.map((row) => row.value));

  return (
    <section aria-labelledby="categories-heading" className={SECTION}>
      <h2 id="categories-heading" className="flex items-center gap-2 text-xl font-semibold">
        <ChartColumn className="size-5 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
        Items per category
      </h2>
      {stats.totalItems === 0 ? (
        <p className="mt-4 text-sm text-ink-muted">Your wardrobe is empty, so there's nothing to chart yet.</p>
      ) : (
        <ul className="mt-5 space-y-3">
          {rows.map(({ label, value }) => (
            <li key={label} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2rem] items-center gap-3 text-sm">
              <span className="text-ink-muted">{label}</span>
              <span className="h-3 overflow-hidden rounded-full bg-surface-strong" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
                  style={{ width: `${(value / max) * 100}%` }}
                />
              </span>
              <span className="text-right font-medium text-ink tabular-nums">{value}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RecentWears({ wears }: { wears: OutfitWear[] }) {
  return (
    <section aria-labelledby="recent-heading" className={SECTION}>
      <h2 id="recent-heading" className="flex items-center gap-2 text-xl font-semibold">
        <History className="size-5 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
        Recently worn
      </h2>
      {wears.length === 0 ? (
        <p className="mt-4 text-sm text-ink-muted">
          No wears logged yet. Use "I wore this today" on an outfit, or post a{" "}
          <Link to="/looks/new" className="font-medium text-accent-strong underline-offset-4 hover:underline">
            Daily Look
          </Link>
          .
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {wears.map((wear) => (
            <li key={wear.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              {wear.outfit ? (
                <Link to={`/outfits/${wear.outfit.id}`} className="min-w-0 truncate font-medium text-ink underline-offset-4 hover:text-accent-strong hover:underline">
                  {wear.outfit.name}
                </Link>
              ) : (
                <span className="text-ink-muted">Outfit</span>
              )}
              <span className="shrink-0 text-ink-muted">{formatDay(wear.wornOn)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UnwornItems({ items }: { items: ClothingItem[] }) {
  const shown = items.slice(0, UNWORN_SHOWN);

  return (
    <section aria-labelledby="unworn-heading" className={SECTION}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="unworn-heading" className="flex items-center gap-2 text-xl font-semibold">
            <Sparkles className="size-5 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
            Never worn
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            {items.length === 0
              ? "Every piece in your wardrobe has been worn at least once. Nice!"
              : `${items.length} ${items.length === 1 ? "piece hasn't" : "pieces haven't"} been worn yet. Wear them more: build an outfit around one.`}
          </p>
        </div>
        {items.length > 0 && (
          <Link to="/outfits/new" className={BUTTON_SECONDARY}>
            <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
            Build an outfit
          </Link>
        )}
      </div>

      {shown.length > 0 && (
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 md:gap-4">
          {shown.map((item) => (
            <li key={item.id} className="overflow-hidden rounded-card border border-border bg-background">
              <Link to={`/wardrobe/${item.id}/edit`} className="block transition-colors duration-200 hover:bg-surface">
                <div className="aspect-square bg-surface">
                  <ItemImage src={item.imageUrl} alt="" compact className="size-full object-contain p-3" />
                </div>
                <p className="truncate border-t border-border px-3 py-2 text-sm font-medium">{item.name}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items.length > UNWORN_SHOWN && (
        <p className="mt-3 text-sm text-ink-muted">and {items.length - UNWORN_SHOWN} more.</p>
      )}
    </section>
  );
}
