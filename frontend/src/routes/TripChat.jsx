import { useEffect, useRef, useState } from 'react'
import { api, tripChatStream } from '../api.js'

// 빈 대화일 때 눌러 볼 수 있는 말 (누르면 입력칸에 채워진다)
const EXAMPLES = [
    '지금 일정을 요약해 줘',
    '둘째 날 점심을 다른 곳으로 바꿔 줘',
    '첫째 날에 카페를 하나 추가해 줘',
]

// 일정 상세 안의 AI 채팅. 이 일정 하나만 묻고 고친다. 대화는 서버가 일정마다 기억한다
// onChanged: AI가 일정을 바꿨을 때 (화면의 일정을 다시 불러오게 한다)
export default function TripChat({ tripId, onChanged }) {
    const [messages, setMessages] = useState([])
    const [input, setInput] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [keywords, setKeywords] = useState([])  // 이번 요청에서 AI가 찾아본 말
    const [changes, setChanges] = useState([])  // 이번 요청으로 바뀐 내용
    const log = useRef(null)
    const inputRef = useRef(null)

    // 처음 열 때 서버가 기억한 대화를 불러온다 (새로고침해도 이어진다)
    useEffect(() => {
        let ignore = false
        setMessages([])
        api(`/api/trips/${tripId}/chat`)
            .then((data) => { if (!ignore) setMessages(data) })
            .catch(() => {})  // 기록을 못 불러와도 새 말은 보낼 수 있다
        return () => { ignore = true }
    }, [tripId])

    // 새 글이 생기면 대화 칸을 맨 아래로
    useEffect(() => {
        if (log.current) log.current.scrollTop = log.current.scrollHeight
    }, [messages, changes, loading])

    async function send(e) {
        e.preventDefault()
        const message = input.trim()
        if (!message || loading) return

        setLoading(true)
        setError('')
        setKeywords([])
        setChanges([])
        setMessages((prev) => [...prev, { role: 'user', content: message }])
        setInput('')

        let changed = false
        try {
            await tripChatStream(tripId, message, {
                onKeyword: (keyword) => setKeywords((prev) => [...prev, keyword]),
                onChanged: (line) => {
                    changed = true
                    setChanges((prev) => [...prev, line])
                },
                onReply: (text) => setMessages((prev) => [...prev, { role: 'assistant', content: text }]),
            })
        } catch (err) {
            setError(err.message)
        } finally {
            setLoading(false)
            if (changed) onChanged()
        }
    }

    function pickExample(text) {
        setInput(text)
        inputRef.current?.focus()
    }

    return (
        <section className="trip-chat" aria-label="AI 채팅">
            <h2 className="trip-chat-title">
                <i className="bi bi-stars"></i>AI에게 물어보거나 고치기
            </h2>

            {messages.length === 0 && !loading ? (
                <div className="examples">
                    {EXAMPLES.map((text) => (
                        <button key={text} type="button" className="chip" onClick={() => pickExample(text)}>
                            {text}
                        </button>
                    ))}
                </div>
            ) : (
                <div className="chat-log" ref={log}>
                    {messages.map((message, index) => {
                        const isUser = message.role === 'user'
                        return (
                            <div key={index} className={isUser ? 'msg msg-user' : 'msg msg-ai'}>
                                {!isUser && <span className="msg-avatar" aria-hidden="true"><i className="bi bi-stars"></i></span>}
                                <div className="msg-text">{message.content}</div>
                            </div>
                        )
                    })}
                    {loading && (
                        <div className="msg msg-ai" role="status">
                            <span className="msg-avatar" aria-hidden="true"><i className="bi bi-stars"></i></span>
                            <div className="msg-text">
                                <span className="spinner-grow spinner-grow-sm text-secondary me-2" aria-hidden="true"></span>
                                {keywords.length > 0 ? `찾는 중: ${keywords[keywords.length - 1]}` : '생각하는 중…'}
                            </div>
                        </div>
                    )}
                    {changes.length > 0 && (
                        <div className="plan-changes">
                            <strong>바뀐 내용</strong>
                            <ul className="mb-0">
                                {changes.map((line, index) => <li key={index}>{line}</li>)}
                            </ul>
                        </div>
                    )}
                </div>
            )}

            {error && <div className="alert alert-danger mt-3 mb-0">{error}</div>}

            <form className="composer mt-3" onSubmit={send}>
                <input
                    ref={inputRef}
                    type="text"
                    aria-label="AI에게 할 말"
                    placeholder="물어보거나 고칠 점을 입력하세요"
                    maxLength={1000}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                />
                <button className="composer-send" disabled={loading || !input.trim()} aria-label="보내기">
                    <i className="bi bi-arrow-up"></i>
                </button>
            </form>
        </section>
    )
}
