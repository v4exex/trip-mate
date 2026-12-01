import { useEffect, useRef, useState } from "react";
import { useNavigationType, useSearchParams } from "react-router-dom";
import { api } from "../api.js";
import { TYPES, TYPE_COLORS } from "../placeTypes.js";
import PlaceCard from "./PlaceCard.jsx";
import PlaceMap from "./PlaceMap.jsx";

// 목록 상태(검색어 · 종류 · 페이지 · 보기 방식)는 주소에 둔다: /?title=한옥&type=32&page=3&view=map
// 그래서 상세에 갔다가 뒤로 가거나 새로고침해도 그대로 돌아온다. 기본값은 주소에서 생략한다
export default function PlaceList() {
  const [params, setParams] = useSearchParams();
  const query = { title: params.get("title") ?? "", type: params.get("type") ?? "" }; // 지금 검색 조건
  const pageParam = parseInt(params.get("page"), 10);
  const page = pageParam >= 1 ? pageParam : 1;
  const view = params.get("view") === "map" ? "map" : "list"; // "list" | "map"

  const [places, setPlaces] = useState([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [error, setError] = useState("");
  const [title, setTitle] = useState(query.title); // 입력 중인 값 (검색을 눌러야 주소에 반영된다)
  const [type, setType] = useState(query.type);
  const [searched, setSearched] = useState(false);
  const lastRequest = useRef(0);

  // 스크롤 위치: 목록 보기에서 스크롤할 때마다 주소(검색 조건 · 페이지)별로 sessionStorage에 적어 둔다.
  // 뒤로 가기(POP)로 돌아왔을 때만, 목록을 다 그린 뒤 그 위치로 올린다 (새 검색 · 페이지 이동은 맨 위)
  const navType = useNavigationType();
  const restoreY = useRef(null); // 복원할 위치 (한 번만 쓴다)
  const scrollKey = () => "placeListScroll:" + window.location.search;
  useEffect(() => {
    if (navType !== "POP") return;
    try {
      const saved = sessionStorage.getItem(scrollKey());
      if (saved !== null) restoreY.current = Number(saved);
    } catch {
      // 저장소를 못 쓰면 복원만 건너뛴다
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (view !== "list") return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        try {
          sessionStorage.setItem(scrollKey(), String(window.scrollY));
        } catch {
          // 저장하지 못해도 화면에는 영향이 없다
        }
      });
    };
    window.addEventListener("scroll", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [view]);
  useEffect(() => {
    if (restoreY.current === null || !searched || view !== "list") return;
    window.scrollTo({ top: restoreY.current });
    restoreY.current = null;
  }, [places, searched, view]);

  // 주소를 바꾼다 (값이 기본값이면 지운다)
  function update(changes, options) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      const isDefault = value === "" || (key === "page" && value === 1) || (key === "view" && value === "list");
      if (isDefault) next.delete(key);
      else next.set(key, String(value));
    }
    setParams(next, options);
  }

  // 주소가 바뀌면(검색 · 페이지 이동 · 뒤로 가기) 그 조건으로 불러온다. 마지막에 보낸 요청의 응답만 반영한다
  useEffect(() => {
    const id = ++lastRequest.current;
    const q =
      `title=${encodeURIComponent(query.title)}` +
      `&contenttypeid=${encodeURIComponent(query.type)}` +
      `&page=${page}`;
    api(`/api/places?${q}`)
      .then((data) => {
        if (id !== lastRequest.current) return;
        setError("");
        setPlaces(data.items);
        setTotal(data.total);
        setPageSize(data.page_size);
        setSearched(true);
      })
      .catch((e) => {
        if (id !== lastRequest.current) return;
        setError(e.message);
      });
    setTitle(query.title); // 뒤로 가기로 조건이 바뀌면 입력칸도 맞춘다
    setType(query.type);
  }, [query.title, query.type, page]); // eslint-disable-line react-hooks/exhaustive-deps

  function onSubmit(e) {
    e.preventDefault();
    update({ title, type, page: 1 });
  }

  function goPage(pageNo) {
    update({ page: pageNo });
    window.scrollTo({ top: 0 });
  }

  const totalPages = Math.ceil(total / pageSize);
  // 번호는 10개씩 묶어 보인다 (1~10, 11~20, …). 지금 페이지가 든 묶음을 보인다
  const firstNo = Math.floor((page - 1) / 10) * 10 + 1;
  const pageNumbers = Array.from(
    { length: Math.max(Math.min(firstNo + 9, totalPages) - firstNo + 1, 0) },
    (_, i) => firstNo + i
  );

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
          onClick={() => update({ view: "list" }, { replace: true })}
        >
          <i className="bi bi-list-ul me-1"></i>목록
        </button>
        <button
          type="button"
          className={"btn btn-outline-primary" + (view === "map" ? " active" : "")}
          aria-pressed={view === "map"}
          onClick={() => update({ view: "map" }, { replace: true })}
        >
          <i className="bi bi-map me-1"></i>지도
        </button>
      </div>
      {view === "list" && (
        <div className="d-flex flex-wrap align-items-center gap-2 small mb-3">
          <button
            type="button"
            className={`btn btn-sm rounded-pill px-3 py-1 ${
              query.type === "" ? "btn-dark" : "btn-outline-secondary"
            }`}
            aria-pressed={query.type === ""}
            onClick={() => update({ type: "", page: 1 })}
          >
            모두 보기
          </button>
          {Object.entries(TYPES).map(([code, name]) => {
            const on = query.type === code;
            const color = TYPE_COLORS[code];
            return (
              <button
                key={code}
                type="button"
                className="btn btn-sm rounded-pill d-inline-flex align-items-center gap-1 px-2 py-1"
                style={
                  on
                    ? { background: `${color}1f`, border: `1px solid ${color}`, color: "#212529" }
                    : { background: "#f1f3f5", border: "1px solid #dee2e6", color: "#868e96" }
                }
                aria-pressed={on}
                onClick={() => update({ type: code, page: 1 })}
              >
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    background: on ? color : "#ced4da",
                    display: "inline-block",
                  }}
                ></span>
                {name}
              </button>
            );
          })}
        </div>
      )}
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
        <nav aria-label="페이지" className="mt-5 mb-2">
          <style>{`
            .pager { display:flex; justify-content:center; align-items:center; flex-wrap:wrap; gap:6px; }
            .pager button {
              min-width:40px; height:40px; padding:0 12px; border:0; border-radius:20px;
              background:transparent; color:#495057; font-weight:500;
              display:inline-flex; align-items:center; justify-content:center; gap:4px;
              transition:background .15s, color .15s, transform .15s, box-shadow .15s;
            }
            .pager button:hover:not(:disabled):not(.on) { background:#e7f1ff; color:#0d6efd; }
            .pager button:active:not(:disabled) { transform:scale(.94); }
            .pager button:focus-visible { outline:2px solid #0d6efd; outline-offset:2px; }
            .pager button.on {
              background:linear-gradient(135deg,#0d6efd,#3d8bfd); color:#fff; font-weight:700;
              box-shadow:0 4px 12px rgba(13,110,253,.35);
            }
            .pager button.edge { background:#f1f3f5; }
            .pager button:disabled { opacity:.35; cursor:not-allowed; }
          `}</style>
          <div className="pager">
            <button type="button" className="edge" disabled={page <= 1} onClick={() => goPage(page - 1)}>
              <i className="bi bi-chevron-left"></i>이전
            </button>
            {pageNumbers.map((n) => (
              <button
                key={n}
                type="button"
                className={n === page ? "on" : ""}
                aria-current={n === page ? "page" : undefined}
                onClick={() => n !== page && goPage(n)}
              >
                {n}
              </button>
            ))}
            <button type="button" className="edge" disabled={page >= totalPages} onClick={() => goPage(page + 1)}>
              다음<i className="bi bi-chevron-right"></i>
            </button>
          </div>
          <div className="text-center text-muted small mt-2">
            {page} / {totalPages} 페이지 · 전체 {total}곳
          </div>
        </nav>
      )}
    </div>
  );
}
