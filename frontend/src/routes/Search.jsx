import { useState } from "react";
import { api } from "../api.js";
import PlaceCard from "./PlaceCard.jsx";

// 문장으로 비슷한 장소를 찾는다 (유사도 검색)
export default function Search() {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState([]);
  const [searched, setSearched] = useState(false); // 한 번이라도 검색했는지
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError("");
    try {
      const data = await api(`/api/places/similar?q=${encodeURIComponent(q)}`);
      setPlaces(data);
      setSearched(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container py-4">
      <h1 className="h4 mb-4">
        <i className="bi bi-stars text-primary me-2"></i>유사도 검색
      </h1>
      <form className="input-group mb-4" onSubmit={onSubmit}>
        <input
          type="search"
          className="form-control"
          placeholder="원하는 분위기나 장소를 문장으로 적어 보세요"
          aria-label="검색어"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={loading}>
          <i className="bi bi-search me-1"></i>
          {loading ? "찾는 중…" : "찾기"}
        </button>
      </form>
      {error && <div className="alert alert-danger">{error}</div>}
      {searched && !error && places.length === 0 && (
        <p className="text-muted">검색 결과가 없습니다.</p>
      )}
      <div className="row g-3">
        {places.map((p) => (
          <PlaceCard key={p.contentid} place={p} />
        ))}
      </div>
    </div>
  );
}
