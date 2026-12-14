import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, json } from "../api.js";
import { useFavorites } from "../favorites.jsx";
import { TYPE_COLORS, typeName } from "../placeTypes.js";
import AskPlace from "./AskPlace.jsx";

function dayCount(trip) {
  const ms = new Date(trip.end_date) - new Date(trip.start_date);
  return Math.round(ms / 86400000) + 1;
}

export default function PlaceDetail() {
  const { contentid } = useParams();
  const [place, setPlace] = useState(null);
  const [error, setError] = useState("");
  const [heartError, setHeartError] = useState("");
  const [trips, setTrips] = useState(null); // null이면 아직 불러오는 중
  const [tripId, setTripId] = useState("");
  const [day, setDay] = useState("1");
  const [added, setAdded] = useState(null); // 방금 담은 일정 id
  const [addError, setAddError] = useState("");
  const { isFavorite, toggle, loaded } = useFavorites();
  const addBusy = useRef(false);

  useEffect(() => {
    let ignore = false; // 다른 장소로 옮긴 뒤 늦게 온 응답은 버린다
    api(`/api/places/${contentid}`)
      .then((data) => {
        if (ignore) return;
        setError("");
        setPlace(data);
      })
      .catch((e) => {
        if (ignore) return;
        setPlace(null);
        setError(e.message);
      });
    api("/api/trips")
      .then((data) => {
        if (ignore) return;
        setTrips(data);
        if (data.length > 0) setTripId(String(data[0].id));
      })
      .catch(() => {
        if (!ignore) setTrips([]);
      });
    return () => {
      ignore = true;
    };
  }, [contentid]);

  function toggleHeart() {
    setHeartError("");
    // 요청 중에 또 눌러도 다시 보내지 않는다(찜 context가 막는다)
    toggle(place).catch((e) => setHeartError(e.message));
  }

  function addToTrip(e) {
    e.preventDefault();
    if (addBusy.current) return;
    addBusy.current = true;
    setAdded(null);
    setAddError("");
    api(`/api/trips/${tripId}/places`, json("POST", { contentid, day: Number(day) }))
      .then(() => setAdded(tripId))
      .catch((err) => setAddError(err.message))
      .finally(() => {
        addBusy.current = false;
      });
  }

  const selected = trips?.find((t) => String(t.id) === tripId);
  const days = selected ? dayCount(selected) : 0;

  if (error) {
    return (
      <div className="container detail">
        <div className="alert alert-danger">{error}</div>
        <Link to="/">장소 목록으로</Link>
      </div>
    );
  }
  if (!place) return <div className="container detail text-muted">불러오는 중…</div>;

  const favorited = isFavorite(place.contentid);

  return (
    <div className="container detail">
      <Link to="/" className="back-link">
        <i className="bi bi-arrow-left"></i>장소 목록
      </Link>

      <header className="detail-head">
        <div>
          <span className="type-sticker static" style={{ "--c": TYPE_COLORS[place.contenttypeid] }}>
            <i></i>
            {typeName(place.contenttypeid)}
          </span>
          <h1 className="detail-title">{place.title}</h1>
          {place.addr1 && (
            <p className="detail-addr">
              <i className="bi bi-geo-alt"></i>
              {place.addr1}
            </p>
          )}
        </div>
        {/* 찜 여부는 채워진 하트와 aria-pressed로 알린다 */}
        <button
          type="button"
          className="btn btn-outline-danger detail-heart"
          aria-pressed={favorited}
          disabled={!loaded}
          onClick={toggleHeart}
        >
          <i className={favorited ? "bi bi-heart-fill" : "bi bi-heart"}></i>
          찜하기
        </button>
      </header>
      {heartError && <div className="alert alert-danger">{heartError}</div>}

      <figure className="detail-photo">
        <img src={place.firstimage || "/no-image.svg"} alt={place.title} />
        {place.firstimage && <figcaption>사진 출처: 한국관광공사</figcaption>}
      </figure>

      <div className="detail-body">
        <div className="detail-main">
          {place.overview && (
            <section>
              <h2 className="detail-h2">소개</h2>
              <p className="detail-overview">{place.overview}</p>
            </section>
          )}
          <section className="card">
            <AskPlace contentid={contentid} />
          </section>
        </div>

        <aside className="detail-side">
          <div className="card">
            <div className="card-body">
              <h2 className="detail-h2">일정에 담기</h2>
              {trips === null ? (
                <p className="text-muted mb-0">불러오는 중…</p>
              ) : trips.length === 0 ? (
                <p className="mb-0">
                  아직 일정이 없습니다. <Link to="/trips">일정</Link>에서 먼저 일정을 만들어 주세요.
                </p>
              ) : (
                <form className="row g-2" onSubmit={addToTrip}>
                  <div className="col-12">
                    <label className="form-label small" htmlFor="add-trip">
                      일정
                    </label>
                    <select
                      id="add-trip"
                      className="form-select"
                      value={tripId}
                      onChange={(e) => {
                        setTripId(e.target.value);
                        setDay("1");
                      }}
                    >
                      {trips.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.start_date} ~ {t.end_date})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-6">
                    <label className="form-label small" htmlFor="add-day">
                      일차
                    </label>
                    <select id="add-day" className="form-select" value={day} onChange={(e) => setDay(e.target.value)}>
                      {Array.from({ length: days }, (_, i) => (
                        <option key={i + 1} value={i + 1}>
                          {i + 1}일차
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-6 d-flex align-items-end">
                    <button type="submit" className="btn btn-primary w-100">
                      담기
                    </button>
                  </div>
                </form>
              )}
              {added && (
                <div className="alert alert-success mt-3 mb-0">
                  일정에 담았습니다. <Link to={`/trips/${added}`}>일정 보기</Link>
                </div>
              )}
              {addError && <div className="alert alert-danger mt-3 mb-0">{addError}</div>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
