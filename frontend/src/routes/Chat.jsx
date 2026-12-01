import { useState } from 'react'
import { chatStream } from '../api'

function Chat() {
    const [messages, setMessages] = useState([])
    const [input, setInput] = useState('')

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

    return (
        <div className="container py-4">
            <h1 className="h4 mb-4">
                <i className="bi bi-chat-dots-fill text-primary me-2"></i>여행 도우미
            </h1>

            <div className="card">
                <div className="card-body d-flex flex-column gap-3" style={{ minHeight: '50vh' }}>
                    { messages.length === 0 && (
                        <p className="text-muted my-auto text-center">
                            경주 여행에 대해 궁금한 점을 물어보세요.
                        </p>
                    )}
                    { messages.map((message, index) => {
                        const isUser = message.role === 'user'
                        return (
                            <div key={index} className={'d-flex ' + (isUser ? 'justify-content-end' : 'justify-content-start')}>
                                <div
                                    className={'px-3 py-2 rounded-3 ' + (isUser ? 'text-bg-primary' : 'bg-body-secondary')}
                                    style={{ maxWidth: '80%', whiteSpace: 'pre-line' }}
                                >
                                    { message.content || (
                                        <span className="spinner-grow spinner-grow-sm text-secondary" aria-label="답변 작성 중"></span>
                                    )}
                                </div>
                            </div>
                        )
                    }) }
                </div>

                <div className="card-footer">
                    <form className="row g-2" action="" onSubmit={send}>
                        <div className="col">
                            <input
                                type="text"
                                className="form-control"
                                aria-label="질문"
                                placeholder="궁금한 점을 입력하세요"
                                value={input}
                                onChange={e => setInput(e.target.value)}
                            />
                        </div>
                        <div className="col-auto">
                            <button className="btn btn-primary">
                                <i className="bi bi-send-fill me-1"></i>보내기
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    )
}

export default Chat