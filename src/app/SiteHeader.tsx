import Link from "next/link";

import type { User } from "../server/auth";
import { logout } from "./auth/actions";

export function SiteHeader({ user }: { user: User }) {
  return (
    <header className="site-header">
      <Link className="logo" href="/dashboard">
        Mono<span>Cloud</span>
      </Link>
      <div className="header-user">
        <span>{user.handle}</span>
        <form action={logout}>
          <button className="button-ghost" type="submit">
            Выйти
          </button>
        </form>
      </div>
    </header>
  );
}
