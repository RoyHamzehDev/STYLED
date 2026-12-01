import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router";
import { LoginSchema } from "@styled/shared";
import { useLoginMutation } from "../api/authApi";
import { getErrorMessage, getErrorStatus } from "../api/errors";
import { AuthCard } from "../components/AuthCard";
import { FormAlert } from "../components/FormAlert";
import { FormField } from "../components/FormField";
import { AuthDivider, GoogleSignInButton } from "../components/GoogleSignInButton";
import { SubmitButton } from "../components/SubmitButton";
import { applyFieldErrors, formBannerMessage } from "../utils/formErrors";

const FORM_FIELDS = ["email", "password"] as const;

export function LoginPage() {
  // zodResolver runs the shared LoginSchema on submit, so the client validates
  // with exactly the same rules as the server. Form types are inferred from the schema.
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(LoginSchema) });

  // RTK Query mutation hook: [trigger function, result state]. The login endpoint stores the
  // token and user in authSlice (see authApi); as soon as the token is there, GuestRoute
  // redirects to where the user was going. So this page navigates nowhere itself.
  const [login, loginResult] = useLoginMutation();

  const onSubmit = handleSubmit((dto) =>
    login(dto)
      .unwrap()
      .catch((error: unknown) => applyFieldErrors(error, setError, FORM_FIELDS)),
  );

  const error = loginResult.error;
  // 401: the server's message, "Invalid email or password" or, for an account created with
  // Google that has no password, "This account uses Google sign-in"
  const errorMessage = getErrorStatus(error) === 401 ? getErrorMessage(error) : formBannerMessage(error, FORM_FIELDS);

  return (
    <AuthCard
      title="Welcome back"
      subtitle="Log in to your wardrobe"
      footer={
        <>
          No account?{" "}
          <Link
            to="/register"
            className="rounded-sm font-semibold text-accent-strong underline-offset-4 transition-colors duration-200 hover:text-ink hover:underline"
          >
            Sign up
          </Link>
        </>
      }
    >
      <GoogleSignInButton context="signin" />
      <AuthDivider />

      {errorMessage && <FormAlert message={errorMessage} />}

      {/* handleSubmit only calls login() when the schema validation passes. */}
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <FormField
          label="Email"
          type="email"
          autoComplete="email"
          registration={register("email")}
          error={errors.email?.message}
        />
        <FormField
          label="Password"
          type="password"
          autoComplete="current-password"
          registration={register("password")}
          error={errors.password?.message}
        />
        <SubmitButton isLoading={loginResult.isLoading} loadingLabel="Logging in...">
          Log in
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
