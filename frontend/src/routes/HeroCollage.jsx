import { Link } from "react-router-dom";
import { typeName } from "../placeTypes.js";

// 첫 화면 오른쪽 그림: 장소 사진 세 장과, 그 세 곳을 하루에 도는 예시 일정 카드
// places는 사진이 있는 장소 최대 3곳. 아직 없으면 같은 크기의 빈 틀을 보여 화면이 흔들리지 않게 한다
export default function HeroCollage({ places }) {
  const slots = [0, 1, 2].map((i) => places[i]);

  return (
    <div className="collage">
      {slots.map((p, i) => (
        <figure key={p?.contentid ?? i} className={`collage-photo collage-photo-${i + 1}`}>
          {p ? (
            <Link to={`/places/${p.contentid}`} aria-label={p.title}>
              <img src={p.firstimage} alt="" />
              <figcaption>
                <span>{p.title}</span>
                <small>{typeName(p.contenttypeid)}</small>
              </figcaption>
            </Link>
          ) : (
            <div className="collage-empty"></div>
          )}
        </figure>
      ))}

      {places.length > 0 && (
        <div className="collage-plan" aria-hidden="true">
          <div className="collage-plan-head">
            <strong>1일차</strong>
            <span>예시 일정</span>
          </div>
          <ol>
            {places.map((p) => (
              <li key={p.contentid}>{p.title}</li>
            ))}
          </ol>
        </div>
      )}

      {places.length > 0 && <p className="collage-credit">사진 출처: 한국관광공사</p>}
    </div>
  );
}
