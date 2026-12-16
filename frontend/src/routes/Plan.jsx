import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, json, planStream } from '../api.js'
import { useChat, useChatState } from '../chat.jsx'

// 오늘 날짜를 내 컴퓨터 시간대 기준 YYYY-MM-DD로
function today() {
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// 답 글에서 우리 데이터 장소의 이름을 장소 상세 링크로 바꿔 보인다 (places: [{contentid, match}])
function LinkedText({ text, places }) {
    if (!places.length) return text
    const names = [...new Set(places.map((p) => p.match))].sort((a, b) => b.length - a.length)
    const escape = (n) => n.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')
    const pattern = new RegExp(`(${names.map(escape).join('|')})`)
    return text.split(pattern).map((part, i) => {
        const place = places.find((p) => p.match === part)
        return place ? <Link key={i} to={`/places/${place.contentid}`}>{part}</Link> : part
    })
}

// 빈 화면에서 눌러 볼 수 있는 요청 예시 (누르면 입력칸에 채워진다)
const EXAMPLES = [
    '불국사는 몇 시까지 입장할 수 있어?',
    '1박 2일 역사 여행 일정을 짜 줘',
    '아이와 함께 가는 당일치기 코스',
    '맛집 위주로 2박 3일',
    '비 오는 날 실내 위주 하루 일정',
]

// 새 플랜 ↔ 고치기(?trip=)를 오가면 화면을 새로 만들어 처음 상태로 돌린다
function Plan() {
    const [params] = useSearchParams()
    const tripRaw = params.get('trip')
    return <PlanPage key={tripRaw ?? 'new'} tripRaw={tripRaw} />
}

function PlanPage({ tripRaw }) {
    const navigate = useNavigate()
    // 새 일정 · 질문은 Layout의 ChatProvider 상태(탭을 옮겨도 남는다), 고치기(?trip=)는 이 화면만의 상태
    const shared = useChat()
    const local = useChatState()
    const editing = tripRaw !== null
    const {
        request, setRequest, messages, setMessages, plan, setPlan, loading, setLoading, error, setError,
        keywords, setKeywords, changes, setChanges, reply, setReply, replyPlaces, setReplyPlaces,
    } = editing ? local : shared
    const [startDate, setStartDate] = useState(today())
    const [saving, setSaving] = useState(false)
    const inputRef = useRef(null)

    // /plan?trip=<id> 이면 저장된 일정을 도구로 고치는 모드
    const badTrip = editing && !/^\d+$/.test(tripRaw)  // 숫자가 아닌 주소
    const [trip, setTrip] = useState(null)  // 고치는 중인 일정

    useEffect(() => {
        if (!editing || badTrip) return
        let cancelled = false
        api(`/api/trips/${tripRaw}`)
            .then((data) => { if (!cancelled) setTrip(data) })
            .catch((err) => { if (!cancelled) setError(err.message) })
        return () => { cancelled = true }
    }, [editing, badTrip, tripRaw])

    // goMap이면 저장한 뒤 그 일정의 동선 지도로 간다 (도로 거리 기준 추천 순서는 거기서 본다)
    async function save(e, goMap = false) {
        e.preventDefault()
        if (saving) return
        setSaving(true)
        setError('')
        try {
            const trip = await api('/api/plan/save', json('POST', { start_date: startDate, plan }))
            reset()  // 저장했으므로 대화를 비운다 (돌아왔을 때 같은 카드로 또 저장하지 않게)
            navigate(goMap ? `/trips/${trip.id}?view=map` : `/trips/${trip.id}`)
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
        setReplyPlaces([])
    }

    async function send(e) {
        e.preventDefault()

        setLoading(true)
        setError('')
        setKeywords([])
        setChanges([])
        setReply('')
        setReplyPlaces([])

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
                // 일정 요청이면 plan(카드), 질문이면 reply(글)가 온다
                // 질문 답은 글자 단위로 와서 reply 칸에 쌓인다. 끝나면 reply(최종 답)로 바꾼다
                const data = await planStream(
                    history, addKeyword, null, () => {},
                    (text) => setReply(prev => prev + text),
                    () => setReply(''),
                )
                if (data.plan) {
                    setMessages([...history, { role: 'assistant', content: JSON.stringify(data.plan) }])
                    setPlan(data.plan)
                } else if (data.reply) {
                    setMessages([...history, { role: 'assistant', content: data.reply }])
                    setReply(data.reply)
                    setReplyPlaces(data.places)
                } else {
                    throw new Error('AI의 답을 받지 못했습니다. 다시 요청해 주세요.')
                }
            }
            setRequest('')
        } catch (err) {
            setError(err.message)
        } finally {
            setLoading(false)
        }
    }

    function pickExample(text) {
        setRequest(text)
        inputRef.current?.focus()
    }

    const requests = messages.filter((m) => m.role === 'user')

    return (
        <div className="container plan">
            <header className="plan-head">
                <h1>
                    <i className="bi bi-stars"></i>AI 채팅
                </h1>
                <p>
                    {editing
                        ? '저장한 일정을 말로 고쳐 보세요. 바뀐 내용은 일정에 바로 반영됩니다.'
                        : '궁금한 점을 물어보거나, 원하는 여행을 적으면 날짜별 일정을 짜 드립니다. 일정은 마음에 들면 저장하세요.'}
                </p>
            </header>

            {editing && (
                <div className="plan-context">
                    <i className="bi bi-pencil-square"></i>
                    <span className="me-auto">
                        {trip ? (
                            <>
                                <strong>{trip.title}</strong> 일정을 고치는 중입니다. <Link to={`/trips/${trip.id}`}>일정 보기</Link>
                            </>
                        ) : (
                            (badTrip || error) ? '일정을 불러오지 못했습니다.' : '일정을 불러오는 중…'
                        )}
                    </span>
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => navigate('/plan')} disabled={loading}>
                        새 일정 만들기
                    </button>
                </div>
            )}

            {requests.length > 0 && (
                <div className="plan-history">
                    <div className="plan-history-head">
                        <span>지금까지 한 요청</span>
                        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={reset} disabled={loading}>
                            <i className="bi bi-arrow-counterclockwise me-1"></i>새로 시작
                        </button>
                    </div>
                    <ol>
                        {requests.map((m, index) => <li key={index}>{m.content}</li>)}
                    </ol>
                </div>
            )}

            <form className="composer" onSubmit={send}>
                <input
                    ref={inputRef}
                    type="text"
                    aria-label="여행 요청"
                    placeholder={editing
                        ? '어떻게 고칠까요? (예: 둘째 날 점심만 바꿔 줘)'
                        : plan ? '고칠 점을 입력하세요 (예: 둘째 날 점심만 바꿔 줘)' : '궁금한 점을 묻거나 일정을 요청하세요'}
                    required
                    value={request}
                    onChange={(e) => setRequest(e.target.value)}
                />
                <button className="composer-send" disabled={loading || (editing && !trip)} aria-label={editing ? '고치기' : '보내기'}>
                    {loading ? (
                        <span className="spinner-border spinner-border-sm" aria-hidden="true"></span>
                    ) : (
                        <i className="bi bi-arrow-up"></i>
                    )}
                </button>
            </form>

            {!editing && !plan && !loading && requests.length === 0 && (
                <div className="examples">
                    {EXAMPLES.map((text) => (
                        <button key={text} type="button" className="chip" onClick={() => pickExample(text)}>
                            {text}
                        </button>
                    ))}
                </div>
            )}

            {(badTrip || error) && (
                <div className="alert alert-danger mt-3">{badTrip ? '일정을 찾을 수 없습니다.' : error}</div>
            )}

            { loading && (
                <div className="plan-progress" role="status">
                    <p>{editing ? '일정을 고치는 중…' : 'AI가 답하는 중…'}</p>
                    <div className="keyword-list">
                        { keywords.map((keyword,index) => {
                            return <span className="keyword" key={index}>{ keyword } 찾는 중…</span>
                        })}
                    </div>
                </div>
            )}

            {editing && (changes.length > 0 || reply) && (
                <section className="plan-changes">
                    <h2 className="detail-h2">바뀐 내용</h2>
                    {changes.length > 0 ? (
                        <ul>
                            {changes.map((line, index) => <li key={index}>{line}</li>)}
                        </ul>
                    ) : (
                        <p className="text-muted">바뀐 내용이 없습니다.</p>
                    )}
                    {reply && <p className="plan-reply">{reply}</p>}
                </section>
            )}

            {!editing && reply && (
                <section className="plan-changes">
                    <p className="plan-reply"><LinkedText text={reply} places={replyPlaces} /></p>
                    {replyPlaces.length > 0 && (
                        <p className="plan-sources">
                            <i className="bi bi-link-45deg"></i>우리 데이터에 있는 장소:
                            {replyPlaces.map((p) => (
                                <Link key={p.contentid} to={`/places/${p.contentid}`} className="chip">{p.title}</Link>
                            ))}
                        </p>
                    )}
                </section>
            )}

            {plan && (
                <div className="plan-result">
                    <h2 className="plan-title">{plan.title}</h2>
                    {plan.days.map((day) => (
                        <section className="day" key={day.day}>
                            <h3 className="day-head">{day.day}일차</h3>
                            <ol className="stops">
                                {day.stops.map((stop) => (
                                    <li className="stop" key={stop.contentid}>
                                        <div className="stop-text">
                                            <span className="stop-time">{stop.time}</span>
                                            <Link to={`/places/${stop.contentid}`}>{stop.title}</Link>
                                            <p className="stop-reason">{stop.reason}</p>
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    ))}

                    <form className="save-bar" onSubmit={save}>
                        <div>
                            <label htmlFor="plan-start" className="form-label small mb-1">여행 시작일</label>
                            <input
                                id="plan-start"
                                type="date"
                                className="form-control"
                                required
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                            />
                        </div>
                        <div className="save-actions">
                            <button className="btn btn-primary" disabled={saving}>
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
                            <button
                                type="button"
                                className="btn btn-sky"
                                disabled={saving}
                                onClick={(e) => save(e, true)}
                            >
                                <i className="bi bi-signpost-split me-1"></i>일정 저장하고 동선 지도 보기
                            </button>
                        </div>
                    </form>
                    <p className="plan-note">
                        <i className="bi bi-info-circle-fill"></i>
                        <span>
                            장소 순서는 <strong>직선거리 기준</strong>으로 정렬했습니다. 도로 거리 기준으로 더 짧은 순서가
                            있는지는 저장한 뒤 <strong>동선 지도</strong>에서 확인하고, 추천 순서로 바꿀 수 있습니다.
                        </span>
                    </p>
                </div>
            )}
        </div>
    )
}

export default Plan
