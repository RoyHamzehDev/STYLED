import { useNavigate } from "react-router";
import { logout } from "../store/authSlice";
import { useAppDispatch } from "../store/hooks";

/**
 * Logout button handler: dispatches logout (authSlice clears the user, the listener clears the
 * token and the RTK Query cache), then goes to the login page.
 *
 * @returns a function to call on click
 */
export function useLogout() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  return () => {
    dispatch(logout());
    navigate("/login", { replace: true });
  };
}
