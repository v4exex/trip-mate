// 종류 코드(contenttypeid)의 한글 이름 (CLAUDE.md의 표)
export const TYPES = {
  12: "관광지",
  14: "문화시설",
  15: "축제",
  25: "여행코스",
  28: "레포츠",
  32: "숙박",
  38: "쇼핑",
  39: "음식점",
};

// 종류별 색 (지도 마커 · 칩 · 카드 스티커). 오방색 · 오간색에서 골랐다
export const TYPE_COLORS = {
  12: "#2a4bff", // 청
  14: "#8a4fff", // 자
  15: "#ff5c8a", // 홍
  25: "#1db47a", // 녹
  28: "#ff8a1f", // 주황
  32: "#19b5d6", // 벽
  38: "#ffc21a", // 황
  39: "#ff4d3d", // 적
};

// 표에 없는 코드는 코드 그대로 보인다
export function typeName(code) {
  return TYPES[code] ?? code;
}
