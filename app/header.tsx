import { logout } from "./login/actions";

export function Header() {
  return (
    <header className="flex items-center justify-end border-b border-black/[.08] bg-white px-6 py-3 dark:border-white/[.145] dark:bg-zinc-950">
      <form action={logout}>
        <button
          type="submit"
          className="rounded-full border border-black/[.08] px-4 py-1.5 text-xs font-medium transition-colors hover:bg-black/[.04] dark:border-white/[.145] dark:hover:bg-[#1a1a1a]"
        >
          Sign out
        </button>
      </form>
    </header>
  );
}
