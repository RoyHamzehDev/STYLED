import type { GoogleAuthDto, LoginDto, RegisterDto, UpdateProfileDto } from "@styled/shared";
import { loggedIn, userLoaded } from "../store/authSlice";
import { z } from "zod";
import { api } from "./baseApi";
import { UserSchema } from "./schemas";
import type { User } from "./types";
import type { AppDispatch } from "../store";

const SessionSchema = z.object({ token: z.string(), user: UserSchema });
type Session = z.infer<typeof SessionSchema>;

/**
 * After a successful login (password or Google): fill the getMe cache with the user, so no extra
 * GET /me runs, then store the token. GuestRoute redirects as soon as the token appears.
 */
async function storeSession({ dispatch, queryFulfilled }: { dispatch: AppDispatch; queryFulfilled: Promise<{ data: Session }> }) {
  try {
    const { data } = await queryFulfilled;
    void dispatch(authApi.util.upsertQueryData("getMe", undefined, data.user));
    dispatch(loggedIn(data));
  } catch {
    // shown by the login page
  }
}

// REST: /api/auth/*. The user lives in authSlice; these endpoints put it there.
export const authApi = api.injectEndpoints({
  endpoints: (build) => ({
    // GET /api/auth/me, run on startup when a token exists (see ProtectedRoute)
    getMe: build.query<User, void>({
      query: () => "/api/auth/me",
      transformResponse: (response: { user: User }) => response.user,
      responseSchema: UserSchema,
      // onQueryStarted runs when the request starts; `queryFulfilled` resolves with its result
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(userLoaded(data));
        } catch {
          // the error is shown by ProtectedRoute (a 401 has already logged out)
        }
      },
    }),

    login: build.mutation<Session, LoginDto>({
      query: (dto) => ({ url: "/api/auth/login", method: "POST", body: dto }),
      responseSchema: SessionSchema,
      onQueryStarted: (_arg, api) => storeSession(api),
    }),

    // "Sign in with Google": send Google's ID token, get back OUR { token, user }, exactly like
    // /login. storeSession then does the same as for a password login, so the token listener,
    // the cart and the cache behave identically.
    googleLogin: build.mutation<Session, GoogleAuthDto>({
      query: (dto) => ({ url: "/api/auth/google", method: "POST", body: dto }),
      responseSchema: SessionSchema,
      onQueryStarted: (_arg, api) => storeSession(api),
    }),

    register: build.mutation<User, RegisterDto>({
      query: (dto) => ({ url: "/api/auth/register", method: "POST", body: dto }),
      transformResponse: (response: { user: User }) => response.user,
      responseSchema: UserSchema,
    }),

    updateMe: build.mutation<User, UpdateProfileDto>({
      query: (dto) => ({ url: "/api/auth/me", method: "PATCH", body: dto }),
      transformResponse: (response: { user: User }) => response.user,
      responseSchema: UserSchema,
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          // The nav, the home greeting and the profile page read the user from authSlice
          dispatch(userLoaded(data));
          dispatch(authApi.util.upsertQueryData("getMe", undefined, data));
        } catch {
          // shown by the profile form
        }
      },
    }),
  }),
});

export const { useGetMeQuery, useLoginMutation, useGoogleLoginMutation, useRegisterMutation, useUpdateMeMutation } = authApi;
