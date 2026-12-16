"""하루 동선 순서 찾기 (순수 함수, DB · LLM과 상관없다).
프론트 `frontend/src/routeOrder.js`와 같은 생각이다: 8곳 이하는 모든 순서를 따져 최적을, 넘으면 근사한다.
프론트는 도로 거리, 여기는 직선거리다. 돌아오지 않는 길(끝이 열려 있다)이다.
"""
import math

EXACT_MAX = 8  # 이 곳 수까지는 정확한 최적 (8! = 40320가지, 가지치기하면 빠르다)


def distance_m(a, b):
    """두 (위도, 경도)의 직선거리(미터) — 하버사인"""
    r = 6371000
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def path_length(points, order):
    return sum(distance_m(points[a], points[b]) for a, b in zip(order, order[1:]))


def best_path(points, end=None):
    """points: [(위도, 경도)]. end가 있으면 그 번호를 마지막으로 고정한다. 출발은 어디든 된다.
    → (번호 순서, 정확한 최적인지)"""
    n = len(points)
    if n <= 2:
        order = list(range(n))
        if end is not None and n == 2 and end == 0:
            order = [1, 0]
        return order, True
    d = [[distance_m(points[i], points[j]) for j in range(n)] for i in range(n)]
    return (exact_path(d, end), True) if n <= EXACT_MAX else (approx_path(d, end), False)


def exact_path(d, end):
    n = len(d)
    best = [math.inf, list(range(n))]
    used = [False] * n
    cur = []

    def dfs(length):
        if length >= best[0]:  # 이미 더 짧은 순서가 있으면 더 보지 않는다
            return
        if len(cur) == n:
            best[0], best[1] = length, list(cur)
            return
        for i in range(n):
            if used[i]:
                continue
            if i == end and len(cur) < n - 1:  # 고정한 끝 장소는 맨 마지막에만 온다
                continue
            used[i] = True
            cur.append(i)
            dfs(length + (d[cur[-2]][i] if len(cur) > 1 else 0))
            cur.pop()
            used[i] = False

    dfs(0)
    return best[1]


def approx_path(d, end):
    """가까운 곳 먼저 가기(모든 출발점에서) → 두 구간 뒤집기(2-opt). 가장 짧은 것을 고른다"""
    n = len(d)

    def length(order):
        return sum(d[a][b] for a, b in zip(order, order[1:]))

    best = None
    for start in range(n):
        if start == end:
            continue
        order = [start]
        left = set(range(n)) - {start}
        if end is not None:
            left.discard(end)
        while left:
            last = order[-1]
            nxt = min(left, key=lambda i: d[last][i])
            order.append(nxt)
            left.remove(nxt)
        if end is not None:
            order.append(end)
        # 끝이 고정이면 맨 뒤는 움직이지 않는다
        movable = n - 1 if end is not None else n
        improved = True
        while improved:
            improved = False
            for i in range(0, movable - 1):  # 출발도 자유라 앞쪽 구간도 뒤집어 본다
                for j in range(i + 1, movable):
                    nxt = order[:i] + order[i:j + 1][::-1] + order[j + 1:]
                    if length(nxt) < length(order) - 1e-6:
                        order = nxt
                        improved = True
        if best is None or length(order) < length(best):
            best = order
    return best
