import { createContext, useContext, useEffect, useRef, useState } from "react";
import { api } from "./api.js";

// 찜 목록을 한 곳에서 들고 있다가 상단 메뉴(개수) · 카드(하트) · 찜 화면이 함께 쓴다
const FavoritesContext = createContext(null);

export function FavoritesProvider({ children }) {
  const [favorites, setFavorites] = useState([]); // PlaceOut 배열, 최근에 찜한 것부터
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(new Set()); // 요청 중인 contentid

  useEffect(() => {
    api("/api/favorites")
      .then((data) => {
        setFavorites(data);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, []);

  function isFavorite(contentid) {
    return favorites.some((p) => p.contentid === contentid);
  }

  // 찜 ↔ 취소. 요청 중이면 아무것도 하지 않고, 실패하면 오류를 던진다(모양은 그대로)
  async function toggle(place) {
    const id = place.contentid;
    if (busy.current.has(id)) return;
    busy.current.add(id);
    try {
      if (isFavorite(id)) {
        await api(`/api/favorites/${id}`, { method: "DELETE" });
        setFavorites((list) => list.filter((p) => p.contentid !== id));
      } else {
        await api(`/api/favorites/${id}`, { method: "POST" });
        const { favorited, ...fields } = place; // 상세 응답의 favorited는 빼고 담는다
        setFavorites((list) => [fields, ...list]);
      }
    } finally {
      busy.current.delete(id);
    }
  }

  const value = { favorites, loaded, error, isFavorite, toggle };
  return (
    <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>
  );
}

export function useFavorites() {
  return useContext(FavoritesContext);
}
