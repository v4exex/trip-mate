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


export async function chatStream(messages, onText) {
  const res = await fetch(BASE_URL + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: messages })
  })

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    
    
    if (done) {
      break;
    }
    
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop()

    for (const part of parts) {
      if (part.startsWith('data: ')) {
        const data = JSON.parse(part.slice(6))
        if (data.text) {
          onText(data.text)  
        }
      }
    }
  }
}

// tripId가 있으면 그 일정을 도구로 고친다 (onChanged: 바뀐 내용 한 줄마다 부른다)
// → { plan, reply, places } 새 플랜이면 plan, 고치기면 reply, 질문 답이면 reply + 답에 나온 우리 데이터 장소 places
// onText(글 조각) · onReset(): 질문 답이 글자 단위로 오고, 도구를 부르기 전 군말은 지우라고 reset이 온다
export async function planStream(messages, onKeyword, tripId = null, onChanged = () => {}, onText = () => {}, onReset = () => {}) {
  const body = { messages: messages }
  if (tripId !== null) {
    body.trip_id = tripId
  }

  const res = await fetch(BASE_URL + '/api/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })

  // 404 · 422(대화가 너무 길다 등)는 스트림이 아니라 JSON 오류로 온다
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    if (res.status === 404 && typeof error.detail === 'string') {
      throw new Error(error.detail)
    }
    throw new Error(res.status === 422
      ? '요청이 올바르지 않거나 대화가 너무 깁니다. "새로 시작"을 눌러 주세요.'
      : '요청에 실패했습니다.')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let plan = null
  let reply = null
  let places = []  // 답에 나온 우리 데이터 장소 [{contentid, title, match}]

  while (true) {
    const { done, value } = await reader.read()
    
    if (done) {
      break;
    }
    
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop()

    
    for (const part of parts) {
      if (part.startsWith('data: ')) {
        const data = JSON.parse(part.slice(6))
        
        if (data.keyword) {
          onKeyword(data.keyword)
        }

        if (data.plan) {
          plan = data.plan
        }

        if (data.changed) {
          onChanged(data.changed)
        }

        if (data.text) {
          onText(data.text)
        }

        if (data.reset) {
          onReset()
        }

        if (data.reply) {
          reply = data.reply
        }

        if (data.places) {
          places = data.places
        }

        if (data.error) {
          throw new Error(data.error)  // Plan.jsx가 빨간 알림으로 보인다
        }
      }
    }
  }

  return { plan, reply, places }
}

// 서버가 보내는 SSE(data: {...}\n\n)를 읽어, 한 덩어리마다 onData(객체)를 부른다
async function readEvents(res, onData) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop()

    for (const part of parts) {
      if (part.startsWith('data: ')) {
        onData(JSON.parse(part.slice(6)))
      }
    }
  }
}

// 일정 안 채팅: 새 말 하나만 보낸다 (이전 대화는 서버가 기억한다)
// handlers: onKeyword(검색한 말) · onChanged(바뀐 내용 한 줄) · onReply(AI의 글 답)
export async function tripChatStream(tripId, message, { onKeyword, onChanged, onReply }) {
  const res = await fetch(BASE_URL + `/api/trips/${tripId}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: message })
  })

  // 404 · 422는 스트림이 아니라 JSON 오류로 온다
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    if (res.status === 404 && typeof error.detail === 'string') {
      throw new Error(error.detail)
    }
    throw new Error(res.status === 422 ? '말은 1자 이상 1000자 이하로 써 주세요.' : '요청에 실패했습니다.')
  }

  await readEvents(res, (data) => {
    if (data.keyword) onKeyword(data.keyword)
    if (data.changed) onChanged(data.changed)
    if (data.reply) onReply(data.reply)
    if (data.error) throw new Error(data.error)
  })
}
