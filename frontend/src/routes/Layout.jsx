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

// 고분 세 개: 경주의 대표 풍경. 메뉴 로고와 장소 목록 맨 위 그림에 쓴다
export function Mounds({ className }) {
  return (
    <svg className={className} viewBox="0 0 400 170" aria-hidden="true" focusable="false">
      <g stroke="#171a2e" strokeWidth="3" strokeLinejoin="round">
        <path d="M10 168 A90 105 0 0 1 190 168Z" fill="#ffc21a" />
        <path d="M290 168 A52 72 0 0 1 394 168Z" fill="#ffffff" />
        <path d="M120 168 A100 140 0 0 1 320 168Z" fill="#ff4d3d" />
      </g>
      <path d="M0 168.5H400" stroke="#171a2e" strokeWidth="3" />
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
            <Mounds className="brand-mark" />
            경주 여행 도우미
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
