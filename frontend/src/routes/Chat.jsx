import { useEffect, useRef, useState } from 'react'
import { chatStream } from '../api'

// 빈 화면에서 눌러 볼 수 있는 질문 예시 (누르면 입력칸에 채워진다)
const EXAMPLES = [
    '비 오는 날 가기 좋은 실내 명소 알려 줘',
    '아이와 함께 가기 좋은 곳은?',
    '현지인이 많이 가는 맛집 추천해 줘',
]

function Chat() {
    const [messages, setMessages] = useState([])
    const [input, setInput] = useState('')
    const bottom = useRef(null)
    const inputRef = useRef(null)

    // 새 말이 붙으면 맨 아래가 보이게 한다
    useEffect(() => {
        bottom.current?.scrollIntoView({ block: 'end' })
    }, [messages])

    async function send(e) {
        e.preventDefault()

        const question = { role: 'user', content: input }
        const answer = { role: 'assistant', content: '' }
        const history = [...messages, question]
        setMessages([...history, answer])
        setInput('')

        await chatStream(history, (text) => {
            setMessages(prev => {
                const last = prev[prev.length - 1]
                const updated = {...last, content: last.content + text}
                return [...prev.slice(0, -1), updated]
            })
        })
    }

    function pickExample(text) {
        setInput(text)
        inputRef.current?.focus()
    }

    return (
        <div className="container chat">
            {messages.length === 0 ? (
                <div className="chat-empty">
                    <span className="chat-mark"><i className="bi bi-chat-dots-fill"></i></span>
                    <h1>무엇이든 물어보세요</h1>
                    <p>가 볼 곳, 맛집, 동선처럼 여행하며 궁금한 점을 답해 드립니다.</p>
                    <div className="examples">
                        {EXAMPLES.map((text) => (
                            <button key={text} type="button" className="chip" onClick={() => pickExample(text)}>
                                {text}
                            </button>
                        ))}
                    </div>
                </div>
            ) : (
                <>
                    <h1 className="visually-hidden">여행 도우미</h1>
                    <div className="chat-log">
                        {messages.map((message, index) => {
                            const isUser = message.role === 'user'
                            return (
                                <div key={index} className={isUser ? 'msg msg-user' : 'msg msg-ai'}>
                                    {!isUser && <span className="msg-avatar" aria-hidden="true"><i className="bi bi-stars"></i></span>}
                                    <div className="msg-text">
                                        {message.content || (
                                            <span className="spinner-grow spinner-grow-sm text-secondary" aria-label="답변 작성 중"></span>
                                        )}
                                    </div>
                                </div>
                            )
                        })}
                        <div ref={bottom}></div>
                    </div>
                </>
            )}

            <form className="composer chat-composer" onSubmit={send}>
                <input
                    ref={inputRef}
                    type="text"
                    aria-label="질문"
                    placeholder="궁금한 점을 입력하세요"
                    required
                    value={input}
                    onChange={e => setInput(e.target.value)}
                />
                <button className="composer-send" aria-label="보내기">
                    <i className="bi bi-arrow-up"></i>
                </button>
            </form>
        </div>
    )
}

export default Chat
