// 한국 안의 좌표인지 (좌표가 없거나 0, 0이면 지도에 올리지 않는다)
export function validPoint(lat, lng) {
  return lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132;
}

// 두 지점 사이의 직선거리(미터) — 하버사인 공식. 도로를 따라가는 거리보다 짧다
export function distanceM(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// 소요시간(초) → 1분 미만은 "1분 미만", 그 외 "18분" · "1시간 5분" · "2시간"
export function formatDuration(sec) {
  const min = Math.round(sec / 60);
  if (min < 1) return "1분 미만";
  if (min < 60) return `${min}분`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

// 850m · 2.3km · 12km
export function formatDistance(m) {
  if (m < 1000) return `${Math.round(m)}m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)}km`;
}
