import { useState } from 'react'
import { api, json } from '../api.js'

function AskPlace({ contentid }) {
    const [question, setQuestion] = useState('')
    const [answer, setAnswer] = useState('')

    async function send(e) {
        e.preventDefault()
        
        try {
            const data = await api('/api/ask', json('POST', { contentid, question }) )
            setAnswer(data.answer)
        } catch (e) {
            setAnswer(e.message)
        }
    }

    return (
        <div className="card-body">
            <h2 className="h6">
                <i className="bi bi-chat-dots me-1"></i> 이 장소에 질문하기
            </h2>
            <form className="row g-2" action="" onSubmit={send}>
                <div className="col-12 col-sm">
                    <input
                        type="text"
                        className="form-control"
                        aria-label="질문"
                        placeholder="궁금한 점을 입력하세요"
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                    />
                </div>
                <div className="col-12 col-sm-auto">
                    <button className="btn btn-primary w-100">확인</button>
                </div>
            </form>

            { answer && (
                <div className="alert alert-secondary mt-3 mb-0" style={{ whiteSpace: 'pre-line' }}>
                    { answer }
                </div>
            )}
        </div>
    )
}

export default AskPlace