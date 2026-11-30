import { useFavorites } from "../favorites.jsx";
import PlaceCard from "./PlaceCard.jsx";

export default function Favorites() {
  const { favorites: places, loaded, error } = useFavorites();

  return (
    <div className="container py-4">
      <h1 className="h4 mb-4">
        <i className="bi bi-heart-fill text-danger me-2"></i>찜한 장소
      </h1>
      {error && <div className="alert alert-danger">{error}</div>}
      {loaded && places.length === 0 && (
        <p className="text-muted">찜한 장소가 없습니다.</p>
      )}
      <div className="row g-3">
        {places.map((p) => (
          <PlaceCard key={p.contentid} place={p} />
        ))}
      </div>
    </div>
  );
}
