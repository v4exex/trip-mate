import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, json } from "../api.js";
import { addDays, dayLabel, rangeLabel } from "../tripDates.js";
import { typeName } from "../placeTypes.js";
import TripMap from "./TripMap.jsx";
import TripChat from "./TripChat.jsx";

const NO_IMAGE = "/no-image.svg"; // frontend/public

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
  const [params] = useSearchParams();
  const [view, setView] = useState(params.get("view") === "map" ? "map" : "list"); // "list" | "map" (/trips/1?view=map이면 지도로 연다)
  const [editOpen, setEditOpen] = useState(false); // 제목 · 날짜 수정 칸을 펼쳤는지
  const [reload, setReload] = useState(0); // 값이 바뀌면 일정을 다시 불러온다 (AI가 일정을 바꿨을 때)
  const busy = useRef(false);
  const [drag, setDrag] = useState(null); // 끌고 있는 장소 { id: 담은 항목 번호, day }
  const [over, setOver] = useState(null); // 놓을 자리 { day, beforeId(그 항목 앞, null이면 그 일차 맨 끝) }
  const [moveError, setMoveError] = useState("");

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
  }, [id, reload]);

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

  // 장소를 day일차의 beforeId 항목 앞(null이면 맨 끝)으로 옮기고 서버에 바로 저장한다 (끌어 놓기 · 위/아래 버튼)
  async function doMove(itemId, day, beforeId) {
    setDrag(null);
    setOver(null);
    setMoveError("");
    if (beforeId === itemId) return;
    const message = await onMove(itemId, day, beforeId);
    if (message) setMoveError(message);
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
      <div className="container trips">
        <div className="alert alert-danger">{error}</div>
        <Link to="/trips">일정 목록으로</Link>
      </div>
    );
  }
  if (!trip) return <div className="container trips text-muted">불러오는 중…</div>;

  return (
    <div className="container trips trips-wide">
      <Link to="/trips" className="back-link">
        <i className="bi bi-arrow-left"></i>일정 목록
      </Link>

      <header className="detail-head">
        <div>
          <h1 className="detail-title">{trip.title}</h1>
          <p className="detail-addr">
            <i className="bi bi-calendar3"></i>
            {rangeLabel(trip.start_date, trip.end_date)}, {trip.day_count}일 동안 {trip.items.length}곳
          </p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <button
            type="button"
            className={"btn btn-outline-sky" + (editOpen ? " active" : "")}
            aria-expanded={editOpen}
            aria-controls="trip-edit"
            onClick={() => setEditOpen((v) => !v)}
          >
            <i className="bi bi-pencil me-1"></i>제목 · 날짜 수정
          </button>
          <button type="button" className="btn btn-outline-danger btn-delete" onClick={onDelete}>
            <i className="bi bi-trash me-1"></i>일정 삭제
          </button>
        </div>
      </header>

      {editOpen && (
        <form id="trip-edit" className="card card-body trip-edit" onSubmit={onSave}>
          <div className="row g-2 align-items-end">
            <div className="col-12 col-md">
              <label className="form-label small" htmlFor="edit-title">
                제목
              </label>
              <input id="edit-title" className="form-control" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="col-6 col-md-auto">
              <label className="form-label small" htmlFor="edit-start">
                시작일
              </label>
              <input
                id="edit-start"
                type="date"
                className="form-control"
                required
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div className="col-6 col-md-auto">
              <label className="form-label small" htmlFor="edit-end">
                종료일
              </label>
              <input
                id="edit-end"
                type="date"
                className="form-control"
                required
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-auto d-flex gap-2">
              <button type="submit" className="btn btn-primary">
                저장
              </button>
            </div>
          </div>
          {formError && <div className="alert alert-danger mt-3 mb-0">{formError}</div>}
          {saved && <div className="alert alert-success mt-3 mb-0">저장했습니다.</div>}
        </form>
      )}

      <div className="trip-layout">
      <div className="trip-main">
      <div className="btn-group mb-4" role="group" aria-label="보기 방식">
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

      {actionError && <div className="alert alert-danger">{actionError}</div>}

      {view === "map" && <TripMap trip={trip} onMove={onMove} onSaveOrder={onSaveOrder} />}

      {view === "list" &&
        Array.from({ length: trip.day_count }, (_, i) => {
          const day = i + 1;
          const items = trip.items.filter((it) => it.day === day);
          return (
            <section className="day" key={day}>
              <h2 className="day-head">
                {day}일차
                <span>{dayLabel(addDays(trip.start_date, i))}</span>
              </h2>
              {moveError && i === 0 && <div className="alert alert-danger py-2">{moveError}</div>}
              {items.length === 0 ? (
                <p
                  className={"day-empty" + (drag ? " day-drop" : "") + (over && over.day === day ? " over" : "")}
                  onDragOver={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    if (!over || over.day !== day) setOver({ day, beforeId: null });
                  }}
                  onDrop={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    doMove(drag.id, day, null);
                  }}
                >
                  {drag ? `여기에 놓으면 ${day}일차에 담깁니다` : (
                    <>
                      담은 장소가 없습니다. <Link to="/">장소</Link>에서 찾아 담아 보세요.
                    </>
                  )}
                </p>
              ) : (
                <ol className="stops">
                  {items.map((it, k) => {
                    const overHere = over && over.day === day && over.beforeId === it.id;
                    return (
                      <li
                        key={it.id}
                        className={"stop stop-drag" + (overHere ? " over" : "") + (drag && drag.id === it.id ? " dragging" : "")}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", String(it.id));
                          setDrag({ id: it.id, day });
                          setMoveError("");
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setOver(null);
                        }}
                        onDragOver={(e) => {
                          if (!drag || drag.id === it.id) return;
                          e.preventDefault();
                          if (!over || over.day !== day || over.beforeId !== it.id) setOver({ day, beforeId: it.id });
                        }}
                        onDrop={(e) => {
                          if (!drag) return;
                          e.preventDefault();
                          doMove(drag.id, day, it.id);
                        }}
                      >
                        <img
                          className="stop-photo"
                          src={it.place.firstimage || NO_IMAGE}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          onError={(e) => {
                            if (!e.currentTarget.src.endsWith(NO_IMAGE)) e.currentTarget.src = NO_IMAGE;
                          }}
                        />
                        <div className="stop-text">
                          <Link to={`/places/${it.place.contentid}`} draggable={false}>{it.place.title}</Link>
                          <small>
                            {typeName(it.place.contenttypeid)}
                            {it.place.addr1 && `, ${it.place.addr1}`}
                          </small>
                        </div>
                        <div className="stop-move" role="group" aria-label={`${it.place.title} 순서 바꾸기`}>
                          <button
                            type="button"
                            title="위로"
                            aria-label={`${it.place.title} 위로`}
                            disabled={k === 0}
                            onClick={() => doMove(it.id, day, items[k - 1].id)}
                          >
                            <i className="bi bi-caret-up-fill"></i>
                          </button>
                          <button
                            type="button"
                            title="아래로"
                            aria-label={`${it.place.title} 아래로`}
                            disabled={k === items.length - 1}
                            onClick={() => doMove(it.id, day, k + 2 < items.length ? items[k + 2].id : null)}
                          >
                            <i className="bi bi-caret-down-fill"></i>
                          </button>
                        </div>
                        <i className="bi bi-grip-vertical stop-grip" aria-hidden="true"></i>
                        <button
                          type="button"
                          className="stop-remove"
                          title="일정에서 빼기"
                          aria-label={`${it.place.title} 일정에서 빼기`}
                          onClick={() => onRemove(it.id)}
                        >
                          <i className="bi bi-x-lg"></i>
                        </button>
                      </li>
                    );
                  })}
                  {drag && (
                    <li
                      className={"stop-end" + (over && over.day === day && over.beforeId === null ? " over" : "")}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (!over || over.day !== day || over.beforeId !== null) setOver({ day, beforeId: null });
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        doMove(drag.id, day, null);
                      }}
                    >
                      여기에 놓으면 {day}일차 맨 끝에 담깁니다
                    </li>
                  )}
                </ol>
              )}
            </section>
          );
        })}
      {view === "list" && trip.items.some((it) => it.place.firstimage) && (
        <p className="small text-muted mt-2">사진 출처: 한국관광공사</p>
      )}
      </div>
      <aside className="trip-side">
        <TripChat tripId={id} onChanged={() => setReload((n) => n + 1)} />
      </aside>
      </div>
    </div>
  );
}
