const BASE_URL = "http://localhost:8000";

export async function api(path, options = {}) {
  const res = await fetch(BASE_URL + path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // 422처럼 detail이 목록으로 오면 한국어 기본 문구를 쓴다
    throw new Error(
      typeof body.detail === "string" ? body.detail : "요청에 실패했습니다."
    );
  }
  if (res.status === 204) return null; // 지우기 성공은 본문이 없다
  return res.json();
}

// JSON 본문을 보내는 요청 옵션: api(path, json("POST", { ... }))
export function json(method, data) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
}
