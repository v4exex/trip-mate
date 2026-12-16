// 일정 동선 지도(TripMap.jsx)의 계산 부분. React · 카카오 지도와 상관없는 순수 함수만 둔다
// - buildDays: 일정 → 일차별 동선 (숙소 출발 · 집에서 출발 · 숙소에서 마무리 · 집으로 돌아가기 · 직선으로 고른 후보 순서)
// - roadAlt: 자동차 길을 받은 뒤 그 거리로 고른 추천 순서
import { distanceM, validPoint } from "./geo.js";
import { bestOrder, pathLength } from "./routeOrder.js";

// 길찾기에 넘기는 값: 장소는 id, 집은 "경도,위도" (집을 옮기면 키도 바뀌어 새로 묻는다)
export const target = (s) => (s.home ? `${s.lng},${s.lat}` : s.place.contentid);
export const legKey = (leg) => `${target(leg.from)}>${target(leg.to)}`;

// 순서대로 잇는 구간들
// 집에서 나가는 점(첫날 출발)은 virtual + home이다. 끝점의 집(home만 있고 virtual이 없다)과 구별한다
export const isEndHome = (s) => s.home && !s.virtual;

export const makeLegs = (stops) =>
  stops.slice(1).map((s, i) => ({ from: stops[i], to: s, straight: distanceM(stops[i], s) }));

// 이 곳 수까지는 모든 쌍의 자동차 길로 추천 순서를 고른다 (6곳이면 30번 요청)
export const ROAD_MAX = 6;

// 모든 쌍의 길을 받은 일차의 추천 순서 (받는 중이면 null). 길을 못 구한 쌍은 직선거리로 친다
// endId가 있으면 그 숙소를 하루의 마지막으로 고정한다. 지금 순서(d.stops)도 이미 그 숙소로 끝나므로(layout에서 옮겨 둔다) 같은 조건으로 비교된다
const BIG = 1e12; // 마지막으로 고정한 숙소에서 나가는 구간에 물려, 숙소가 끝에 오게 만든다
export function roadAlt(d, routes, endId) {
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
  const stops = order.map((v, i) => ({ ...d.stops[v], no: isEndHome(d.stops[v]) ? "집" : i + off }));
  const lodging = end > 0 && !d.stops[end].home ? d.stops[end] : null; // 집은 숙소가 아니다
  return { stops, legs: makeLegs(stops), exact, lodging };
}

// 일차별 코스: items는 서버가 일차 → 담은 순서로 준다. 좌표가 없는 장소는 뺀다
// 각 일차에는 더 짧은 순서(alt)가 있으면 함께 담는다 (직선거리로 고른 후보. 실제로 짧은지는 길을 받은 뒤 본다)
// 전날 "숙소에서 마무리"를 켰다면 그 숙소가 오늘의 출발점이다 (stops의 맨 앞, virtual: 번호 0, 오늘 장소로 담기지 않은 점)
// endAt: 일차 → "숙소에서 마무리하기"로 고른 숙소 contentid / home: { address, lat, lng } | null
// goHome: 마지막 날 집으로 돌아가기 / goOut: 첫날 집에서 출발하기 (한 일정이 하루뿐이면 둘 다 될 수 있다)
// → { days, skipped(좌표가 없어 뺀 장소 수) }
export function buildDays(trip, endAt, home, goHome, goOut = false) {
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
    // 첫날은 전날 숙소가 없으므로 "집에서 출발하기"를 켰으면 집이 출발점이다 (contentid는 끝점의 집과 달리 "home-start")
    const homeStart =
      day === 1 && goOut && home && real.length > 0
        ? {
            home: true,
            virtual: true,
            no: 0,
            place: { contentid: "home-start", title: "집", addr1: home.address },
            lat: home.lat,
            lng: home.lng,
          }
        : null;
    const start =
      homeStart ??
      (prevLodging && real.length > 0 && !real.some((s) => s.place.contentid === prevLodging.place.contentid)
        ? { ...prevLodging, virtual: true, no: 0 }
        : null);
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
      // (집에서 출발해 집으로 돌아오는 하루면 집→집 구간은 만들지 않는다)
      pairs = stops
        .filter((a) => !isEndHome(a))
        .flatMap((a) =>
          stops
            .filter((b) => b !== a && !b.virtual && !(a.home && b.home))
            .map((b) => ({ from: a, to: b, straight: distanceM(a, b) }))
        );
    } else if (real.length > ROAD_MAX) {
      // 많으면 호출이 너무 늘어서 직선거리로 후보를 고른다. 집이 있으면 끝에 고정한다
      const fixEnd = homeStop ? stops.length - 1 : -1;
      const { order, exact } = bestOrder(stops, (i, j) => (i === fixEnd ? BIG : distanceM(stops[i], stops[j])));
      const same = order.every((v, i) => v === i);
      if (!same && pathLength(stops, order) < pathLength(stops, [...stops.keys()]) - 1) {
        const off = start ? 0 : 1;
        const altStops = order.map((v, i) => ({ ...stops[v], no: isEndHome(stops[v]) ? "집" : i + off }));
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
      hasStart: !!start && !homeStart, // 전날 숙소에서 출발
      hasHomeStart: !!homeStart,
      hasHome: !!homeStop,
      moved: !!chosen && real[real.length - 1] !== chosen, // 숙소를 마지막으로 옮겼는지
      endId: homeStop ? "home" : endLodging ? endLodging.place.contentid : null,
    });
  }
  return { days, skipped };
}
