import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { TYPES } from "../placeTypes.js";
import PlaceCard from "./PlaceCard.jsx";
import PlaceMap from "./PlaceMap.jsx";

export default function PlaceList() {
  const [places, setPlaces] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [query, setQuery] = useState({ title: "", type: "" }); // 마지막으로 검색한 조건
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [type, setType] = useState("");
  const [searched, setSearched] = useState(false);
  const [view, setView] = useState("list"); // "list" | "map"
  const lastRequest = useRef(0);

  function load(word, code, pageNo) {
    // 마지막에 보낸 요청의 응답만 화면에 반영한다
    const id = ++lastRequest.current;
    const params =
      `title=${encodeURIComponent(word)}` +
      `&contenttypeid=${encodeURIComponent(code)}` +
      `&page=${pageNo}`;
    return api(`/api/places?${params}`)
      .then((data) => {
        if (id !== lastRequest.current) return;
        setError("");
        setPlaces(data.items);
        setTotal(data.total);
        setPage(data.page);
        setPageSize(data.page_size);
        setQuery({ title: word, type: code });
        setSearched(true);
      })
      .catch((e) => {
        if (id !== lastRequest.current) return;
        setError(e.message);
      });
  }

  useEffect(() => {
    load("", "", 1);
  }, []);

  function onSubmit(e) {
    e.preventDefault();
    load(title, type, 1);
  }

  function goPage(pageNo) {
    load(query.title, query.type, pageNo).then(() => window.scrollTo({ top: 0 }));
  }

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="container py-4">
      <form className="input-group mb-4" onSubmit={onSubmit}>
        <select
          className="form-select flex-grow-0 w-auto"
          aria-label="종류"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="">전체</option>
          {Object.entries(TYPES).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="form-control"
          placeholder="장소 이름으로 검색"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          <i className="bi bi-search me-1"></i>검색
        </button>
      </form>
      <div className="btn-group mb-3" role="group" aria-label="보기 방식">
        <button
          type="button"
          className={"btn btn-outline-primary" + (view === "list" ? " active" : "")}
          aria-pressed={view === "list"}
          onClick={() => setView("list")}
        >
          <i className="bi bi-list-ul me-1"></i>목록
        </button>
        <button
          type="button"
          className={"btn btn-outline-primary" + (view === "map" ? " active" : "")}
          aria-pressed={view === "map"}
          onClick={() => setView("map")}
        >
          <i className="bi bi-map me-1"></i>지도
        </button>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      {view === "map" && <PlaceMap title={query.title} type={query.type} />}
      {view === "list" && searched && !error && places.length === 0 && (
        <p className="text-muted">검색 결과가 없습니다.</p>
      )}
      {view === "list" && (
        <div className="row g-3">
          {places.map((p) => (
            <PlaceCard key={p.contentid} place={p} />
          ))}
        </div>
      )}
      {view === "list" && totalPages > 1 && (
        <nav className="d-flex justify-content-center align-items-center gap-3 mt-4">
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={page <= 1}
            onClick={() => goPage(page - 1)}
          >
            이전
          </button>
          <span>
            {page} / {totalPages}
          </span>
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={page >= totalPages}
            onClick={() => goPage(page + 1)}
          >
            다음
          </button>
        </nav>
      )}
    </div>
  );
}
