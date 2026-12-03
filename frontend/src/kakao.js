// 카카오 지도 SDK를 지도 화면이 처음 열릴 때 한 번만 불러온다 (키는 frontend/.env의 VITE_KAKAO_KEY)
let loading = null;

export function loadKakao() {
  if (loading) return loading;
  const key = import.meta.env.VITE_KAKAO_KEY;
  if (!key) {
    return Promise.reject(new Error("지도 키(VITE_KAKAO_KEY)가 없습니다."));
  }
  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `//dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&autoload=false&libraries=clusterer,services`; // services: 집 주소 → 좌표 (동선 지도)
    script.onload = () => window.kakao.maps.load(() => resolve(window.kakao));
    script.onerror = () => {
      loading = null; // 다음에 다시 시도할 수 있게 한다
      reject(new Error("지도를 불러오지 못했습니다. 지도 키와 등록한 주소를 확인하세요."));
    };
    document.head.appendChild(script);
  });
  return loading;
}
