// 일정 날짜(YYYY-MM-DD)를 화면에 보일 글로 바꾼다. 시간대에 흔들리지 않게 UTC로 계산한다
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function toUTC(date) {
  return new Date(`${date}T00:00:00Z`);
}

// 시작일에서 n일 뒤 날짜(YYYY-MM-DD)
export function addDays(date, n) {
  const d = toUTC(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "12월 20일 (토)"
export function dayLabel(date) {
  const d = toUTC(date);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WEEKDAYS[d.getUTCDay()]})`;
}

// "2026.12.20 – 12.22" (해가 바뀌면 끝 날짜에도 해를 붙인다)
export function rangeLabel(start, end) {
  const [sy, sm, sd] = start.split("-");
  const [ey, em, ed] = end.split("-");
  const tail = sy === ey ? `${em}.${ed}` : `${ey}.${em}.${ed}`;
  return start === end ? `${sy}.${sm}.${sd}` : `${sy}.${sm}.${sd} – ${tail}`;
}

// 오늘 기준 여행 상태: { kind: "soon" | "now" | "past", label }
export function tripStatus(start, end) {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const left = Math.round((toUTC(start) - today) / 86400000);
  if (left > 0) return { kind: "soon", label: `D-${left}` };
  if (toUTC(end) >= today) return { kind: "now", label: "여행 중" };
  return { kind: "past", label: "다녀온 여행" };
}

// 시작일부터 종료일까지 날수
export function dayCount(start, end) {
  return Math.round((toUTC(end) - toUTC(start)) / 86400000) + 1;
}
