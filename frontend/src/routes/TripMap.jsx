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

// 길찾기에 넘기는 값: 장소는 id, 집은 "경도,위도" (집을 옮기면 키도 바뀌어 새로 묻는다)
const target = (s) => (s.home ? `${s.lng},${s.lat}` : s.place.contentid);
const legKey = (leg) => `${target(leg.from)}>${target(leg.to)}`;

// 마지막 날 돌아갈 집: 이 브라우저에 { address, lat, lng }로 저장해 모든 일정에서 쓴다
const HOME_KEY = "trip-mate.home";
const HOME_COLOR = "#343a40";
function loadHome() {
  try {
    const h = JSON.parse(localStorage.getItem(HOME_KEY));
    return h && validPoint(h.lat, h.lng) ? h : null;
  } catch {
    return null;
  }
}

// 순서대로 잇는 구간들
const makeLegs = (stops) =>
  stops.slice(1).map((s, i) => ({ from: stops[i], to: s, straight: distanceM(stops[i], s) }));

// 이 곳 수까지는 모든 쌍의 자동차 길로 추천 순서를 고른다 (6곳이면 30번 요청)
const ROAD_MAX = 6;
const MAX_ACTIVE = 4; // 한 번에 보내는 길찾기 요청 수

// 모든 쌍의 길을 받은 일차의 추천 순서 (받는 중이면 null). 길을 못 구한 쌍은 직선거리로 친다
// endId가 있으면 그 숙소를 하루의 마지막으로 고정한다. 지금 순서(d.stops)도 이미 그 숙소로 끝나므로(layout에서 옮겨 둔다) 같은 조건으로 비교된다
const BIG = 1e12; // 마지막으로 고정한 숙소에서 나가는 구간에 물려, 숙소가 끝에 오게 만든다
function roadAlt(d, routes, endId) {
  if (!d.pairs.every((l) => legKey(l) in routes)) return null;
  const road = (i, j) => {
    const r = routes[legKey({ from: d.stops[i], to: d.stops[j] })];
    return r ? r.distance : distanceM(d.stops[i], d.stops[j]);
  };
  const e = endId ? d.stops.findIndex((s) => s.place.contentid === endId) : -1;
  const end = e > 0 ? e : -1; // 첫 장소는 숙소로 고정하지 않는다
  const dist = end > 0 ? (i, j) => (i === end ? BIG : road(i, j)) : road;
  const cost = (order) => pathLength(d.stops, order, road);
  const { order, exact } = bestOrder(d.stops, dist);
  const identity = [...d.stops.keys()];
  if (order.every((v, i) => v === i) || cost(order) >= cost(identity) - 1) return null;
  const off = d.stops[0].virtual ? 0 : 1; // 숙소 출발점(번호 0)이 있으면 장소 번호는 1번부터
  const stops = order.map((v, i) => ({ ...d.stops[v], no: d.stops[v].home ? "집" : i + off }));
  const lodging = end > 0 && !d.stops[end].home ? d.stops[end] : null; // 집은 숙소가 아니다
  return { stops, legs: makeLegs(stops), exact, lodging };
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

// 전날 숙소에서 출발하는 점의 핀 (집 모양, 번호 없음)
function homePin(kakao, color) {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="42" viewBox="0 0 34 42">` +
    `<path d="M17 1C8.5 1 2 7.5 2 16c0 11 15 25 15 25s15-14 15-25C32 7.5 25.5 1 17 1z" ` +
    `fill="${color}" stroke="#fff" stroke-width="2"/>` +
    `<path d="M9.5 17L17 10l7.5 7h-2v6.5h-4v-4.5h-3v4.5h-4V17z" fill="#fff"/></svg>`;
  return new kakao.maps.MarkerImage(
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
    new kakao.maps.Size(34, 42),
    { offset: new kakao.maps.Point(17, 42) }
  );
}

// 일정에 담은 장소를 일차별로 1번, 2번, 3번… 번호를 달아 자동차 길로 잇고 거리 · 시간을 보인다.
// 길을 못 구한 구간(요청 중 · 실패)은 점선 직선과 직선거리로 보인다
export default function TripMap({ trip, onMove, onSaveOrder }) {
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
  const [endAt, setEndAt] = useState({}); // 일차 → 그날의 마지막으로 고정한 숙소(contentid). 없으면 고정 안 함
  const [selected, setSelected] = useState(null);
  const [routes, setRoutes] = useState({});
  const [finding, setFinding] = useState(0); // 요청 중인 구간 수
  const [drag, setDrag] = useState(null); // 끌고 있는 장소 { id: 담은 항목 번호, day }
  const [over, setOver] = useState(null); // 놓을 자리 { day, beforeId(그 항목 앞, null이면 맨 끝) }
  const [moveError, setMoveError] = useState("");
  const [moveInfo, setMoveInfo] = useState("");
  const [home, setHome] = useState(loadHome); // 집 { address, lat, lng } | null
  const [goHome, setGoHome] = useState(() => !!loadHome()); // 마지막 날 집으로 돌아가기 (저장된 집이 있으면 처음부터 켠다)
  const [homeInput, setHomeInput] = useState("");
  const [editingHome, setEditingHome] = useState(false);
  const [homeError, setHomeError] = useState("");

  // 일차별 코스: items는 서버가 일차 → 담은 순서로 준다. 좌표가 없는 장소는 뺀다
  // 각 일차에는 더 짧은 순서(alt)가 있으면 함께 담는다 (직선거리로 고른 후보. 실제로 짧은지는 길을 받은 뒤 본다)
  // 전날 "숙소에서 마무리"를 켰다면 그 숙소가 오늘의 출발점이다 (stops의 맨 앞, virtual: 번호 0, 오늘 장소로 담기지 않은 점)
  const { days: layout, skipped } = useMemo(() => {
    let skipped = 0;
    const days = [];
    let prevLodging = null; // 전날 숙소에서 마무리하기로 고른 숙소
    for (let day = 1; day <= trip.day_count; day++) {
      const real = [];
      for (const it of trip.items.filter((x) => x.day === day)) {
        const lat = parseFloat(it.place.mapy);
        const lng = parseFloat(it.place.mapx);
        if (!validPoint(lat, lng)) {
          skipped++;
          continue;
        }
        real.push({ no: real.length + 1, id: it.id, place: it.place, lat, lng });
      }
      // 오늘 같은 숙소가 이미 담겨 있으면 그 장소가 출발점 역할을 하므로 따로 만들지 않는다
      const start =
        prevLodging && real.length > 0 && !real.some((s) => s.place.contentid === prevLodging.place.contentid)
          ? { ...prevLodging, virtual: true, no: 0 }
          : null;
      // 그날의 숙소: 사용자가 담은 마지막 장소가 숙박이면 무조건 그 장소(autoLodging)다.
      // 아니면 담은 숙박 중 사용자가 "숙소에서 마무리하기"로 고른 것(chosen)이다. 다음 일차는 그 숙소에서 출발한다
      const lastReal = real[real.length - 1];
      // 마지막 날은 그날 밤이 없으므로(집으로 돌아간다) 숙소 규칙을 쓰지 않는다
      const isLastDay = day === trip.day_count;
      const autoLodging = !isLastDay && lastReal && lastReal.place.contenttypeid === "32" ? lastReal : null;
      // 고를 수 있는 숙박 (담은 순서 기준, 첫 장소 · 출발점 제외). 마지막이 숙박이면 고를 필요가 없다. 장소가 많은 일차(직선 방식)는 쓰지 않는다
      const given = start ? [start, ...real] : real;
      const lodgings =
        !isLastDay && !autoLodging && given.length >= 2 && real.length <= ROAD_MAX
          ? given.filter((s, i) => i > 0 && s.place.contenttypeid === "32")
          : [];
      const chosen = lodgings.find((l) => l.place.contentid === endAt[day]);
      const endLodging = autoLodging ?? chosen ?? null;
      prevLodging = endLodging;
      // 고른 숙소는 사용자의 지금 순서에서도 마지막으로 옮긴다 (숙소에서 하루를 마친다는 뜻이므로). 나머지 순서는 그대로
      const ordered = chosen
        ? [...real.filter((s) => s !== chosen), chosen].map((s, i) => ({ ...s, no: i + 1 }))
        : real;
      // 마지막 날: "집으로 돌아가기"를 켰으면 집을 맨 끝에 붙여 끝점으로 고정한다 (숙소에서 마무리하기와 같은 방식)
      const homeStop =
        isLastDay && goHome && home && real.length > 0
          ? { home: true, no: "집", place: { contentid: "home", title: "집", addr1: home.address }, lat: home.lat, lng: home.lng }
          : null;
      const stops = [...(start ? [start] : []), ...ordered, ...(homeStop ? [homeStop] : [])];
      let alt = null;
      let pairs = [];
      if (stops.length >= 3 && real.length <= ROAD_MAX) {
        // 장소가 적으면 모든 쌍(방향까지)의 자동차 길을 받아 그 거리로 순서를 고른다 (roadAlt).
        // 출발점으로 들어가는 구간과 집에서 나오는 구간은 쓰지 않는다 (둘 다 고정)
        pairs = stops
          .filter((a) => !a.home)
          .flatMap((a) =>
            stops.filter((b) => b !== a && !b.virtual).map((b) => ({ from: a, to: b, straight: distanceM(a, b) }))
          );
      } else if (real.length > ROAD_MAX) {
        // 많으면 호출이 너무 늘어서 직선거리로 후보를 고른다. 집이 있으면 끝에 고정한다
        const fixEnd = homeStop ? stops.length - 1 : -1;
        const { order, exact } = bestOrder(stops, (i, j) => (i === fixEnd ? BIG : distanceM(stops[i], stops[j])));
        const same = order.every((v, i) => v === i);
        if (!same && pathLength(stops, order) < pathLength(stops, [...stops.keys()]) - 1) {
          const off = start ? 0 : 1;
          const altStops = order.map((v, i) => ({ ...stops[v], no: stops[v].home ? "집" : i + off }));
          alt = { stops: altStops, legs: makeLegs(altStops), exact };
        }
      }
      days.push({
        day,
        stops,
        legs: makeLegs(stops),
        pairs,
        alt,
        lodgings,
        hasStart: !!start,
        hasHome: !!homeStop,
        moved: !!chosen && real[real.length - 1] !== chosen, // 숙소를 마지막으로 옮겼는지
        endId: homeStop ? "home" : endLodging ? endLodging.place.contentid : null,
      });
    }
    return { days, skipped };
  }, [trip, endAt, home, goHome]);

  // 모든 쌍의 길을 받으면 그 거리로 추천 순서를 정한다
  const days = useMemo(
    () => layout.map((d) => (d.pairs.length ? { ...d, alt: roadAlt(d, routes, d.endId) } : d)),
    [layout, routes]
  );

  // 추천 순서를 미리 보는 일차는 그 순서로 바꿔 그린다 (원래 순서는 orig에 둔다)
  const view = days.map((d) =>
    preview.has(d.day) && d.alt
      ? {
          ...d,
          stops: d.alt.stops,
          legs: d.alt.legs,
          orig: d.legs, // 숙소로 돌아가는 구간도 들어 있다
        }
      : d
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

  // 그 일차만 지도에 보이고(나머지는 체크 끔) 총계도 그 일차만 된다. 위쪽에는 그 일차의 상세 상자가 펼쳐진다
  function soloDay(day) {
    setHidden(new Set(days.map((d) => d.day).filter((x) => x !== day)));
  }

  // 모든 일차를 다시 켠다 (위쪽은 일차별 한 줄 요약 목록으로 돌아간다)
  function showAll() {
    setHidden(new Set());
  }

  // 숙소에서 마무리하기: 켜면 그 숙소(기본은 마지막에 담은 숙박)를 끝으로 고정한다. 바꾸면 미리보기는 닫는다
  function setEnd(day, id) {
    setEndAt((prev) => {
      const next = { ...prev };
      if (id) next[day] = id;
      else delete next[day];
      return next;
    });
    setPreview((prev) => {
      const next = new Set(prev);
      next.delete(day);
      return next;
    });
  }

  // 집이 바뀌면 마지막 일차의 끝점이 바뀌므로 그 일차의 미리보기는 닫는다
  function closeLastPreview() {
    setPreview((prev) => {
      const next = new Set(prev);
      next.delete(trip.day_count);
      return next;
    });
  }

  function toggleHome() {
    setGoHome((v) => !v);
    setHomeError("");
    closeLastPreview();
  }

  // 집 주소를 카카오 지도 SDK(services)로 좌표로 바꿔 이 브라우저에 저장한다
  function findHome(e) {
    e.preventDefault();
    const address = homeInput.trim();
    if (!address) return;
    setHomeError("");
    if (!kakao?.maps.services) {
      setHomeError("주소 검색을 불러오지 못했습니다. 페이지를 새로고침해 주세요.");
      return;
    }
    new kakao.maps.services.Geocoder().addressSearch(address, (result, status) => {
      const r = status === kakao.maps.services.Status.OK ? result[0] : null;
      const lat = r ? parseFloat(r.y) : NaN;
      const lng = r ? parseFloat(r.x) : NaN;
      if (!r || !validPoint(lat, lng)) {
        setHomeError("주소를 찾을 수 없습니다. 도로명이나 지번 주소로 입력해 주세요.");
        return;
      }
      const next = { address: r.address_name, lat, lng };
      localStorage.setItem(HOME_KEY, JSON.stringify(next));
      setHome(next);
      setEditingHome(false);
      setHomeInput("");
      closeLastPreview();
    });
  }

  // 장소를 day일차의 beforeId 항목 앞(null이면 맨 끝)으로 옮기고 서버에 바로 저장한다
  async function doMove(itemId, day, beforeId) {
    setDrag(null);
    setOver(null);
    setMoveError("");
    setMoveInfo("");
    if (!onMove || beforeId === itemId) return;
    const message = await onMove(itemId, day, beforeId);
    if (message) setMoveError(message);
  }

  // 추천 순서(그 일차의 alt)를 서버에 저장한다. 담은 순서가 바뀌므로 먼저 물어본다
  async function saveRecommended(day, altStops) {
    if (!onSaveOrder) return;
    if (!window.confirm(`${day}일차의 담은 순서를 추천 순서로 바꿔 저장할까요? 지금 순서는 사라집니다.`)) return;
    setMoveError("");
    setMoveInfo("");
    const message = await onSaveOrder(
      day,
      altStops.filter((x) => !x.virtual && !x.home).map((x) => x.id) // 숙소 출발점과 집은 담은 장소가 아니다
    );
    if (message) {
      setMoveError(message);
      return;
    }
    setPreview((prev) => {
      const next = new Set(prev);
      next.delete(day);
      return next;
    });
    setMoveInfo(`${day}일차를 추천 순서로 저장했습니다.`);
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
      ...layout.flatMap((d) => d.legs),
      ...layout.flatMap((d) => [...d.pairs, ...(d.alt ? d.alt.legs : [])]),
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
  }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps

  // 줄에 선 구간을 MAX_ACTIVE개씩 요청한다 (한꺼번에 보내면 호출 제한에 걸릴 수 있다)
  function pump() {
    while (active.current < MAX_ACTIVE && queue.current.length) {
      const leg = queue.current.shift();
      const key = legKey(leg);
      active.current++;
      api(
        `/api/directions?origin=${encodeURIComponent(target(leg.from))}` +
          `&destination=${encodeURIComponent(target(leg.to))}`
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
    const labels = []; // { path, el }: 선을 다 그린 뒤 자리를 정해 올린다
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
      const lines = []; // 이 일차의 { line, route }: 라벨에 마우스를 올리면 그 선만 강조한다
      const highlight = (on, mine) => {
        for (const o of lines) {
          const me = o.line === mine;
          o.line.setOptions({
            strokeWeight: on && me ? 9 : o.route ? 5 : 3,
            strokeOpacity: on ? (me ? 1 : 0.15) : o.route ? 0.85 : 0.6,
          });
        }
      };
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
        lines.push({ line, route });
        for (const p of path) bounds.extend(p);
        // 구간 라벨: "1→2 · 5.1km · 10분". 어느 구간인지 번호(전날 숙소에서 출발하면 "숙소")를 함께 적는다
        // 구간마다 선 위의 다른 자리에 두어 겹친 선의 라벨끼리 포개지지 않게 한다
        // (자리는 아래에서 다 모은 뒤, 이미 놓인 라벨과 멀리 떨어진 곳으로 정한다)
        const from = l.from.virtual ? "숙소" : l.from.no;
        const text = route
          ? `${formatDistance(route.distance)} · ${formatDuration(route.duration)}`
          : `직선 ${formatDistance(l.straight)}`;
        const el = document.createElement("div");
        el.style.cssText =
          `background:#fff;border:2px solid ${color};color:#212529;border-radius:12px;` +
          `padding:1px 7px;font-size:11px;white-space:nowrap;cursor:default;box-shadow:0 1px 3px rgba(0,0,0,.25)`;
        const tag = document.createElement("b");
        tag.style.color = color;
        tag.textContent = `${from}→${l.to.no}`;
        el.append(tag, ` ${text}`);
        el.addEventListener("mouseenter", () => highlight(true, line));
        el.addEventListener("mouseleave", () => highlight(false, line));
        labels.push({ path, el });
      }
      for (const s of d.stops) {
        const marker = new kakao.maps.Marker({
          position: new kakao.maps.LatLng(s.lat, s.lng),
          image: s.home
            ? homePin(kakao, HOME_COLOR)
            : s.virtual
              ? homePin(kakao, color)
              : numberPin(kakao, color, s.no),
          title: s.home ? `집 (${s.place.addr1})` : s.virtual ? `${s.place.title} (전날 숙소에서 출발)` : s.place.title,
          zIndex: s.virtual ? 1 : 2, // 전날 도착 마커와 겹치면 번호 마커가 위에 보인다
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
    // 라벨 자리: 선 위의 여러 후보 중, 이미 놓은 라벨과 가장 멀리 떨어진 곳(충분히 멀면 가운데에 가까운 곳)을 고른다.
    // 거리는 도(度) 단위로 잰다(경도는 위도 36° 기준으로 줄임). 보이는 영역 대각선의 14% 이상이면 겹치지 않는다고 본다
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    const gap = 0.14 * Math.hypot((ne.getLat() - sw.getLat()), (ne.getLng() - sw.getLng()) * 0.81);
    const FRACTIONS = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9];
    const placed = [];
    for (const { path, el } of labels) {
      let best = null;
      let bestSep = -1;
      for (const f of FRACTIONS) {
        const p = path[Math.floor((path.length - 1) * f)];
        const sep = placed.reduce(
          (m, q) => Math.min(m, Math.hypot(p.getLat() - q.getLat(), (p.getLng() - q.getLng()) * 0.81)),
          Infinity
        );
        if (sep >= gap) {
          best = p;
          break;
        }
        if (sep > bestSep) {
          best = p;
          bestSep = sep;
        }
      }
      placed.push(best);
      const label = new kakao.maps.CustomOverlay({ position: best, content: el, zIndex: 3 });
      label.setMap(map);
      drawn.current.push(label);
    }
    return () => {
      for (const o of drawn.current) o.setMap(null);
      drawn.current = [];
    };
  }, [kakao, trip, hidden, routes, preview, endAt, home, goHome]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // 장소 수에는 전날 숙소 출발점(virtual)과 집을 넣지 않는다
  const placeCount = (d) => d.stops.filter((s) => !s.virtual && !s.home).length;
  const totalStops = days.reduce((n, d) => n + placeCount(d), 0);
  // 장소가 있는 일차. 그중 지도에 보이는 일차가 하나뿐이면 그 일차에 맞춰 위쪽 상자를 펼친다
  const withStops = days.filter((d) => placeCount(d) > 0);
  const visibleWithStops = shown.filter((d) => placeCount(d) > 0);
  const focusDay =
    withStops.length === 1 ? withStops[0].day : visibleWithStops.length === 1 ? visibleWithStops[0].day : null;
  // 총계는 체크한(지도에 보이는) 일차만 더한다
  const total = shown.reduce(
    (t, d) => {
      const sum = summary(d);
      return {
        stops: t.stops + placeCount(d),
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
      {focusDay === null && withStops.length > 1 && (
        <div className="list-group mb-3">
          {withStops.map((d) => {
            const s = suggestions.find((x) => x.day === d.day);
            const chosen = d.lodgings.find((l) => l.place.contentid === endAt[d.day]);
            const night = d.endId ? d.stops.find((x) => x.place.contentid === d.endId) : null;
            const ready = d.pairs.length > 0 && d.pairs.every((l) => legKey(l) in routes);
            return (
              <button
                type="button"
                key={d.day}
                className="list-group-item list-group-item-action d-flex flex-wrap align-items-center gap-2 py-2"
                onClick={() => soloDay(d.day)}
                aria-label={`${d.day}일차만 보기`}
              >
                <span className="fw-bold">
                  <i className="bi bi-circle-fill me-1" style={{ color: dayColor(d.day) }}></i>
                  {d.day}일차 <span className="fw-normal text-muted">· {placeCount(d)}곳</span>
                </span>
                {s && (
                  <span className="text-primary small">
                    <i className="bi bi-lightbulb me-1"></i>
                    {formatDistance(s.saved)}
                    {s.savedTime >= 60 && ` · ${formatDuration(s.savedTime)}`} 단축 가능
                  </span>
                )}
                {!s && ready && !d.alt && (
                  <span className="text-muted small">
                    <i className="bi bi-check2 me-1"></i>지금 순서가 가장 짧아요
                  </span>
                )}
                {!s && d.pairs.length > 0 && !ready && <span className="text-muted small">길을 찾는 중…</span>}
                {d.hasStart && (
                  <span className="text-muted small">
                    <i className="bi bi-house-door me-1"></i>전날 숙소에서 출발
                  </span>
                )}
                {night && (
                  <span className="text-muted small">
                    <i className={`bi ${night.home ? "bi-house-heart" : "bi-moon-stars"} me-1`}></i>
                    {night.place.title}에서 마무리
                  </span>
                )}
                {d.day === trip.day_count && !d.hasHome && (
                  <span className="text-muted small">
                    <i className="bi bi-house-heart me-1"></i>집으로 돌아가기 선택 가능
                  </span>
                )}
                {!night && d.lodgings.length > 0 && !chosen && (
                  <span className="text-muted small">
                    <i className="bi bi-moon-stars me-1"></i>숙소에서 마무리하기 선택 가능
                  </span>
                )}
                <i className="bi bi-chevron-right ms-auto text-muted"></i>
              </button>
            );
          })}
        </div>
      )}
      {focusDay !== null &&
        days
          .filter((d) => d.day === focusDay)
          .map((d) => {
            const s = suggestions.find((x) => x.day === d.day);
            const on = preview.has(d.day);
            const chosen = d.lodgings.find((l) => l.place.contentid === endAt[d.day]);
            // 제안이 없을 때 왜 없는지 알려 준다 (비교는 계속 하고 있다)
            let why = "";
            if (!s && d.pairs.length > 0) {
              if (!d.pairs.every((l) => legKey(l) in routes)) why = "길을 찾는 중…";
              else if (!d.alt) why = "지금 순서가 가장 짧습니다. 더 짧은 순서가 없어요.";
              else if (sumLegs(d.legs).straight > 0 || sumLegs(d.alt.legs).straight > 0)
                why = "길을 찾지 못한 구간이 있어 비교하지 못했습니다.";
              else why = "더 짧은 순서가 있지만 차이가 1km 미만이라 제안하지 않습니다.";
            }
            const names = (stops) =>
              stops.map((x) => (x.virtual ? `[출발] ${x.place.title}` : x.place.title)).join(" → ");
            return (
              <div className={`card mb-3 ${s ? "border-primary" : ""}`} key={d.day}>
                <div className="card-body py-2">
                  <div className="fw-bold mb-1">
                    {s ? (
                      <>
                        <i className="bi bi-lightbulb me-1" style={{ color: dayColor(d.day) }}></i>
                        {d.day}일차에 더 짧은 순서가 있어요 ({formatDistance(s.saved)}
                        {s.savedTime >= 60 && ` · ${formatDuration(s.savedTime)}`} 단축)
                      </>
                    ) : (
                      <>
                        <i className="bi bi-circle-fill me-1" style={{ color: dayColor(d.day) }}></i>
                        {d.day}일차
                      </>
                    )}
                  </div>
                  {why && <div className="small text-muted">{why}</div>}
                  {s && (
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
                      <div className="text-muted mt-1">
                        {d.hasStart
                          ? `전날 숙소(${d.stops[0].place.title})에서 출발하는 것을 기준으로 합니다.`
                          : "첫 장소는 그대로 두고 나머지 순서만 바꿉니다."}
                        {s.alt.lodging && ` 숙소(${s.alt.lodging.place.title})에서 마무리하는 것을 기준으로 합니다.`}
                        {d.hasHome && " 집으로 돌아가는 것을 기준으로 합니다."}{" "}
                        미리보기만으로는 저장되지 않습니다. 저장하려면 아래 "추천 순서를 이 일정에 저장"을 누르세요.
                      </div>
                    </div>
                  )}
                  {d.lodgings.length > 0 && (
                    <div
                      className={`d-flex flex-wrap align-items-center gap-2 small ${s || why ? "mt-2 pt-2 border-top" : ""}`}
                    >
                      <label className="d-flex align-items-center gap-2 mb-0">
                        <input
                          type="checkbox"
                          className="form-check-input mt-0"
                          checked={!!chosen}
                          onChange={() =>
                            setEnd(d.day, chosen ? null : d.lodgings[d.lodgings.length - 1].place.contentid)
                          }
                          aria-label={`${d.day}일차 숙소에서 마무리하기`}
                        />
                        <i className="bi bi-moon-stars"></i>
                        숙소에서 마무리하기
                      </label>
                      {d.lodgings.length > 1 ? (
                        <select
                          className="form-select form-select-sm w-auto"
                          disabled={!chosen}
                          value={(chosen || d.lodgings[d.lodgings.length - 1]).place.contentid}
                          onChange={(e) => setEnd(d.day, e.target.value)}
                          aria-label={`${d.day}일차 숙소`}
                        >
                          {d.lodgings.map((l) => (
                            <option key={l.place.contentid} value={l.place.contentid}>
                              {l.place.title}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-muted">{d.lodgings[0].place.title}</span>
                      )}
                      <span className="text-muted">
                        그 숙소를 이 일차의 마지막으로 옮기고(지금 순서도 추천도), 다음 일차는 여기서 출발합니다.
                      </span>
                      {d.moved && (
                        <span className="text-muted">
                          · 담은 순서에서 숙소만 마지막으로 옮겨 보여 줍니다 (저장된 순서는 그대로).
                        </span>
                      )}
                    </div>
                  )}
                  {d.day === trip.day_count && placeCount(d) > 0 && (
                    <div className={`small ${s || why ? "mt-2 pt-2 border-top" : ""}`}>
                      <div className="d-flex flex-wrap align-items-center gap-2">
                        <label className="d-flex align-items-center gap-2 mb-0">
                          <input
                            type="checkbox"
                            className="form-check-input mt-0"
                            checked={goHome}
                            onChange={toggleHome}
                            aria-label="마지막 날 집으로 돌아가기"
                          />
                          <i className="bi bi-house-heart"></i>
                          집으로 돌아가기
                        </label>
                        {goHome && home && !editingHome && (
                          <>
                            <span className="text-muted">{home.address}</span>
                            <button
                              type="button"
                              className="btn btn-link btn-sm p-0"
                              onClick={() => {
                                setEditingHome(true);
                                setHomeInput(home.address);
                              }}
                            >
                              바꾸기
                            </button>
                          </>
                        )}
                        {goHome && home && (
                          <span className="text-muted">
                            마지막 장소에서 집까지 가는 것을 기준으로 지금 순서와 추천을 계산합니다.
                          </span>
                        )}
                      </div>
                      {goHome && (!home || editingHome) && (
                        <form className="d-flex gap-2 mt-2" onSubmit={findHome}>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="집 주소 (예: 경북 경주시 태종로 100)"
                            aria-label="집 주소"
                            value={homeInput}
                            onChange={(e) => setHomeInput(e.target.value)}
                          />
                          <button className="btn btn-sm btn-outline-primary text-nowrap">찾기</button>
                          {editingHome && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary text-nowrap"
                              onClick={() => {
                                setEditingHome(false);
                                setHomeError("");
                              }}
                            >
                              취소
                            </button>
                          )}
                        </form>
                      )}
                      {homeError && <div className="text-danger mt-1">{homeError}</div>}
                    </div>
                  )}
                  {(s || withStops.length > 1) && (
                    <div className="d-flex flex-wrap gap-2 mt-2">
                      {s && (
                        <button
                          type="button"
                          className={`btn btn-sm ${on ? "btn-outline-secondary" : "btn-primary"}`}
                          onClick={() => togglePreview(d.day)}
                        >
                          {on ? "되돌리기" : "추천 순서 미리보기"}
                        </button>
                      )}
                      {s && onSaveOrder && (
                        <button
                          type="button"
                          className="btn btn-sm btn-success"
                          onClick={() => saveRecommended(d.day, s.alt.stops)}
                        >
                          <i className="bi bi-check2-circle me-1"></i>추천 순서를 이 일정에 저장
                        </button>
                      )}
                      {withStops.length > 1 && (
                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={showAll}>
                          모든 일차 보기
                        </button>
                      )}
                    </div>
                  )}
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
              <span className="badge me-2" style={{ background: selected.home ? HOME_COLOR : dayColor(selected.day) }}>
                {selected.home
                  ? `${selected.day}일차 도착`
                  : selected.virtual
                    ? `${selected.day}일차 출발 (전날 숙소)`
                    : `${selected.day}일차 ${selected.no}번`}
              </span>
              {selected.home ? (
                <strong>집</strong>
              ) : (
                <Link to={`/places/${selected.place.contentid}`}>{selected.place.title}</Link>
              )}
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
      {moveError && <div className="alert alert-danger mt-3 mb-0">{moveError}</div>}
      {moveInfo && <div className="alert alert-success mt-3 mb-0">{moveInfo}</div>}
      <div className="mt-3">
        {view
          .filter((d) => placeCount(d) > 0 || drag) // 끌고 있는 동안에는 장소가 없는 일차도 놓을 자리로 보인다
          .map((d) => {
            const sum = summary(d);
            const found = d.legs.length - sum.straight;
            const on = !hidden.has(d.day);
            const startOff = d.stops[0]?.virtual ? 1 : 0; // 숙소 출발점이 있으면 장소 칸은 한 칸 밀린다
            const real = d.stops.slice(startOff).filter((s) => !s.home); // 끌 수 있는 장소들 (보이는 순서). 집은 뺀다
            const homeEnd = d.stops.find((s) => s.home);
            const canDrag = !!onMove && !preview.has(d.day); // 추천 순서를 미리 보는 중에는 옮기지 않는다
            const legText = (i) => {
              const r = routes[legKey(d.legs[i])];
              return r
                ? `${formatDistance(r.distance)} · ${formatDuration(r.duration)}`
                : `직선 ${formatDistance(d.legs[i].straight)}`;
            };
            const overEnd = over && over.day === d.day && over.beforeId === null;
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
                    {placeCount(d)}곳
                    {found > 0 &&
                      ` · 합계 ${formatDistance(sum.distance)} · ${formatDuration(sum.duration)}`}
                  </span>
                </div>
                {startOff === 1 && (
                  <div className="px-3 py-2 border-bottom small">
                    <i className="bi bi-house-door me-1" style={{ color: dayColor(d.day) }}></i>
                    전날 숙소에서 출발: <Link to={`/places/${d.stops[0].place.contentid}`}>{d.stops[0].place.title}</Link>
                    {d.legs.length > 0 && <div className="text-muted">첫 장소까지 {legText(0)}</div>}
                  </div>
                )}
                <ol className="list-group list-group-flush list-group-numbered">
                  {real.map((s, i) => {
                    const k = i + startOff; // 이 장소에서 다음 장소로 가는 구간 번호
                    const overHere = over && over.day === d.day && over.beforeId === s.id;
                    return (
                      <li
                        className="list-group-item d-flex align-items-start gap-2"
                        key={`${s.place.contentid}`}
                        draggable={canDrag}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", String(s.id));
                          setDrag({ id: s.id, day: d.day });
                          setMoveError("");
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setOver(null);
                        }}
                        onDragOver={(e) => {
                          if (!drag || drag.id === s.id) return;
                          e.preventDefault();
                          if (!over || over.day !== d.day || over.beforeId !== s.id) {
                            setOver({ day: d.day, beforeId: s.id });
                          }
                        }}
                        onDrop={(e) => {
                          if (!drag) return;
                          e.preventDefault();
                          doMove(drag.id, d.day, s.id);
                        }}
                        style={{
                          borderTop: overHere ? "3px solid #0d6efd" : undefined,
                          opacity: drag && drag.id === s.id ? 0.4 : undefined,
                          cursor: canDrag ? "grab" : undefined,
                        }}
                      >
                        <div className="ms-1 me-auto">
                          <Link to={`/places/${s.place.contentid}`}>{s.place.title}</Link>
                          {k < d.legs.length && (
                            <div className="small text-muted">
                              {d.legs[k].to.home ? "집까지" : "다음 장소까지"} {legText(k)}
                            </div>
                          )}
                        </div>
                        {canDrag && (
                          <div className="d-flex align-items-center gap-2 flex-shrink-0">
                            <div
                              className="d-flex flex-column rounded-pill border bg-light overflow-hidden"
                              style={{ width: 28 }}
                            >
                              <button
                                type="button"
                                className="btn btn-link btn-sm p-0 d-flex align-items-center justify-content-center text-secondary"
                                style={{ height: 24, border: 0, borderRadius: 0 }}
                                title="위로"
                                aria-label={`${s.place.title} 위로`}
                                disabled={i === 0}
                                onClick={() => doMove(s.id, d.day, real[i - 1].id)}
                              >
                                <i className="bi bi-caret-up-fill" style={{ fontSize: 12 }}></i>
                              </button>
                              <div className="border-top"></div>
                              <button
                                type="button"
                                className="btn btn-link btn-sm p-0 d-flex align-items-center justify-content-center text-secondary"
                                style={{ height: 24, border: 0, borderRadius: 0 }}
                                title="아래로"
                                aria-label={`${s.place.title} 아래로`}
                                disabled={i === real.length - 1}
                                onClick={() => doMove(s.id, d.day, i + 2 < real.length ? real[i + 2].id : null)}
                              >
                                <i className="bi bi-caret-down-fill" style={{ fontSize: 12 }}></i>
                              </button>
                            </div>
                            <i className="bi bi-grip-vertical text-muted fs-5" aria-hidden="true"></i>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {homeEnd && (
                  <div className="px-3 py-2 border-top small">
                    <i className="bi bi-house-heart me-1" style={{ color: HOME_COLOR }}></i>
                    집으로 돌아가기: {homeEnd.place.addr1}
                  </div>
                )}
                {drag && (
                  <div
                    className="px-3 py-2 small text-center"
                    style={{
                      borderTop: overEnd ? "3px solid #0d6efd" : "1px dashed #adb5bd",
                      color: overEnd ? "#0d6efd" : "#868e96",
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!overEnd) setOver({ day: d.day, beforeId: null });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      doMove(drag.id, d.day, null);
                    }}
                  >
                    여기에 놓으면 {d.day}일차 맨 끝에 담깁니다
                  </div>
                )}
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
