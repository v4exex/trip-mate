import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, json } from "../api.js";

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
    <div className="container py-4" style={{ maxWidth: 800 }}>
      <h1 className="h4 mb-4">
        <i className="bi bi-calendar-event me-2"></i>일정
      </h1>

      <form className="card card-body mb-4" onSubmit={onSubmit}>
        <h2 className="h6">새 일정</h2>
        <div className="row g-2">
          <div className="col-12">
            <input
              className="form-control"
              placeholder="제목"
              aria-label="제목"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="col-6">
            <input
              type="date"
              className="form-control"
              aria-label="시작일"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div className="col-6">
            <input
              type="date"
              className="form-control"
              aria-label="종료일"
              required
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </div>
          <div className="col-12">
            <button type="submit" className="btn btn-primary">
              만들기
            </button>
          </div>
        </div>
        {formError && <div className="alert alert-danger mt-3 mb-0">{formError}</div>}
      </form>

      {error && <div className="alert alert-danger">{error}</div>}
      {loaded && trips.length === 0 && (
        <p className="text-muted">
          일정이 없습니다. 위에서 새 일정을 만들어 보세요.
        </p>
      )}
      <div className="list-group">
        {trips.map((t) => (
          <Link
            key={t.id}
            to={`/trips/${t.id}`}
            className="list-group-item list-group-item-action"
          >
            <div className="fw-bold">{t.title}</div>
            <div className="small text-muted">
              {t.start_date} ~ {t.end_date}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
