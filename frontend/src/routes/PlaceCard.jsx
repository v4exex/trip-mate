import { useState } from "react";
import { Link } from "react-router-dom";
import { useFavorites } from "../favorites.jsx";

const NO_IMAGE = "/no-image.svg"; // frontend/public

// 장소 목록 · 찜 목록이 함께 쓰는 카드. 사진 · 제목을 누르면 상세로 간다. 하트로 찜한다
export default function PlaceCard({ place: p }) {
  const { isFavorite, toggle, loaded } = useFavorites();
  const [heartError, setHeartError] = useState("");
  const favorited = isFavorite(p.contentid);

  function onHeart() {
    setHeartError("");
    toggle(p).catch((e) => setHeartError(e.message));
  }

  return (
    <div className="col-12 col-sm-6 col-lg-4">
      <div className="card h-100">
        {/* 사진이 없어도 같은 크기의 기본 이미지를 보인다. 출처 줄 자리도 남겨 높이를 맞춘다 */}
        <Link to={`/places/${p.contentid}`}>
          <img
            src={p.firstimage || NO_IMAGE}
            alt={p.title}
            className="card-img-top"
            style={{ aspectRatio: "4 / 3", objectFit: "cover" }}
            onError={(e) => {
              if (!e.currentTarget.src.endsWith(NO_IMAGE)) e.currentTarget.src = NO_IMAGE;
            }}
          />
        </Link>
        <div className="small text-muted px-3 pt-1" style={{ minHeight: "1.5em" }}>
          {p.firstimage && "사진 출처: 한국관광공사"}
        </div>
        <div className="card-body">
          <div className="d-flex justify-content-between align-items-start gap-2">
            <h2 className="h6 card-title">
              <Link
                className="text-decoration-none text-reset"
                to={`/places/${p.contentid}`}
              >
                {p.title}
              </Link>
            </h2>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger flex-shrink-0"
              aria-label={favorited ? "찜 취소" : "찜하기"}
              aria-pressed={favorited}
              disabled={!loaded}
              onClick={onHeart}
            >
              <i className={favorited ? "bi bi-heart-fill" : "bi bi-heart"}></i>
            </button>
          </div>
          <p className="card-text small text-muted">{p.addr1}</p>
          {heartError && <div className="small text-danger">{heartError}</div>}
        </div>
      </div>
    </div>
  );
}
