import { Navigate, Outlet, useLocation } from "react-router";
import { useGetMeQuery } from "../api/authApi";
import { getErrorMessage } from "../api/errors";
import { selectToken, selectUser } from "../store/authSlice";
import { useAppSelector } from "../store/hooks";
import { ErrorState } from "./ErrorState";
import { LoadingState } from "./LoadingState";

// Wraps protected routes. Child routes render through <Outlet /> only once we know the user.
export function ProtectedRoute() {
  const token = useAppSelector(selectToken);
  const user = useAppSelector(selectUser);
  // GET /api/auth/me on startup when a token exists (`skip` = don't run it without a token).
  // Its onQueryStarted puts the user into authSlice.
  const me = useGetMeQuery(undefined, { skip: !token });
  const location = useLocation();

  // No token: send to /login and remember where the user was going.
  if (!token) return <Navigate to="/login" replace state={{ from: location }} />;

  if (user) return <Outlet />;

  if (me.isLoading || me.isUninitialized) return <LoadingState message="Loading your account..." />;

  // A 401 has already logged the user out, so this is a server/network problem:
  // keep the token and let them retry.
  return (
    <ErrorState
      title="We couldn't load your account"
      message={getErrorMessage(me.error, "Please try again.")}
      onRetry={() => void me.refetch()}
    />
  );
}
