"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import gsap from "gsap";
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";
import { FormSkeleton, LoadingButton } from "@/components/feedback/loaders";
import { showFormError } from "@/components/forms/fields";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, messageOf } from "@/lib/api";
import { cn } from "@/lib/utils";
import { emailOnlySchema, loginSchema, safeNext, setPasswordSchema } from "./schemas";

const Heading = ({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: string;
  children?: ReactNode;
}) => (
  <div data-auth-item className="mb-6">
    {badge && (
      <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-accent px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-primary">
        <span className="size-1.5 rounded-full bg-primary" />
        {badge}
      </span>
    )}
    <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
    {children && <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{children}</p>}
  </div>
);

const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link
    href={href}
    className="text-sm font-medium text-primary underline-offset-4 transition-colors hover:text-primary/80 hover:underline"
  >
    {children}
  </Link>
);

function useAuthEntrance(ref: React.RefObject<HTMLFormElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.from("[data-auth-item]", {
        y: 14,
        opacity: 0,
        duration: 0.48,
        stagger: 0.06,
        ease: "power2.out",
        clearProps: "transform",
      });
    }, el);
    return () => ctx.revert();
  }, [ref]);
}

function IconInput({
  id,
  label,
  icon: Icon,
  error,
  hint,
  endAdornment,
  ...props
}: {
  id: string;
  label: string;
  icon: typeof Mail;
  error?: string;
  hint?: string;
  endAdornment?: ReactNode;
} & React.ComponentProps<typeof Input>) {
  return (
    <div data-auth-item className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-semibold tracking-wide text-secondary-foreground">
        {label}
      </Label>
      <div className="group relative">
        <Icon
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground transition-colors duration-150 group-focus-within:text-primary",
            error && "text-destructive",
          )}
        />
        <Input
          id={id}
          {...props}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          className={cn(
            "h-10.5 rounded-xl border-input/90 bg-background/60 pl-10 text-sm transition-all duration-150 hover:border-primary/45 focus-visible:border-primary focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-primary/15",
            endAdornment && "pr-10",
          )}
        />
        {endAdornment}
      </div>
      {error ? (
        <p id={`${id}-note`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-note`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const emailId = useId();
  const passwordId = useId();
  const [problem, setProblem] = useState<string>();
  const [shakeKey, setShakeKey] = useState(0);
  const [showPassword, setShowPassword] = useState(false);

  useAuthEntrance(formRef);

  const { control, handleSubmit, formState } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const submit = handleSubmit(async (values) => {
    setProblem(undefined);
    try {
      await api.post("/auth/login", values);
      client.clear();
      router.replace(safeNext(params.get("next")));
    } catch (error) {
      setProblem(messageOf(error));
      setShakeKey((k) => k + 1);
    }
  });

  return (
    <form
      ref={formRef}
      onSubmit={(e) => void submit(e)}
      noValidate
      className="space-y-4"
    >
      <Heading title="Sign in" badge="Campus Portal">
        Enter your credentials to access your school workspace.
      </Heading>

      {problem && (
        <div
          key={shakeKey}
          role="alert"
          className="animate-auth-shake flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300"
        >
          <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{problem}</span>
        </div>
      )}

      <Controller
        control={control}
        name="email"
        render={({ field, fieldState }) => (
          <IconInput
            {...field}
            id={emailId}
            label="Email"
            icon={Mail}
            type="email"
            maxLength={190}
            autoComplete="username"
            placeholder="name@school.edu"
            error={fieldState.error?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="password"
        render={({ field, fieldState }) => (
          <IconInput
            {...field}
            id={passwordId}
            label="Password"
            icon={Lock}
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Your password"
            error={fieldState.error?.message}
            endAdornment={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            }
          />
        )}
      />

      <div data-auth-item className="pt-1">
        <LoadingButton
          type="submit"
          size="lg"
          className="btn-sheen brand-gradient h-11 w-full rounded-xl border-0 text-sm font-semibold text-white shadow-md shadow-primary/25 transition-all hover:opacity-95 hover:shadow-lg hover:shadow-primary/30"
          loading={formState.isSubmitting || (formState.isSubmitSuccessful && !problem)}
        >
          <span>Sign in</span>
          {!formState.isSubmitting && (
            <ArrowRight aria-hidden className="size-4 transition-transform group-hover/button:translate-x-0.5" />
          )}
        </LoadingButton>
      </div>

      <div
        data-auth-item
        className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-sm"
      >
        <TextLink href="/forgot-password">Forgot your password?</TextLink>
        <TextLink href="/register">Register a school</TextLink>
      </div>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const emailId = useId();
  useAuthEntrance(formRef);

  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof emailOnlySchema>>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: "" },
  });

  if (sent) {
    return (
      <div className="space-y-4">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-6" />
        </div>
        <Heading title="Check your email">
          If an account uses that address, a reset link is on its way. It works for one hour.
        </Heading>
        <TextLink href="/login">Back to sign in</TextLink>
      </div>
    );
  }

  const submit = handleSubmit(async (values) => {
    try {
      await api.post("/auth/forgot-password", values);
      setSent(true);
    } catch (error) {
      showFormError(error, setError, ["email"]);
    }
  });

  return (
    <form ref={formRef} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <Heading title="Reset your password" badge="Account Recovery">
        Enter your email and we will send you a link.
      </Heading>
      <Controller
        control={control}
        name="email"
        render={({ field, fieldState }) => (
          <IconInput
            {...field}
            id={emailId}
            label="Email"
            icon={Mail}
            type="email"
            maxLength={190}
            autoComplete="username"
            placeholder="name@school.edu"
            error={fieldState.error?.message}
          />
        )}
      />
      <div data-auth-item className="pt-1">
        <LoadingButton
          type="submit"
          size="lg"
          className="btn-sheen brand-gradient h-11 w-full rounded-xl border-0 font-semibold text-white shadow-md shadow-primary/25"
          loading={formState.isSubmitting}
        >
          Send link
        </LoadingButton>
      </div>
      <div data-auth-item className="pt-1">
        <TextLink href="/login">Back to sign in</TextLink>
      </div>
    </form>
  );
}

export function SetPasswordForm({ purpose }: { purpose: "activate" | "reset-password" }) {
  const token = useSearchParams().get("token") ?? "";
  const activating = purpose === "activate";
  const [done, setDone] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const pwId = useId();
  const confirmId = useId();
  useAuthEntrance(formRef);

  const account = useQuery({
    queryKey: ["activation", token],
    queryFn: () => api.get<{ name: string; email: string }>(`/auth/activation?token=${encodeURIComponent(token)}`),
    enabled: activating && token !== "" && !done,
    retry: false,
  });

  const { control, handleSubmit, setError, formState } = useForm<z.infer<typeof setPasswordSchema>>({
    resolver: zodResolver(setPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });

  if (done) {
    return (
      <div className="space-y-4">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-6" />
        </div>
        <Heading title={activating ? "Your account is ready" : "Password changed"}>
          Sign in with your new password.
        </Heading>
        <TextLink href="/login">Go to sign in</TextLink>
      </div>
    );
  }
  if (!token || account.error) {
    return (
      <div className="space-y-4">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400">
          <ShieldAlert className="size-6" />
        </div>
        <Heading title="This link does not work">
          {account.error ? messageOf(account.error) : "The link is incomplete. Open it again from your email."}
        </Heading>
        <TextLink href="/login">Go to sign in</TextLink>
      </div>
    );
  }
  if (activating && account.isPending) return <FormSkeleton rows={2} />;

  const submit = handleSubmit(async ({ password }) => {
    try {
      await api.post(`/auth/${purpose}`, { token, password });
      setDone(true);
    } catch (error) {
      showFormError(error, setError, ["password"]);
    }
  });

  return (
    <form ref={formRef} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      <Heading
        title={activating ? `Welcome, ${account.data?.name ?? ""}` : "Choose a new password"}
        badge={activating ? "Activate Account" : "Security"}
      >
        {activating ? `Choose a password for ${account.data?.email ?? "your account"}.` : undefined}
      </Heading>
      <Controller
        control={control}
        name="password"
        render={({ field, fieldState }) => (
          <IconInput
            {...field}
            id={pwId}
            label="New password"
            icon={KeyRound}
            type="password"
            autoComplete="new-password"
            hint="At least 10 characters, with a letter and a number"
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="confirm"
        render={({ field, fieldState }) => (
          <IconInput
            {...field}
            id={confirmId}
            label="Confirm password"
            icon={Lock}
            type="password"
            autoComplete="new-password"
            error={fieldState.error?.message}
          />
        )}
      />
      <div data-auth-item className="pt-1">
        <LoadingButton
          type="submit"
          size="lg"
          className="btn-sheen brand-gradient h-11 w-full rounded-xl border-0 font-semibold text-white shadow-md shadow-primary/25"
          loading={formState.isSubmitting}
        >
          {activating ? "Activate account" : "Change password"}
        </LoadingButton>
      </div>
    </form>
  );
}
