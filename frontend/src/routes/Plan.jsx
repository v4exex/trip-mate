import { useState } from 'react'
import { Link } from 'react-router-dom'
import { json, planStream } from '../api.js'

function Plan() {
    const [request, setRequest] = useState('')
    const [plan, setPlan] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [keywords, setKeywords] = useState([])

    async function send(e) {
        e.preventDefault()

        setLoading(true)
        setPlan(null)
        setError('')

        try {
            const data = await planStream(request, (keyword) => setKeywords(prev => [...prev, keyword]))
            setPlan(data)
        } catch (err) {
            setError(err.message)
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="container py-4" style={{ maxWidth: 800 }}>
            <h1 className="h4 mb-4">
                <i className="bi bi-stars text-primary me-2"></i>AI 여행 플랜
            </h1>

            <form className="card card-body mb-4" onSubmit={send}>
                <div className="row g-2">
                    <div className="col">
                        <input
                            type="text"
                            className="form-control"
                            aria-label="여행 요청"
                            placeholder="예: 1박 2일 역사 여행 일정을 짜 줘"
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
                </>
            )}
        </div>
    )
}

export default Plan
