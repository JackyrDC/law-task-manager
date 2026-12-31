import Link from "next/link";
import { logout } from "./login/actions";
import { ThemeToggle } from "./theme-toggle";

export function Header() {
  return (
    <header className="app-header">
      <div className="page-frame header-inner">
        <Link href="/" className="brand-link" aria-label="Law Task Manager home">
          <span className="brand-mark" aria-hidden="true">
            LT
          </span>
          <span className="brand-name">Law Task Manager</span>
        </Link>
        <nav className="header-nav" aria-label="Main navigation">
          <Link href="/cases" className="header-link">
            Cases
          </Link>
        </nav>
        <div className="header-actions">
          <ThemeToggle />
          <form action={logout}>
            <button type="submit" className="button-secondary">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
