import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Link } from "react-router";
import { RegisterSchema, type RegisterDto } from "@styled/shared";
import { useLoginMutation, useRegisterMutation } from "../api/authApi";
import { getErrorStatus } from "../api/errors";
import { AuthCard } from "../components/AuthCard";
import { FormAlert } from "../components/FormAlert";
import { FormField } from "../components/FormField";
import { AuthDivider, GoogleSignInButton } from "../components/GoogleSignInButton";
import { SubmitButton } from "../components/SubmitButton";
import { applyFieldErrors, formBannerMessage } from "../utils/formErrors";

const FORM_FIELDS = ["name", "email", "password"] as const;

export function RegisterPage() {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(RegisterSchema) });

  const [registerUser] = useRegisterMutation();
  const [login] = useLoginMutation();
  const [requestError, setRequestError] = useState<unknown>(null);

  // Register, then log in with the same credentials so the user lands logged in
  // (GuestRoute then redirects home as soon as the token is stored).
  const onSubmit = handleSubmit(async (dto: RegisterDto) => {
    setRequestError(null);
    try {
      await registerUser(dto).unwrap();
      await login({ email: dto.email, password: dto.password }).unwrap();
    } catch (error) {
      setRequestError(error);
      // Server-side validation errors: show each one under its matching input.
      applyFieldErrors(error, setError, FORM_FIELDS);
    }
  });

  const errorMessage = getBannerMessage(requestError);

  return (
    <AuthCard
      title="Create your account"
      subtitle="Start building your smart wardrobe"
      footer={
        <>
          Already have an account?{" "}
          <Link
            to="/login"
            className="rounded-sm font-semibold text-accent-strong underline-offset-4 transition-colors duration-200 hover:text-ink hover:underline"
          >
            Log in
          </Link>
        </>
      }
    >
      {/* Signing up with Google creates the account and logs in at once (POST /api/auth/google) */}
      <GoogleSignInButton context="signup" />
      <AuthDivider />

      {errorMessage && <FormAlert message={errorMessage} />}

      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <FormField label="Name" autoComplete="name" registration={register("name")} error={errors.name?.message} />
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
          autoComplete="new-password"
          registration={register("password")}
          error={errors.password?.message}
        />
        <SubmitButton isLoading={isSubmitting} loadingLabel="Creating account...">
          Sign up
        </SubmitButton>
      </form>
    </AuthCard>
  );
}

// Message for the banner above the form. 400s with field errors are shown under the inputs instead.
function getBannerMessage(error: unknown): string | undefined {
  if (getErrorStatus(error) === 409) return "This email is already registered";
  return formBannerMessage(error, FORM_FIELDS);
}
