import { Link, Outlet, useLocation } from "react-router-dom";
import { FavoritesProvider, useFavorites } from "../favorites.jsx";

const MENUS = [
  { to: "/", label: "장소", match: (p) => p === "/" || p.startsWith("/places") },
  { to: "/trips", label: "일정", match: (p) => p.startsWith("/trips") },
  { to: "/chat", label: "채팅", match: (p) => p.startsWith("/chat") },
  { to: "/plan", label: "AI플랜", match: (p) => p.startsWith("/plan") },
  { to: "/search", label: "유사도검색", match: (p) => p.startsWith("/search") },
  { to: "/favorites", label: "찜", match: (p) => p.startsWith("/favorites") },
];

export default function Layout() {
  return (
    <FavoritesProvider>
      <Menu />
      <Outlet />
    </FavoritesProvider>
  );
}

function Menu() {
  const { pathname } = useLocation();
  const { favorites, loaded } = useFavorites();

  return (
    <nav className="navbar navbar-expand sticky-top bg-body-tertiary border-bottom">
      <div className="container">
        <Link className="navbar-brand" to="/">
          <i className="bi bi-geo-alt-fill me-2"></i>경주 여행 도우미
        </Link>
        <ul className="navbar-nav ms-auto">
          {MENUS.map((m) => (
            <li className="nav-item" key={m.to}>
              <Link
                className={"nav-link" + (m.match(pathname) ? " active fw-bold" : "")}
                to={m.to}
              >
                {m.label}
                {m.to === "/favorites" && loaded && (
                  <span className="badge rounded-pill text-bg-danger ms-1">
                    {favorites.length}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
