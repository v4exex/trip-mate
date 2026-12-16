import { useEffect, useRef, useState } from "react";
import { Link, useNavigationType, useSearchParams } from "react-router-dom";
import { api } from "../api.js";
import { TYPES, TYPE_COLORS } from "../placeTypes.js";
import PlaceCard from "./PlaceCard.jsx";
import PlaceMap from "./PlaceMap.jsx";
import HeroCollage from "./HeroCollage.jsx";

// 목록 상태(검색어 · 종류 · 지역 · 페이지 · 보기 방식)는 주소에 둔다: /?title=한옥&type=32&region=41&sigungu=110&page=3&view=map
// 그래서 상세에 갔다가 뒤로 가거나 새로고침해도 그대로 돌아온다. 기본값은 주소에서 생략한다
export default function PlaceList() {
  const [params, setParams] = useSearchParams();
  const query = {
    title: params.get("title") ?? "",
    type: params.get("type") ?? "",
    region: params.get("region") ?? "", // 시도 코드
    sigungu: params.get("sigungu") ?? "", // 시군구 코드 (시도와 함께만)
  }; // 지금 검색 조건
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
  const [heroPlaces, setHeroPlaces] = useState([]);
  const [regions, setRegions] = useState([]); // 장소가 있는 시도 · 시군구 (콤보용)
  const lastRequest = useRef(0);

  // 지역 목록은 처음 한 번만 받는다. 못 받아도 목록은 뜬다 (콤보만 비어 있다)
  useEffect(() => {
    api("/api/regions")
      .then((data) => setRegions(data.items))
      .catch(() => setRegions([]));
  }, []);
  const sigunguList = regions.find((r) => r.code === query.region)?.sigungu ?? [];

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
      `&region=${encodeURIComponent(query.region)}` +
      `&sigungu=${encodeURIComponent(query.sigungu)}` +
      `&page=${page}`;
    api(`/api/places?${q}`)
      .then((data) => {
        if (id !== lastRequest.current) return;
        setError("");
        setPlaces(data.items);
        setTotal(data.total);
        setPageSize(data.page_size);
        setSearched(true);
        // 첫 화면 사진은 처음 받은 목록에서 한 번만 고른다 (검색해도 바뀌지 않게)
        setHeroPlaces((prev) => (prev.length ? prev : data.items.filter((p) => p.firstimage).slice(0, 3)));
      })
      .catch((e) => {
        if (id !== lastRequest.current) return;
        setError(e.message);
      });
    setTitle(query.title); // 뒤로 가기로 조건이 바뀌면 입력칸도 맞춘다
    setType(query.type);
  }, [query.title, query.type, query.region, query.sigungu, page]); // eslint-disable-line react-hooks/exhaustive-deps

  function onSubmit(e) {
    e.preventDefault();
    update({ title, type, page: 1 });
    // 첫 화면 그림이 길어 결과가 화면 아래에 있으므로, 검색하면 목록 맨 위로 내려 준다
    document.getElementById("places")?.scrollIntoView();
  }

  function goPage(pageNo) {
    update({ page: pageNo });
    // 첫 화면 그림은 건너뛰고 목록 맨 위로 간다
    document.getElementById("places")?.scrollIntoView();
  }

  const totalPages = Math.ceil(total / pageSize);
  // 번호는 10개씩 묶어 보인다 (1~10, 11~20, …). 지금 페이지가 든 묶음을 보인다
  const firstNo = Math.floor((page - 1) / 10) * 10 + 1;
  const pageNumbers = Array.from(
    { length: Math.max(Math.min(firstNo + 9, totalPages) - firstNo + 1, 0) },
    (_, i) => firstNo + i
  );

  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <h1>
              가고 싶은 곳을 모으면,
              <br />
              여행이 됩니다
            </h1>
            <p>
              관광지와 맛집, 숙소를 찾아 찜하고, 날짜별 일정과 지도로 정리하세요. 일정 짜기는 AI채팅에 맡겨도
              됩니다.
            </p>
            <form className="input-group hero-search" onSubmit={onSubmit}>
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
                aria-label="장소 이름"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                <i className="bi bi-search me-1"></i>검색
              </button>
            </form>
            <Link className="hero-plan" to="/plan">
              <i className="bi bi-stars"></i>AI채팅으로 일정 만들기
            </Link>
          </div>
          <HeroCollage places={heroPlaces} />
        </div>
      </section>
      <div className="container pb-4 places" id="places">
        <div className="d-flex flex-wrap gap-2 mb-3 region-select">
          <select
            className="form-select form-select-sm w-auto"
            aria-label="시도"
            value={query.region}
            onChange={(e) => update({ region: e.target.value, sigungu: "", page: 1 })}
          >
            <option value="">전체 지역</option>
            {regions.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name} ({r.count})
              </option>
            ))}
          </select>
          <select
            className="form-select form-select-sm w-auto"
            aria-label="시군구"
            value={query.sigungu}
            disabled={!query.region || sigunguList.length === 0}
            onChange={(e) => update({ sigungu: e.target.value, page: 1 })}
          >
            <option value="">전체 시군구</option>
            {sigunguList.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name} ({s.count})
              </option>
            ))}
          </select>
        </div>
        <div className="places-bar">
          <div className="btn-group" role="group" aria-label="보기 방식">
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
            <div className="chips">
              <button
                type="button"
                className="chip"
                aria-pressed={query.type === ""}
                onClick={() => update({ type: "", page: 1 })}
              >
                모두 보기
              </button>
              {Object.entries(TYPES).map(([code, name]) => (
                <button
                  key={code}
                  type="button"
                  className="chip"
                  style={{ "--c": TYPE_COLORS[code] }}
                  aria-pressed={query.type === code}
                  onClick={() => update({ type: code, page: 1 })}
                >
                  <span className="dot"></span>
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
        {error && <div className="alert alert-danger">{error}</div>}
        {view === "map" && <PlaceMap title={query.title} type={query.type} region={query.region} sigungu={query.sigungu} />}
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
    </>
  );
}
