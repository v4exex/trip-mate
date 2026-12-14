import { Link, Outlet, useLocation } from "react-router-dom";
import { FavoritesProvider, useFavorites } from "../favorites.jsx";

const MENUS = [
  { to: "/", label: "장소", icon: "bi-geo-alt", match: (p) => p === "/" || p.startsWith("/places") },
  { to: "/trips", label: "일정", icon: "bi-calendar2-week", match: (p) => p.startsWith("/trips") },
  { to: "/chat", label: "채팅", icon: "bi-chat-dots", match: (p) => p.startsWith("/chat") },
  { to: "/plan", label: "AI플랜", icon: "bi-stars", match: (p) => p.startsWith("/plan") },
  { to: "/favorites", label: "찜", icon: "bi-heart", match: (p) => p.startsWith("/favorites") },
];

export default function Layout() {
  return (
    <FavoritesProvider>
      <Menu />
      <Outlet />
    </FavoritesProvider>
  );
}

// 로고: 두 지점을 잇는 여행길
function Logo({ className }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="10" fill="currentColor" />
      <path
        d="M10 22 C10 15 22 17 22 10"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="0.1 4"
      />
      <circle cx="10" cy="22" r="3" fill="#fff" />
      <circle cx="22" cy="10" r="3" fill="#fff" />
    </svg>
  );
}

function Menu() {
  const { pathname } = useLocation();
  const { favorites, loaded } = useFavorites();

  return (
    <header className="topbar">
      <div className="container">
        <div className="topbar-inner">
          <Link className="brand" to="/">
            <Logo className="brand-mark" />
            트립메이트
          </Link>
          <nav className="dock" aria-label="메뉴">
            <ul className="dock-list">
              {MENUS.map((m) => {
                const on = m.match(pathname);
                return (
                  <li key={m.to}>
                    <Link
                      className={"dock-link" + (on ? " on" : "")}
                      to={m.to}
                      aria-current={on ? "page" : undefined}
                    >
                      <i className={`bi ${m.icon} dock-icon`}></i>
                      {m.label}
                      {m.to === "/favorites" && loaded && (
                        <span className="dock-badge">{favorites.length}</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>
    </header>
  );
}
