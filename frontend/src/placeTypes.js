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

// 표에 없는 코드는 코드 그대로 보인다
export function typeName(code) {
  return TYPES[code] ?? code;
}
