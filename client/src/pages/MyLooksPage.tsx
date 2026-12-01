import { Link } from "react-router";
import { Camera, Lock, Plus } from "lucide-react";
import { SIGNED_URL_POLLING } from "../api/baseApi";
import { useGetMyLooksQuery } from "../api/dailyLooksApi";
import { getErrorMessage } from "../api/errors";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { ItemCardSkeleton } from "../components/ItemCardSkeleton";
import { LookCard } from "../components/LookCard";
import { BUTTON_PRIMARY } from "../utils/buttons";

const GRID = "grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 lg:grid-cols-4 lg:gap-6";

// /looks: the user's Daily Looks (GraphQL myDailyLooks), most recent day first
export function MyLooksPage() {
  const looksQuery = useGetMyLooksQuery({ limit: 60 }, SIGNED_URL_POLLING);
  const looks = looksQuery.data;

  return (
    <div>
      <div className="mb-6 flex items-end justify-between gap-4 md:mb-8">
        <div>
          <h1 className="text-3xl font-semibold md:text-4xl">My Looks</h1>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-muted">
            <Lock className="size-4 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
            Only you can see your looks.
          </p>
        </div>
        <Link to="/looks/new" className={`${BUTTON_PRIMARY} shrink-0`}>
          <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
          <span>
            New <span className="hidden sm:inline">look</span>
          </span>
        </Link>
      </div>

      {looksQuery.isLoading ? (
        <div className={GRID}>
          {Array.from({ length: 8 }, (_, i) => (
            <ItemCardSkeleton key={i} />
          ))}
        </div>
      ) : looksQuery.isError || !looks ? (
        <ErrorState title="We couldn't load your looks" message={getErrorMessage(looksQuery.error)} onRetry={() => void looksQuery.refetch()} />
      ) : looks.length === 0 ? (
        <EmptyState
          icon={Camera}
          title="No looks yet"
          message="Post a photo of what you're wearing today. We'll recognise the pieces and keep track of what you wear."
          action={
            <Link to="/looks/new" className={BUTTON_PRIMARY}>
              <Camera className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Post your first look
            </Link>
          }
        />
      ) : (
        <div className={GRID}>
          {looks.map((look) => (
            <LookCard key={look.id} look={look} />
          ))}
        </div>
      )}
    </div>
  );
}
