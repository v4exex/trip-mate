import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, json } from "../api.js";
import { dayCount, rangeLabel, tripStatus } from "../tripDates.js";

export default function TripList() {
  const [trips, setTrips] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [formError, setFormError] = useState("");
  const busy = useRef(false);

  function load() {
    return api("/api/trips")
      .then((data) => {
        setTrips(data);
        setLoaded(true);
        setError("");
      })
      .catch((e) => setError(e.message));
  }

  useEffect(() => {
    load();
  }, []);

  function onSubmit(e) {
    e.preventDefault();
    if (busy.current) return; // 만드는 중에 또 눌러도 다시 보내지 않는다
    busy.current = true;
    setFormError("");
    api("/api/trips", json("POST", { title, start_date: start, end_date: end }))
      .then(() => {
        setTitle("");
        setStart("");
        setEnd("");
        return load();
      })
      .catch((err) => setFormError(err.message))
      .finally(() => {
        busy.current = false;
      });
  }

  return (
    <div className="container trips">
      <h1 className="h4 mb-4">
        <i className="bi bi-calendar-event me-2"></i>일정
      </h1>

      <div className="trips-body">
        <div>
          {error && <div className="alert alert-danger">{error}</div>}
          {loaded && trips.length === 0 && (
            <div className="trips-empty">
              <i className="bi bi-suitcase2"></i>
              <p>아직 일정이 없습니다. 날짜를 정해 첫 일정을 만들어 보세요.</p>
            </div>
          )}
          <div className="trip-grid">
            {trips.map((t) => {
              const status = tripStatus(t.start_date, t.end_date);
              return (
                <Link key={t.id} to={`/trips/${t.id}`} className="trip-card">
                  <span className={`trip-status ${status.kind}`}>{status.label}</span>
                  <h2>{t.title}</h2>
                  <p>
                    {rangeLabel(t.start_date, t.end_date)}
                    <span>{dayCount(t.start_date, t.end_date)}일</span>
                  </p>
                </Link>
              );
            })}
          </div>
        </div>

        <aside className="side-panel">
          <form className="card card-body" onSubmit={onSubmit}>
            <h2 className="detail-h2">새 일정</h2>
            <div className="row g-2">
              <div className="col-12">
                <label className="form-label small" htmlFor="new-title">
                  제목
                </label>
                <input
                  id="new-title"
                  className="form-control"
                  placeholder="예: 가을 주말 여행"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="col-6">
                <label className="form-label small" htmlFor="new-start">
                  시작일
                </label>
                <input
                  id="new-start"
                  type="date"
                  className="form-control"
                  required
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </div>
              <div className="col-6">
                <label className="form-label small" htmlFor="new-end">
                  종료일
                </label>
                <input
                  id="new-end"
                  type="date"
                  className="form-control"
                  required
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </div>
              <div className="col-12 mt-3">
                <button type="submit" className="btn btn-primary w-100">
                  일정 만들기
                </button>
              </div>
            </div>
            {formError && <div className="alert alert-danger mt-3 mb-0">{formError}</div>}
          </form>
          <Link to="/plan" className="hero-plan">
            <i className="bi bi-stars"></i>AI플랜으로 일정 만들기
          </Link>
        </aside>
      </div>
    </div>
  );
}
