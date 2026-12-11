import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, json, planStream } from '../api.js'

// 오늘 날짜를 내 컴퓨터 시간대 기준 YYYY-MM-DD로
function today() {
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function Plan() {
    const navigate = useNavigate()
    const [request, setRequest] = useState('')
    const [messages, setMessages] = useState([])  // 대화 기억: 새로고침하면 사라진다
    const [plan, setPlan] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [keywords, setKeywords] = useState([])
    const [startDate, setStartDate] = useState(today())
    const [saving, setSaving] = useState(false)

    async function save(e) {
        e.preventDefault()
        if (saving) return
        setSaving(true)
        setError('')
        try {
            const trip = await api('/api/plan/save', json('POST', { start_date: startDate, plan }))
            navigate(`/trips/${trip.id}`)
        } catch (err) {
            setError(err.message)
            setSaving(false)
        }
    }

    function reset() {
        setMessages([])
        setPlan(null)
        setRequest('')
        setError('')
        setKeywords([])
    }

    async function send(e) {
        e.preventDefault()

        setLoading(true)
        setError('')
        setKeywords([])

        // 실패하면 messages · plan은 그대로 두어 같은 요청을 다시 보낼 수 있다
        const history = [...messages, { role: 'user', content: request }]
        try {
            const data = await planStream(history, (keyword) => setKeywords(prev => [...prev, keyword]))
            if (!data) throw new Error('플랜을 받지 못했습니다. 다시 요청해 주세요.')
            setMessages([...history, { role: 'assistant', content: JSON.stringify(data) }])
            setPlan(data)
            setRequest('')
        } catch (err) {
            setError(err.message)
        } finally {
            setLoading(false)
        }
    }

    const requests = messages.filter((m) => m.role === 'user')

    return (
        <div className="container py-4" style={{ maxWidth: 800 }}>
            <h1 className="h4 mb-4">
                <i className="bi bi-stars text-primary me-2"></i>AI 여행 플랜
            </h1>

            <form className="card card-body mb-4" onSubmit={send}>
                {requests.length > 0 && (
                    <div className="small text-muted mb-2">
                        <div className="d-flex justify-content-between align-items-center mb-1">
                            <span>지금까지 한 요청</span>
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={reset} disabled={loading}>
                                <i className="bi bi-arrow-counterclockwise me-1"></i>새로 시작
                            </button>
                        </div>
                        <ol className="mb-0 ps-3">
                            {requests.map((m, index) => <li key={index}>{m.content}</li>)}
                        </ol>
                    </div>
                )}
                <div className="row g-2">
                    <div className="col">
                        <input
                            type="text"
                            className="form-control"
                            aria-label="여행 요청"
                            placeholder={plan ? '고칠 점을 입력하세요 (예: 둘째 날 점심만 바꿔 줘)' : '예: 1박 2일 역사 여행 일정을 짜 줘'}
                            required
                            value={request}
                            onChange={(e) => setRequest(e.target.value)}
                        />
                    </div>
                    <div className="col-auto">
                        <button className="btn btn-primary" disabled={loading}>
                            {loading ? (
                                <>
                                    <span className="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>
                                    계획 짜는 중…
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-send-fill me-1"></i>제출
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </form>

            {error && <div className="alert alert-danger">{error}</div>}

            { loading && (
                <div>
                    { keywords.map((keyword,index) => {
                        return <p key={index}>{ keyword } 찾는중...</p>        
                    })}
                </div>
            )}                            

            {plan && (
                <>
                    <h2 className="h6 mb-3">{plan.title}</h2>
                    {plan.days.map((day) => (
                        <section className="card mb-3" key={day.day}>
                            <div className="card-header">{day.day}일차</div>
                            <ul className="list-group list-group-flush">
                                {day.stops.map((stop) => (
                                    <li className="list-group-item" key={stop.contentid}>
                                        <div className="d-flex align-items-baseline gap-2">
                                            <span className="badge text-bg-primary">{stop.time}</span>
                                            <Link to={`/places/${stop.contentid}`} className="fw-bold">
                                                {stop.title}
                                            </Link>
                                        </div>
                                        <div className="small text-muted mt-1">{stop.reason}</div>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}

                    <form className="card card-body" onSubmit={save}>
                        <div className="row g-2 align-items-end">
                            <div className="col">
                                <label htmlFor="plan-start" className="form-label small">시작일</label>
                                <input
                                    id="plan-start"
                                    type="date"
                                    className="form-control"
                                    required
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                />
                            </div>
                            <div className="col-auto">
                                <button className="btn btn-success" disabled={saving}>
                                    {saving ? (
                                        <>
                                            <span className="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>
                                            저장 중…
                                        </>
                                    ) : (
                                        <>
                                            <i className="bi bi-calendar-plus me-1"></i>일정으로 저장
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </form>
                </>
            )}
        </div>
    )
}

export default Plan
