import { createContext, useContext, useState } from "react";

// AI채팅(새 일정 · 질문) 화면의 상태. Layout 안에 두어 다른 탭에 갔다 와도 대화 · 일정 카드 · 입력 중인 글이 남는다
// (화면 컴포넌트에 두면 탭을 옮길 때 같이 사라진다). 새로고침하면 사라진다 — 서버도 브라우저 저장소도 쓰지 않는다.
// 요청 중에 탭을 옮겨도 setter는 이 Provider 것이라 응답을 끝까지 받아 상태에 반영한다
export function useChatState() {
  const [request, setRequest] = useState(""); // 입력 중인 글
  const [messages, setMessages] = useState([]); // 서버에 보내는 대화 기억
  const [plan, setPlan] = useState(null); // 만든 일정 카드
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keywords, setKeywords] = useState([]); // AI가 찾는 중인 말
  const [changes, setChanges] = useState([]); // (고치기 모드) 이번 요청으로 바뀐 내용
  const [reply, setReply] = useState(""); // AI의 글 답
  const [replyPlaces, setReplyPlaces] = useState([]); // 답에 나온 우리 데이터 장소
  return {
    request, setRequest, messages, setMessages, plan, setPlan, loading, setLoading, error, setError,
    keywords, setKeywords, changes, setChanges, reply, setReply, replyPlaces, setReplyPlaces,
  };
}

const ChatContext = createContext(null);

export function ChatProvider({ children }) {
  return <ChatContext.Provider value={useChatState()}>{children}</ChatContext.Provider>;
}

export function useChat() {
  return useContext(ChatContext);
}
