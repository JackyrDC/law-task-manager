import { login } from "./actions";
import { ThemeToggle } from "../theme-toggle";

export default async function LoginPage(props: PageProps<"/login">) {
  const { error } = await props.searchParams;
  const errorMessage = Array.isArray(error) ? error[0] : error;

  return (
    <main className="login-frame">
      <div className="login-theme">
        <ThemeToggle />
      </div>
      <form
        action={login}
        className="glass-panel login-card flex flex-col gap-5"
      >
        <div>
          <p className="eyebrow">Law Task Manager</p>
          <h1 className="page-title text-3xl">Sign in</h1>
          <p className="page-subtitle">Access your firm workspace.</p>
        </div>

        {errorMessage && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
            {errorMessage}
          </p>
        )}

        <label className="form-label">
          Email
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            className="field"
          />
        </label>

        <label className="form-label">
          Password
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="field"
          />
        </label>

        <button type="submit" className="button-primary mt-1 w-full">
          Sign in
        </button>
      </form>
    </main>
  );
}
