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

// 지도 마커 색 (종류별)
export const TYPE_COLORS = {
  12: "#0d6efd",
  14: "#6f42c1",
  15: "#d63384",
  25: "#198754",
  28: "#fd7e14",
  32: "#20c997",
  38: "#ffc107",
  39: "#dc3545",
};

// 표에 없는 코드는 코드 그대로 보인다
export function typeName(code) {
  return TYPES[code] ?? code;
}
