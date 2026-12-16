import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useFavorites } from "../favorites.jsx";
import { loadKakao } from "../kakao.js";
import { TYPES, TYPE_COLORS, typeName } from "../placeTypes.js";

const NO_IMAGE = "/no-image.svg";
const GYEONGJU = { lat: 35.8562, lng: 129.2247 };

// 종류 색의 핀 모양 마커 이미지 (SVG)
function pinImage(kakao, color) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36">` +
    `<path d="M14 1C7 1 1.5 6.5 1.5 13.5 1.5 23 14 35 14 35s12.5-12 12.5-21.5C26.5 6.5 21 1 14 1z" ` +
    `fill="${color}" stroke="#fff" stroke-width="2"/><circle cx="14" cy="13.5" r="4.5" fill="#fff"/></svg>`;
  return new kakao.maps.MarkerImage(
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
    new kakao.maps.Size(28, 36),
    { offset: new kakao.maps.Point(14, 36) }
  );
}

// 클러스터 동그라미를 도넛으로 칠한다: 고리는 묶인 장소의 종류 비율(범례와 같은 색), 가운데는 개수.
// 카카오 기본 동그라미는 개수 자릿수로만 색이 정해져 종류와 상관이 없다
function paintCluster(cluster, types) {
  const el = cluster.getClusterMarker().getContent();
  const markers = cluster.getMarkers();
  const n = markers.length;
  const counts = {};
  for (const m of markers) {
    const t = types.get(m);
    counts[t] = (counts[t] || 0) + 1;
  }
  let at = 0;
  const stops = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([t, c]) => {
      const from = at;
      at += (c / n) * 100;
      return `${TYPE_COLORS[t] ?? "#6c757d"} ${from}% ${at}%`;
    });
  const size = n < 10 ? 42 : n < 100 ? 50 : 60;
  Object.assign(el.style, {
    width: `${size}px`,
    height: `${size}px`,
    lineHeight: "normal",
    background: `conic-gradient(${stops.join(",")})`,
    backgroundPosition: "0 0",
    borderRadius: "50%",
    boxShadow: "0 2px 8px rgba(0,0,0,.35)",
    boxSizing: "border-box",
    padding: "6px",
  });
  // n은 숫자라 그대로 넣어도 안전하다
  el.innerHTML =
    `<div style="width:100%;height:100%;border-radius:50%;background:#fff;color:#212529;` +
    `display:flex;align-items:center;justify-content:center;font-size:${n < 100 ? 14 : 16}px;` +
    `font-weight:700">${n}</div>`;
}

// 검색 조건에 맞는 장소를 모두 불러와(쪽 20개씩 전부) 지도에 마커로 보인다
export default function PlaceMap({ title, type, region = "", sigungu = "" }) {
  const { isFavorite, toggle, loaded } = useFavorites();
  const box = useRef(null);
  const [kakao, setKakao] = useState(null);
  const [places, setPlaces] = useState(null); // null이면 아직 불러오는 중
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [heartError, setHeartError] = useState("");
  const mapRef = useRef(null);
  const clustererRef = useRef(null);
  const fitted = useRef(null); // 지도 위치를 맞춘 장소 목록
  const markerTypes = useRef(new Map()); // 마커 → 종류 (클러스터 색 비율용)
  const [off, setOff] = useState(() => new Set()); // 지도에서 끈 종류 (contenttypeid)

  // 지도 라이브러리 + 지도 만들기 (한 번)
  useEffect(() => {
    let ignore = false;
    loadKakao()
      .then((k) => {
        if (ignore || !box.current) return;
        const map = new k.maps.Map(box.current, {
          center: new k.maps.LatLng(GYEONGJU.lat, GYEONGJU.lng),
          level: 8,
        });
        mapRef.current = map;
        clustererRef.current = new k.maps.MarkerClusterer({
          map,
          averageCenter: true,
          minLevel: 6,
        });
        k.maps.event.addListener(clustererRef.current, "clustered", (clusters) => {
          for (const c of clusters) paintCluster(c, markerTypes.current);
        });
        k.maps.event.addListener(map, "click", () => setSelected(null));
        setKakao(k);
      })
      .catch((e) => !ignore && setError(e.message));
    return () => {
      ignore = true;
      mapRef.current = null;
      clustererRef.current = null;
    };
  }, []);

  // 조건이 바뀌면 그 결과 전체를 불러온다. 늦게 온 응답은 버린다
  useEffect(() => {
    let ignore = false;
    const base =
      `title=${encodeURIComponent(title)}&contenttypeid=${encodeURIComponent(type)}` +
      `&region=${encodeURIComponent(region)}&sigungu=${encodeURIComponent(sigungu)}`;
    api(`/api/places?${base}&page=1`)
      .then(async (first) => {
        const pages = Math.ceil(first.total / first.page_size);
        const rest = await Promise.all(
          Array.from({ length: Math.max(pages - 1, 0) }, (_, i) =>
            api(`/api/places?${base}&page=${i + 2}`).then((d) => d.items)
          )
        );
        if (ignore) return;
        setError("");
        setSelected(null);
        setPlaces([...first.items, ...rest.flat()]);
      })
      .catch((e) => !ignore && setError(e.message));
    return () => {
      ignore = true;
    };
  }, [title, type, region, sigungu]);

  // 장소 · 꺼 둔 종류가 바뀌면 마커를 다시 그린다. 지도 위치는 장소가 새로 왔을 때만 맞춘다
  useEffect(() => {
    if (!kakao || !mapRef.current || !places) return;
    const images = {};
    const bounds = new kakao.maps.LatLngBounds();
    const markers = [];
    const types = new Map();
    for (const p of places) {
      if (off.has(p.contenttypeid)) continue;
      const lat = parseFloat(p.mapy);
      const lng = parseFloat(p.mapx);
      // 좌표가 없거나 한국 밖(예: 0, 0)인 장소는 건너뛴다. 하나라도 끼면 지도가 세계로 줄어든다
      if (!(lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132)) continue;
      const color = TYPE_COLORS[p.contenttypeid] ?? "#6c757d";
      images[color] ??= pinImage(kakao, color);
      const position = new kakao.maps.LatLng(lat, lng);
      const marker = new kakao.maps.Marker({ position, image: images[color], title: p.title });
      kakao.maps.event.addListener(marker, "click", () => {
        setHeartError("");
        setSelected(p);
      });
      markers.push(marker);
      types.set(marker, p.contenttypeid);
      bounds.extend(position);
    }
    markerTypes.current = types;
    clustererRef.current.clear();
    clustererRef.current.addMarkers(markers);
    if (fitted.current !== places && markers.length > 0) {
      mapRef.current.setBounds(bounds);
      fitted.current = places;
    }
  }, [kakao, places, off]);

  // 종류를 켜고 끈다. 꺼진 종류의 장소 카드가 열려 있으면 닫는다
  // 전체가 켜진 상태에서 종류를 누르면 그 종류만 남긴다. 그 뒤로는 눌러서 하나씩 더하고 뺀다
  // 모두 꺼지면 전체로 돌아간다
  function toggleType(code) {
    const codes = Object.keys(TYPES);
    let next;
    if (off.size === 0) {
      next = new Set(codes.filter((c) => c !== code));
    } else {
      next = new Set(off);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      if (next.size === codes.length) next = new Set();
    }
    setOff(next);
    if (selected && next.has(String(selected.contenttypeid))) setSelected(null);
  }

  function onHeart() {
    setHeartError("");
    toggle(selected).catch((e) => setHeartError(e.message));
  }

  const favorited = selected ? isFavorite(selected.contentid) : false;

  return (
    <div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="d-flex flex-wrap align-items-center gap-2 small mb-2">
        <button
          type="button"
          className={`btn btn-sm rounded-pill d-inline-flex align-items-center gap-1 px-3 py-1 ${
            off.size === 0 ? "btn-dark" : "btn-outline-secondary"
          }`}
          aria-pressed={off.size === 0}
          onClick={() => setOff(new Set())}
        >
          모두 보기
          {places && <span style={{ opacity: 0.6, fontSize: "0.85em" }}>{places.length}</span>}
        </button>
        {Object.entries(TYPES).map(([code, name]) => {
          const on = off.size > 0 && !off.has(code);
          const color = TYPE_COLORS[code];
          const count = (places || []).filter((p) => p.contenttypeid === code).length;
          return (
            <button
              key={code}
              type="button"
              className="btn btn-sm rounded-pill d-inline-flex align-items-center gap-1 px-2 py-1"
              style={
                on
                  ? { background: `${color}33`, border: `1px solid ${color}`, color: "var(--ink)" }
                  : {
                      background: "transparent",
                      border: "1px solid var(--line)",
                      color: "var(--muted)",
                    }
              }
              aria-pressed={on}
              aria-label={`${name} 지도에 보이기`}
              onClick={() => toggleType(code)}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: on ? color : "var(--muted)",
                  display: "inline-block",
                }}
              ></span>
              {name}
              {places && <span style={{ opacity: 0.6, fontSize: "0.85em" }}>{count}</span>}
            </button>
          );
        })}
      </div>
      <div className="position-relative">
        <div ref={box} className="rounded border" style={{ height: "70vh" }}></div>
        {selected && (
          <div
            className="card position-absolute bottom-0 start-50 translate-middle-x mb-3 shadow"
            style={{ width: "min(92%, 420px)", zIndex: 10 }}
          >
            <div className="row g-0">
              <div className="col-4">
                <img
                  src={selected.firstimage || NO_IMAGE}
                  alt={selected.title}
                  className="w-100 h-100 rounded-start"
                  style={{ objectFit: "cover", aspectRatio: "1 / 1" }}
                  onError={(e) => {
                    if (!e.currentTarget.src.endsWith(NO_IMAGE)) e.currentTarget.src = NO_IMAGE;
                  }}
                />
              </div>
              <div className="col-8">
                <div className="card-body p-2">
                  <div className="d-flex justify-content-between align-items-start gap-2">
                    <div>
                      <span className="badge text-bg-secondary mb-1">
                        {typeName(selected.contenttypeid)}
                      </span>
                      <h2 className="h6 mb-1">
                        <Link
                          className="text-decoration-none text-reset"
                          to={`/places/${selected.contentid}`}
                        >
                          {selected.title}
                        </Link>
                      </h2>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger flex-shrink-0"
                      aria-label={favorited ? "찜 취소" : "찜하기"}
                      aria-pressed={favorited}
                      disabled={!loaded}
                      onClick={onHeart}
                    >
                      <i className={favorited ? "bi bi-heart-fill" : "bi bi-heart"}></i>
                    </button>
                  </div>
                  <p className="small text-muted mb-1">{selected.addr1}</p>
                  {selected.firstimage && (
                    <div className="small text-muted">사진 출처: 한국관광공사</div>
                  )}
                  {heartError && <div className="small text-danger">{heartError}</div>}
                  <Link to={`/places/${selected.contentid}`} className="small">
                    상세 보기
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      <p className="small text-muted mt-2">
        {places === null
          ? error
            ? ""
            : "장소를 불러오는 중…"
          : places.length === 0
            ? "검색 결과가 없습니다."
            : off.size === 0
              ? `${places.length}곳 · 마커를 누르면 장소 정보가 보입니다.`
              : `${places.filter((p) => !off.has(p.contenttypeid)).length}곳 (전체 ${places.length}곳) · 마커를 누르면 장소 정보가 보입니다.`}
      </p>
    </div>
  );
}
