import { useState } from "react";
import { Link } from "react-router-dom";
import { useFavorites } from "../favorites.jsx";
import { TYPE_COLORS, typeName } from "../placeTypes.js";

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
      <article>
        {/* 사진이 없어도 같은 크기의 기본 이미지를 보인다. 출처 줄 자리도 남겨 높이를 맞춘다 */}
        <div className="place-photo">
          <Link to={`/places/${p.contentid}`} tabIndex={-1} aria-hidden="true">
            <img
              src={p.firstimage || NO_IMAGE}
              alt=""
              loading="lazy"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith(NO_IMAGE)) e.currentTarget.src = NO_IMAGE;
              }}
            />
          </Link>
          <span className="type-sticker" style={{ "--c": TYPE_COLORS[p.contenttypeid] }}>
            <i></i>
            {typeName(p.contenttypeid)}
          </span>
          <button
            type="button"
            className="heart-btn"
            aria-label={favorited ? "찜 취소" : "찜하기"}
            aria-pressed={favorited}
            disabled={!loaded}
            onClick={onHeart}
          >
            <i className={favorited ? "bi bi-heart-fill" : "bi bi-heart"}></i>
          </button>
        </div>
        <h2 className="place-title">
          <Link to={`/places/${p.contentid}`}>{p.title}</Link>
        </h2>
        <p className="place-addr">{p.addr1}</p>
        <p className="place-credit">{p.firstimage && "사진 출처: 한국관광공사"}</p>
        {heartError && <div className="small text-danger">{heartError}</div>}
      </article>
    </div>
  );
}
