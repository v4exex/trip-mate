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

// 검색 조건에 맞는 장소를 모두 불러와(쪽 20개씩 전부) 지도에 마커로 보인다
export default function PlaceMap({ title, type }) {
  const { isFavorite, toggle, loaded } = useFavorites();
  const box = useRef(null);
  const [kakao, setKakao] = useState(null);
  const [places, setPlaces] = useState(null); // null이면 아직 불러오는 중
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [heartError, setHeartError] = useState("");
  const mapRef = useRef(null);
  const clustererRef = useRef(null);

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
    const base = `title=${encodeURIComponent(title)}&contenttypeid=${encodeURIComponent(type)}`;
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
  }, [title, type]);

  // 장소가 바뀌면 마커를 다시 그린다
  useEffect(() => {
    if (!kakao || !mapRef.current || !places) return;
    const images = {};
    const bounds = new kakao.maps.LatLngBounds();
    const markers = [];
    for (const p of places) {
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
      bounds.extend(position);
    }
    clustererRef.current.clear();
    clustererRef.current.addMarkers(markers);
    if (markers.length > 0) mapRef.current.setBounds(bounds);
  }, [kakao, places]);

  function onHeart() {
    setHeartError("");
    toggle(selected).catch((e) => setHeartError(e.message));
  }

  const favorited = selected ? isFavorite(selected.contentid) : false;

  return (
    <div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="d-flex flex-wrap gap-3 small mb-2">
        {Object.entries(TYPES).map(([code, name]) => (
          <span key={code}>
            <i className="bi bi-circle-fill me-1" style={{ color: TYPE_COLORS[code] }}></i>
            {name}
          </span>
        ))}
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
            : `${places.length}곳 · 마커를 누르면 장소 정보가 보입니다.`}
      </p>
    </div>
  );
}
