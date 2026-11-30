import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { distanceM, formatDistance, formatDuration, validPoint } from "../geo.js";
import { loadKakao } from "../kakao.js";
import { bestOrder, pathLength } from "../routeOrder.js";

const GYEONGJU = { lat: 35.8562, lng: 129.2247 };
// 일차별 색 (일차가 더 많으면 처음부터 다시 쓴다)
const DAY_COLORS = ["#0d6efd", "#dc3545", "#198754", "#fd7e14", "#6f42c1", "#d63384", "#20c997"];
const dayColor = (day) => DAY_COLORS[(day - 1) % DAY_COLORS.length];

const legKey = (leg) => `${leg.from.place.contentid}>${leg.to.place.contentid}`;

// 순서대로 잇는 구간들
const makeLegs = (stops) =>
  stops.slice(1).map((s, i) => ({ from: stops[i], to: s, straight: distanceM(stops[i], s) }));

// 이 곳 수까지는 모든 쌍의 자동차 길로 추천 순서를 고른다 (6곳이면 30번 요청)
const ROAD_MAX = 6;
const MAX_ACTIVE = 4; // 한 번에 보내는 길찾기 요청 수

// 모든 쌍의 길을 받은 일차의 추천 순서 (받는 중이면 null). 길을 못 구한 쌍은 직선거리로 친다
function roadAlt(d, routes) {
  if (!d.pairs.every((l) => legKey(l) in routes)) return null;
  const dist = (i, j) => {
    const r = routes[legKey({ from: d.stops[i], to: d.stops[j] })];
    return r ? r.distance : distanceM(d.stops[i], d.stops[j]);
  };
  const { order, exact } = bestOrder(d.stops, dist);
  const same = order.every((v, i) => v === i);
  if (same || pathLength(d.stops, order, dist) >= pathLength(d.stops, [...d.stops.keys()], dist) - 1) {
    return null;
  }
  const stops = order.map((v, i) => ({ ...d.stops[v], no: i + 1 }));
  return { stops, legs: makeLegs(stops), exact };
}

// 번호가 적힌 핀 이미지 (SVG). 번호는 숫자만 들어간다
function numberPin(kakao, color, n) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42">` +
    `<path d="M17 1C8.5 1 2 7.5 2 16c0 11 15 25 15 25s15-14 15-25C32 7.5 25.5 1 17 1z" ` +
    `fill="${color}" stroke="#fff" stroke-width="2"/>` +
    `<text x="17" y="21.5" text-anchor="middle" font-family="sans-serif" font-size="15" ` +
    `font-weight="bold" fill="#fff">${n}</text></svg>`;
  return new kakao.maps.MarkerImage(
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
    new kakao.maps.Size(34, 42),
    { offset: new kakao.maps.Point(17, 42) }
  );
}

// 일정에 담은 장소를 일차별로 1번, 2번, 3번… 번호를 달아 자동차 길로 잇고 거리 · 시간을 보인다.
// 길을 못 구한 구간(요청 중 · 실패)은 점선 직선과 직선거리로 보인다
export default function TripMap({ trip }) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const drawn = useRef([]); // 지금 지도에 올린 마커 · 선 · 라벨
  const routeCache = useRef({}); // 구간 키 → 경로 | null(실패). 일정이 바뀌어도 받은 것은 다시 묻지 않는다
  const pending = useRef(new Set()); // 요청 중인 구간 키
  const queue = useRef([]); // 아직 요청하지 않은 구간
  const active = useRef(0); // 요청 중인 수
  const alive = useRef(true);
  const [kakao, setKakao] = useState(null);
  const [error, setError] = useState("");
  const [hidden, setHidden] = useState(() => new Set()); // 지도에서 뺀 일차
  const [preview, setPreview] = useState(() => new Set()); // 추천 순서로 미리 보는 일차
  const [selected, setSelected] = useState(null);
  const [routes, setRoutes] = useState({});
  const [finding, setFinding] = useState(0); // 요청 중인 구간 수

  // 일차별 코스: items는 서버가 일차 → 담은 순서로 준다. 좌표가 없는 장소는 뺀다
  // 각 일차에는 더 짧은 순서(alt)가 있으면 함께 담는다 (직선거리로 고른 후보. 실제로 짧은지는 길을 받은 뒤 본다)
  const { days: base, skipped } = useMemo(() => {
    let skipped = 0;
    const days = [];
    for (let day = 1; day <= trip.day_count; day++) {
      const stops = [];
      for (const it of trip.items.filter((x) => x.day === day)) {
        const lat = parseFloat(it.place.mapy);
        const lng = parseFloat(it.place.mapx);
        if (!validPoint(lat, lng)) {
          skipped++;
          continue;
        }
        stops.push({ no: stops.length + 1, place: it.place, lat, lng });
      }
      let alt = null;
      let pairs = [];
      if (stops.length >= 3 && stops.length <= ROAD_MAX) {
        // 장소가 적으면 모든 쌍(방향까지)의 자동차 길을 받아 그 거리로 순서를 고른다 (roadAlt)
        pairs = stops.flatMap((a) =>
          stops.filter((b) => b !== a).map((b) => ({ from: a, to: b, straight: distanceM(a, b) }))
        );
      } else if (stops.length > ROAD_MAX) {
        // 많으면 호출이 너무 늘어서 직선거리로 후보를 고른다
        const { order, exact } = bestOrder(stops);
        const same = order.every((v, i) => v === i);
        if (!same && pathLength(stops, order) < pathLength(stops, [...stops.keys()]) - 1) {
          const altStops = order.map((v, i) => ({ ...stops[v], no: i + 1 }));
          alt = { stops: altStops, legs: makeLegs(altStops), exact };
        }
      }
      days.push({ day, stops, legs: makeLegs(stops), pairs, alt });
    }
    return { days, skipped };
  }, [trip]);

  // 모든 쌍의 길을 받으면 그 거리로 추천 순서를 정한다
  const days = useMemo(
    () => base.map((d) => (d.pairs.length ? { ...d, alt: roadAlt(d, routes) } : d)),
    [base, routes]
  );

  // 추천 순서를 미리 보는 일차는 그 순서로 바꿔 그린다 (원래 순서는 orig에 둔다)
  const view = days.map((d) =>
    preview.has(d.day) && d.alt ? { ...d, stops: d.alt.stops, legs: d.alt.legs, orig: d.legs } : d
  );
  const shown = view.filter((d) => !hidden.has(d.day));

  // 원래 순서 · 추천 순서의 길을 모두 받았고 1km 이상 짧아질 때만 제안한다
  const suggestions = days
    .filter((d) => d.alt)
    .map((d) => {
      const now = sumLegs(d.legs);
      const rec = sumLegs(d.alt.legs);
      if (now.straight > 0 || rec.straight > 0) return null; // 아직 받는 중이거나 길을 못 구함
      if (now.distance - rec.distance < 1000) return null;
      return {
        day: d.day,
        now,
        rec,
        saved: now.distance - rec.distance,
        savedTime: now.duration - rec.duration,
        alt: d.alt,
        stops: d.stops,
      };
    })
    .filter(Boolean);

  // 그 일차만 지도에 보이고(나머지는 체크 끔) 총계도 그 일차만 된다. 이미 그 일차만 보이면 모두 켠다
  function soloDay(day) {
    const only = shown.length === 1 && shown[0].day === day;
    setHidden(only ? new Set() : new Set(days.map((d) => d.day).filter((x) => x !== day)));
  }

  function togglePreview(day) {
    setPreview((prev) => {
      const next = new Set(prev);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  }

  function toggleDay(day) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  }

  // 구간마다 서버에 자동차 길을 묻는다 (받은 것 · 요청 중인 것은 건너뛴다)
  useEffect(() => {
    alive.current = true;
    // 지금 순서의 구간을 먼저, 그다음 추천용(모든 쌍 · 직선으로 고른 후보)을 줄에 세운다
    const wanted = [
      ...base.flatMap((d) => d.legs),
      ...base.flatMap((d) => [...d.pairs, ...(d.alt ? d.alt.legs : [])]),
    ];
    for (const leg of wanted) {
      const key = legKey(leg);
      if (key in routeCache.current || pending.current.has(key)) continue;
      pending.current.add(key);
      queue.current.push(leg);
      setFinding((n) => n + 1);
    }
    pump();
    return () => {
      alive.current = false;
    };
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  // 줄에 선 구간을 MAX_ACTIVE개씩 요청한다 (한꺼번에 보내면 호출 제한에 걸릴 수 있다)
  function pump() {
    while (active.current < MAX_ACTIVE && queue.current.length) {
      const leg = queue.current.shift();
      const key = legKey(leg);
      active.current++;
      api(
        `/api/directions?origin=${encodeURIComponent(leg.from.place.contentid)}` +
          `&destination=${encodeURIComponent(leg.to.place.contentid)}`
      )
        .catch(() => null) // 실패한 구간은 직선으로 둔다
        .then((route) => {
          active.current--;
          pending.current.delete(key);
          routeCache.current[key] = route;
          if (alive.current) {
            setFinding((n) => n - 1);
            setRoutes({ ...routeCache.current });
          }
          pump();
        });
    }
  }

  // 지도 만들기 (한 번)
  useEffect(() => {
    let ignore = false;
    loadKakao()
      .then((k) => {
        if (ignore || !box.current) return;
        mapRef.current = new k.maps.Map(box.current, {
          center: new k.maps.LatLng(GYEONGJU.lat, GYEONGJU.lng),
          level: 8,
        });
        k.maps.event.addListener(mapRef.current, "click", () => setSelected(null));
        setKakao(k);
      })
      .catch((e) => !ignore && setError(e.message));
    return () => {
      ignore = true;
      mapRef.current = null;
    };
  }, []);

  // 보이는 일차 · 받은 경로가 바뀌면 마커 · 선 · 라벨을 다시 그린다
  useEffect(() => {
    if (!kakao || !mapRef.current) return;
    const map = mapRef.current;
    const bounds = new kakao.maps.LatLngBounds();
    let count = 0;
    for (const d of shown) {
      const color = dayColor(d.day);
      // 추천 순서를 미리 보는 중이면 원래 순서의 길을 회색 점선으로 같이 보인다
      for (const l of d.orig || []) {
        const r = routes[legKey(l)];
        const path = r
          ? r.path.map(([lat, lng]) => new kakao.maps.LatLng(lat, lng))
          : [new kakao.maps.LatLng(l.from.lat, l.from.lng), new kakao.maps.LatLng(l.to.lat, l.to.lng)];
        const gray = new kakao.maps.Polyline({
          path,
          strokeWeight: 3,
          strokeColor: "#868e96",
          strokeOpacity: 0.7,
          strokeStyle: "shortdash",
        });
        gray.setMap(map);
        drawn.current.push(gray);
        for (const p of path) bounds.extend(p);
      }
      for (const l of d.legs) {
        const route = routes[legKey(l)];
        const path = route
          ? route.path.map(([lat, lng]) => new kakao.maps.LatLng(lat, lng))
          : [
              new kakao.maps.LatLng(l.from.lat, l.from.lng),
              new kakao.maps.LatLng(l.to.lat, l.to.lng),
            ];
        const line = new kakao.maps.Polyline({
          path,
          strokeWeight: route ? 5 : 3,
          strokeColor: color,
          strokeOpacity: route ? 0.85 : 0.6,
          strokeStyle: route ? "solid" : "shortdash",
          endArrow: true,
        });
        line.setMap(map);
        drawn.current.push(line);
        for (const p of path) bounds.extend(p);
        // 구간 가운데에 라벨 (숫자 · 단위만 들어간다)
        const middle = path[Math.floor(path.length / 2)];
        const text = route
          ? `${formatDistance(route.distance)} · ${formatDuration(route.duration)}`
          : `직선 ${formatDistance(l.straight)}`;
        const label = new kakao.maps.CustomOverlay({
          position: middle,
          content:
            `<div style="background:#fff;border:1px solid ${color};color:#212529;` +
            `border-radius:10px;padding:0 6px;font-size:11px;white-space:nowrap">${text}</div>`,
          zIndex: 1,
        });
        label.setMap(map);
        drawn.current.push(label);
      }
      for (const s of d.stops) {
        const marker = new kakao.maps.Marker({
          position: new kakao.maps.LatLng(s.lat, s.lng),
          image: numberPin(kakao, color, s.no),
          title: s.place.title,
          zIndex: 2,
        });
        kakao.maps.event.addListener(marker, "click", () => setSelected({ day: d.day, ...s }));
        marker.setMap(map);
        drawn.current.push(marker);
        bounds.extend(new kakao.maps.LatLng(s.lat, s.lng));
        count++;
      }
    }
    if (count === 1) {
      const only = shown.flatMap((d) => d.stops)[0];
      map.setCenter(new kakao.maps.LatLng(only.lat, only.lng));
      map.setLevel(5);
    } else if (count > 1) {
      map.setBounds(bounds, 60, 60, 60, 60);
    }
    return () => {
      for (const o of drawn.current) o.setMap(null);
      drawn.current = [];
    };
  }, [kakao, trip, hidden, routes, preview]); // eslint-disable-line react-hooks/exhaustive-deps

  // 보이는 일차가 바뀌면 열려 있던 카드는 닫는다
  useEffect(() => setSelected(null), [hidden, trip, preview]);

  // 일차 요약: 길을 구한 구간의 거리 · 시간을 더하고, 직선인 구간 수를 센다
  const summary = (d) => sumLegs(d.legs);
  function sumLegs(legs) {
    let distance = 0;
    let duration = 0;
    let straight = 0;
    for (const l of legs) {
      const r = routes[legKey(l)];
      if (r) {
        distance += r.distance;
        duration += r.duration;
      } else {
        straight++;
      }
    }
    return { distance, duration, straight };
  }

  const totalStops = days.reduce((n, d) => n + d.stops.length, 0);
  // 총계는 체크한(지도에 보이는) 일차만 더한다
  const total = shown.reduce(
    (t, d) => {
      const sum = summary(d);
      return {
        stops: t.stops + d.stops.length,
        distance: t.distance + sum.distance,
        duration: t.duration + sum.duration,
        straight: t.straight + sum.straight,
        legs: t.legs + d.legs.length,
      };
    },
    { stops: 0, distance: 0, duration: 0, straight: 0, legs: 0 }
  );

  return (
    <div>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <span className="small text-muted">
          {finding > 0
            ? "길을 찾는 중…"
            : "자동차 길 기준입니다. 점선은 길을 찾지 못한 구간(직선거리)입니다."}
        </span>
      </div>
      {totalStops > 0 && (
        <div className="card mb-3">
          <div className="card-body py-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <strong>총계</strong>
            {shown.length === 0 ? (
              <span className="text-muted small">지도에 보이는 일차가 없습니다.</span>
            ) : (
              <span>
                {shown.length}일 · {total.stops}곳
                {total.legs > total.straight &&
                  ` · 자동차 이동 ${formatDistance(total.distance)} · ${formatDuration(total.duration)}`}
                {total.straight > 0 && total.legs > 0 && finding === 0 && (
                  <span className="small text-muted"> (직선 {total.straight}구간 제외)</span>
                )}
              </span>
            )}
          </div>
        </div>
      )}
      {suggestions.map((s) => {
        const on = preview.has(s.day);
        const names = (stops) => stops.map((x) => x.place.title).join(" → ");
        return (
          <div className="card border-primary mb-3" key={s.day}>
            <div className="card-body py-2">
              <div className="fw-bold mb-1">
                <i className="bi bi-lightbulb me-1" style={{ color: dayColor(s.day) }}></i>
                {s.day}일차에 더 짧은 순서가 있어요 ({formatDistance(s.saved)}
                {s.savedTime >= 60 && ` · ${formatDuration(s.savedTime)}`} 단축)
              </div>
              <div className="small">
                <div>
                  <span className="text-muted">지금</span> {names(s.stops)}
                  <div className="text-muted">
                    {formatDistance(s.now.distance)} · {formatDuration(s.now.duration)}
                  </div>
                </div>
                <div className="mt-1">
                  <span className="text-primary">추천</span> {names(s.alt.stops)}
                  <div className="text-muted">
                    {formatDistance(s.rec.distance)} · {formatDuration(s.rec.duration)}
                    {!s.alt.exact && " (근사 결과)"}
                  </div>
                </div>
                <div className="text-muted mt-1">첫 장소는 그대로 두고 나머지 순서만 바꿉니다. 저장되지는 않습니다.</div>
              </div>
              <div className="d-flex flex-wrap gap-2 mt-2">
                <button
                  type="button"
                  className={`btn btn-sm ${on ? "btn-outline-secondary" : "btn-primary"}`}
                  onClick={() => togglePreview(s.day)}
                >
                  {on ? "되돌리기" : "추천 순서 미리보기"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  onClick={() => soloDay(s.day)}
                >
                  {shown.length === 1 && shown[0].day === s.day ? "모든 일차 보기" : `${s.day}일차만 보기`}
                </button>
              </div>
            </div>
          </div>
        );
      })}
      <div className="position-relative">
        <div ref={box} className="rounded border" style={{ height: "60vh" }}></div>
        {selected && (
          <div
            className="card position-absolute bottom-0 start-50 translate-middle-x mb-3 shadow"
            style={{ width: "min(92%, 360px)", zIndex: 10 }}
          >
            <div className="card-body p-2">
              <span className="badge me-2" style={{ background: dayColor(selected.day) }}>
                {selected.day}일차 {selected.no}번
              </span>
              <Link to={`/places/${selected.place.contentid}`}>{selected.place.title}</Link>
              <div className="small text-muted">{selected.place.addr1}</div>
            </div>
          </div>
        )}
      </div>
      {totalStops === 0 && (
        <p className="text-muted mt-3">지도에 표시할 장소가 없습니다. 장소를 일정에 담아 보세요.</p>
      )}
      {skipped > 0 && (
        <p className="small text-muted mt-2">
          좌표가 없어 지도에 표시하지 못한 장소가 {skipped}곳 있습니다.
        </p>
      )}
      <div className="mt-3">
        {view
          .filter((d) => d.stops.length > 0)
          .map((d) => {
            const sum = summary(d);
            const found = d.legs.length - sum.straight;
            const on = !hidden.has(d.day);
            return (
              <section className="card mb-3" key={d.day} style={on ? undefined : { opacity: 0.55 }}>
                <div className="card-header d-flex justify-content-between">
                  <label className="d-flex align-items-center gap-2 mb-0">
                    <input
                      type="checkbox"
                      className="form-check-input mt-0"
                      checked={on}
                      onChange={() => toggleDay(d.day)}
                      aria-label={`${d.day}일차 지도에 보이기`}
                    />
                    <i className="bi bi-circle-fill" style={{ color: dayColor(d.day) }}></i>
                    {d.day}일차
                  </label>
                  <span className="small text-muted">
                    {d.stops.length}곳
                    {found > 0 &&
                      ` · 합계 ${formatDistance(sum.distance)} · ${formatDuration(sum.duration)}`}
                  </span>
                </div>
                <ol className="list-group list-group-flush list-group-numbered">
                  {d.stops.map((s, i) => {
                    const r = i < d.legs.length ? routes[legKey(d.legs[i])] : undefined;
                    return (
                      <li className="list-group-item" key={`${s.place.contentid}`}>
                        <Link to={`/places/${s.place.contentid}`}>{s.place.title}</Link>
                        {i < d.legs.length && (
                          <div className="small text-muted">
                            다음 장소까지{" "}
                            {r
                              ? `${formatDistance(r.distance)} · ${formatDuration(r.duration)}`
                              : `직선 ${formatDistance(d.legs[i].straight)}`}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {on && sum.straight > 0 && d.legs.length > 0 && finding === 0 && (
                  <div className="card-footer small text-muted">
                    길을 찾지 못한 {sum.straight}개 구간은 직선거리입니다.
                    {found > 0 && " 합계에는 길을 찾은 구간만 들어 있습니다."}
                  </div>
                )}
              </section>
            );
          })}
      </div>
    </div>
  );
}
