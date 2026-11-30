import { distanceM } from "./geo.js";

// 이 곳 수까지는 모든 순서를 따져 정확한 최적을 구하고, 넘으면 근사한다 (7! = 5040가지)
export const EXACT_MAX = 8;

// 첫 장소는 그대로 두고(출발지) 나머지를 가장 짧게 도는 순서를 구한다. 돌아오지는 않는다.
// 거리는 dist(i, j)로 구한다 (기본은 직선거리). points: [{lat, lng}]
// → { order: 원래 번호의 새 순서, exact: 정확한 최적인지 }
export function bestOrder(points, dist = (i, j) => distanceM(points[i], points[j])) {
  const n = points.length;
  const identity = [...Array(n).keys()];
  if (n < 3) return { order: identity, exact: true };

  const d = points.map((_, i) => points.map((_, j) => dist(i, j)));
  const length = (order) => order.slice(1).reduce((s, i, k) => s + d[order[k]][i], 0);

  if (n <= EXACT_MAX) {
    let best = Infinity;
    let bestOrder = identity;
    const used = Array(n).fill(false);
    used[0] = true;
    const cur = [0];
    const dfs = (len) => {
      if (len >= best) return; // 이미 더 짧은 순서가 있으면 더 보지 않는다
      if (cur.length === n) {
        best = len;
        bestOrder = [...cur];
        return;
      }
      for (let i = 1; i < n; i++) {
        if (used[i]) continue;
        used[i] = true;
        cur.push(i);
        dfs(len + d[cur[cur.length - 2]][i]);
        cur.pop();
        used[i] = false;
      }
    };
    dfs(0);
    return { order: bestOrder, exact: true };
  }

  // 근사: 가장 가까운 곳 먼저 가기 → 두 구간을 뒤집어 짧아지면 바꾸기(2-opt)
  const order = [0];
  const left = new Set(identity.slice(1));
  while (left.size) {
    const last = order[order.length - 1];
    let next = -1;
    for (const i of left) if (next < 0 || d[last][i] < d[last][next]) next = i;
    order.push(next);
    left.delete(next);
  }
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const next = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (length(next) < length(order) - 1e-6) {
          order.splice(0, n, ...next);
          improved = true;
        }
      }
    }
  }
  return { order, exact: false };
}

// 순서(order)로 돌 때의 거리 합 (미터). dist는 bestOrder와 같다
export function pathLength(points, order, dist = (i, j) => distanceM(points[i], points[j])) {
  return order.slice(1).reduce((s, i, k) => s + dist(order[k], i), 0);
}
