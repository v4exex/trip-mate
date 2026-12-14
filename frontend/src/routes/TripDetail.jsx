import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, json } from "../api.js";
import TripMap from "./TripMap.jsx";

// 시작일에서 n일 뒤 날짜(YYYY-MM-DD). 시간대에 흔들리지 않게 UTC로 계산한다
function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default function TripDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [trip, setTrip] = useState(null);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [formError, setFormError] = useState("");
  const [actionError, setActionError] = useState("");
  const [saved, setSaved] = useState(false);
  const [view, setView] = useState("list"); // "list" | "map"
  const busy = useRef(false);

  function show(data) {
    setTrip(data);
    setTitle(data.title);
    setStart(data.start_date);
    setEnd(data.end_date);
  }

  useEffect(() => {
    let ignore = false;
    api(`/api/trips/${id}`)
      .then((data) => {
        if (ignore) return;
        setError("");
        show(data);
      })
      .catch((e) => {
        if (ignore) return;
        setTrip(null);
        setError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [id]);

  // 한 번에 하나의 요청만 보낸다
  function run(task) {
    if (busy.current) return;
    busy.current = true;
    task().finally(() => {
      busy.current = false;
    });
  }

  function onSave(e) {
    e.preventDefault();
    setFormError("");
    setSaved(false);
    run(() =>
      api(`/api/trips/${id}`, json("PUT", { title, start_date: start, end_date: end }))
        .then(() => api(`/api/trips/${id}`))
        .then((data) => {
          show(data);
          setSaved(true);
        })
        .catch((err) => setFormError(err.message))
    );
  }

  function onDelete() {
    if (!window.confirm("이 일정을 지울까요? 담은 장소도 함께 지워집니다.")) return;
    setActionError("");
    run(() =>
      api(`/api/trips/${id}`, { method: "DELETE" })
        .then(() => navigate("/trips"))
        .catch((err) => setActionError(err.message))
    );
  }

  function onRemove(itemId) {
    setActionError("");
    run(() =>
      api(`/api/trips/${id}/places/${itemId}`, { method: "DELETE" })
        .then(() => api(`/api/trips/${id}`))
        .then((data) => setTrip(data)) // 입력 중이던 폼은 건드리지 않는다
        .catch((err) => setActionError(err.message))
    );
  }

  // 동선 지도에서 끌어 옮긴 결과를 서버에 저장한다. 성공하면 "", 실패하면 오류 글을 돌려준다
  function onMove(itemId, day, beforeId) {
    if (busy.current) return Promise.resolve("앞의 요청을 처리하는 중입니다. 잠시 뒤에 다시 해 주세요.");
    busy.current = true;
    return api(`/api/trips/${id}/places/${itemId}`, json("PATCH", { day, before_id: beforeId }))
      .then((data) => {
        setTrip(data); // 입력 중이던 폼은 건드리지 않는다
        return "";
      })
      .catch((err) => err.message)
      .finally(() => {
        busy.current = false;
      });
  }

  // 그 일차의 순서를 itemIds대로 저장한다 (동선 지도의 "추천 순서 저장"). 성공하면 "", 실패하면 오류 글
  function onSaveOrder(day, itemIds) {
    if (busy.current) return Promise.resolve("앞의 요청을 처리하는 중입니다. 잠시 뒤에 다시 해 주세요.");
    busy.current = true;
    return api(`/api/trips/${id}/days/${day}/order`, json("PUT", { item_ids: itemIds }))
      .then((data) => {
        setTrip(data);
        return "";
      })
      .catch((err) => err.message)
      .finally(() => {
        busy.current = false;
      });
  }

  if (error) {
    return (
      <div className="container py-4">
        <div className="alert alert-danger">{error}</div>
        <Link to="/trips">일정 목록으로</Link>
      </div>
    );
  }
  if (!trip) return <div className="container py-4 text-muted">불러오는 중…</div>;

  return (
    <div className="container py-4" style={{ maxWidth: view === "map" ? 1000 : 800 }}>
      <Link to="/trips" className="small text-decoration-none">
        <i className="bi bi-chevron-left"></i> 일정 목록
      </Link>
      <h1 className="h4 mt-2">{trip.title}</h1>
      <p className="text-muted">
        {trip.start_date} ~ {trip.end_date} · {trip.day_count}일
      </p>
      <Link to={`/plan?trip=${trip.id}`} className="btn btn-sm btn-outline-primary mb-3 me-2">
        <i className="bi bi-stars me-1"></i>AI로 고치기
      </Link>

      <div className="btn-group mb-3" role="group" aria-label="보기 방식">
        <button
          type="button"
          className={"btn btn-outline-primary" + (view === "list" ? " active" : "")}
          aria-pressed={view === "list"}
          onClick={() => setView("list")}
        >
          <i className="bi bi-list-ul me-1"></i>목록
        </button>
        <button
          type="button"
          className={"btn btn-outline-primary" + (view === "map" ? " active" : "")}
          aria-pressed={view === "map"}
          onClick={() => setView("map")}
        >
          <i className="bi bi-signpost-split me-1"></i>동선 지도
        </button>
      </div>

      {view === "map" && <TripMap trip={trip} onMove={onMove} onSaveOrder={onSaveOrder} />}

      {view === "list" && (
      <>
      <form className="card card-body mb-4" onSubmit={onSave}>
        <h2 className="h6">일정 고치기</h2>
        <div className="row g-2">
          <div className="col-12">
            <input
              className="form-control"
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
          <div className="col-12 d-flex gap-2">
            <button type="submit" className="btn btn-primary">
              저장
            </button>
            <button type="button" className="btn btn-outline-danger" onClick={onDelete}>
              삭제
            </button>
          </div>
        </div>
        {formError && <div className="alert alert-danger mt-3 mb-0">{formError}</div>}
        {saved && <div className="alert alert-success mt-3 mb-0">저장했습니다.</div>}
      </form>

      {actionError && <div className="alert alert-danger">{actionError}</div>}

      {Array.from({ length: trip.day_count }, (_, i) => {
        const day = i + 1;
        const items = trip.items.filter((it) => it.day === day);
        return (
          <section className="card mb-3" key={day}>
            <div className="card-header">
              {day}일차 <span className="text-muted small">{addDays(trip.start_date, i)}</span>
            </div>
            {items.length === 0 ? (
              <div className="card-body text-muted small">담은 장소가 없습니다.</div>
            ) : (
              <ul className="list-group list-group-flush">
                {items.map((it) => (
                  <li
                    key={it.id}
                    className="list-group-item d-flex justify-content-between align-items-center"
                  >
                    <Link to={`/places/${it.place.contentid}`}>{it.place.title}</Link>
                    <button
                      type="button"
                      className="btn btn-light btn-sm rounded-circle border d-flex align-items-center justify-content-center text-danger"
                      style={{ width: 28, height: 28 }}
                      title="일정에서 빼기"
                      aria-label={`${it.place.title} 일정에서 빼기`}
                      onClick={() => onRemove(it.id)}
                    >
                      <i className="bi bi-dash-lg"></i>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      </>
      )}
    </div>
  );
}
