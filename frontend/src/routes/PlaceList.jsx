import { useEffect, useState } from "react";
import { api } from "../api.js";

export default function PlaceList() {
  const [places, setPlaces] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/places")
      .then(setPlaces)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div className="container py-4">
      <h1 className="h3 mb-4">
        <i className="bi bi-geo-alt-fill me-2"></i>경주 여행 도우미
      </h1>
      {error && <div className="alert alert-danger">{error}</div>}
      <div className="row g-3">
        {places.map((p) => (
          <div className="col-12 col-sm-6 col-lg-4" key={p.contentid}>
            <div className="card h-100">
              {p.firstimage && (
                <>
                  <img src={p.firstimage} alt={p.title} className="card-img-top" />
                  <div className="small text-muted px-3 pt-1">
                    사진 출처: 한국관광공사
                  </div>
                </>
              )}
              <div className="card-body">
                <h2 className="h6 card-title">{p.title}</h2>
                <p className="card-text small text-muted">{p.addr1}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
