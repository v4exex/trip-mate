import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, json, planStream } from '../api.js'

// 오늘 날짜를 내 컴퓨터 시간대 기준 YYYY-MM-DD로
function today() {
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// 새 플랜 ↔ 고치기(?trip=)를 오가면 화면을 새로 만들어 처음 상태로 돌린다
function Plan() {
    const [params] = useSearchParams()
    const tripRaw = params.get('trip')
    return <PlanPage key={tripRaw ?? 'new'} tripRaw={tripRaw} />
}

function PlanPage({ tripRaw }) {
    const navigate = useNavigate()
    const [request, setRequest] = useState('')
    const [messages, setMessages] = useState([])  // 대화 기억: 새로고침하면 사라진다
    const [plan, setPlan] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [keywords, setKeywords] = useState([])
    const [startDate, setStartDate] = useState(today())
    const [saving, setSaving] = useState(false)

    // /plan?trip=<id> 이면 저장된 일정을 도구로 고치는 모드
    const editing = tripRaw !== null
    const badTrip = editing && !/^\d+$/.test(tripRaw)  // 숫자가 아닌 주소
    const [trip, setTrip] = useState(null)  // 고치는 중인 일정
    const [changes, setChanges] = useState([])  // 이번 요청으로 바뀐 내용
    const [reply, setReply] = useState('')  // AI의 글 답

    useEffect(() => {
        if (!editing || badTrip) return
        let cancelled = false
        api(`/api/trips/${tripRaw}`)
            .then((data) => { if (!cancelled) setTrip(data) })
            .catch((err) => { if (!cancelled) setError(err.message) })
        return () => { cancelled = true }
    }, [editing, badTrip, tripRaw])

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
        setChanges([])
        setReply('')
    }

    async function send(e) {
        e.preventDefault()

        setLoading(true)
        setError('')
        setKeywords([])
        setChanges([])
        setReply('')

        // 실패하면 messages · plan은 그대로 두어 같은 요청을 다시 보낼 수 있다
        const history = [...messages, { role: 'user', content: request }]
        try {
            const addKeyword = (keyword) => setKeywords(prev => [...prev, keyword])
            if (editing) {
                // 일정(DB)을 도구로 고친다. 바뀐 내용이 오는 대로 보인다
                const data = await planStream(history, addKeyword, trip.id, (line) => setChanges(prev => [...prev, line]))
                if (!data.reply) throw new Error('AI의 답을 받지 못했습니다. 일정에 반영된 내용은 일정 화면에서 확인해 주세요.')
                setMessages([...history, { role: 'assistant', content: data.reply }])
                setReply(data.reply)
            } else {
                const data = await planStream(history, addKeyword)
                if (!data.plan) throw new Error('플랜을 받지 못했습니다. 다시 요청해 주세요.')
                setMessages([...history, { role: 'assistant', content: JSON.stringify(data.plan) }])
                setPlan(data.plan)
            }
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

            {editing && (
                <div className="alert alert-info d-flex justify-content-between align-items-center">
                    <span>
                        {trip ? (
                            <>『{trip.title}』 일정을 고치는 중 · <Link to={`/trips/${trip.id}`}>일정 보기</Link></>
                        ) : (
                            (badTrip || error) ? '일정을 불러오지 못했습니다.' : '일정을 불러오는 중…'
                        )}
                    </span>
                    <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => navigate('/plan')} disabled={loading}>
                        새 일정 만들기
                    </button>
                </div>
            )}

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
                            placeholder={editing
                                ? '어떻게 고칠까요? (예: 둘째 날 점심만 바꿔 줘)'
                                : plan ? '고칠 점을 입력하세요 (예: 둘째 날 점심만 바꿔 줘)' : '예: 1박 2일 역사 여행 일정을 짜 줘'}
                            required
                            value={request}
                            onChange={(e) => setRequest(e.target.value)}
                        />
                    </div>
                    <div className="col-auto">
                        <button className="btn btn-primary" disabled={loading || (editing && !trip)}>
                            {loading ? (
                                <>
                                    <span className="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>
                                    {editing ? '고치는 중…' : '계획 짜는 중…'}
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

            {(badTrip || error) && (
                <div className="alert alert-danger">{badTrip ? '일정을 찾을 수 없습니다.' : error}</div>
            )}

            { loading && (
                <div className="keyword-list" role="status">
                    { keywords.map((keyword,index) => {
                        return <span className="keyword" key={index}>{ keyword } 찾는 중…</span>
                    })}
                </div>
            )}

            {editing && (changes.length > 0 || reply) && (
                <div className="card mb-3">
                    <div className="card-header">바뀐 내용</div>
                    <div className="card-body">
                        {changes.length > 0 ? (
                            <ul className="mb-2">
                                {changes.map((line, index) => <li key={index}>{line}</li>)}
                            </ul>
                        ) : (
                            <p className="text-muted mb-2">바뀐 내용이 없습니다.</p>
                        )}
                        {reply && <p className="mb-0" style={{ whiteSpace: 'pre-line' }}>{reply}</p>}
                    </div>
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
