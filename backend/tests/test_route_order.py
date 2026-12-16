# 하루 동선 순서 찾기 (ai/route_order.py, 순수 함수) — DB · LLM을 쓰지 않는다
import itertools
import random

from ai.route_order import EXACT_MAX, best_path, distance_m, path_length

# 경주 안 네 곳 (위도, 경도): 남서쪽 끝에서 북동쪽 끝으로 가며 일직선에 가깝다
A, B, C, D = (35.80, 129.20), (35.82, 129.22), (35.84, 129.24), (35.86, 129.26)


def brute_force(points, end=None):
    best = None
    for order in itertools.permutations(range(len(points))):
        if end is not None and order[-1] != end:
            continue
        length = path_length(points, order)
        if best is None or length < best:
            best = length
    return best


def test_두_점_사이_직선거리는_하버사인이다():
    assert distance_m(A, A) == 0
    assert 2700 < distance_m(A, B) < 3000  # 위도 0.02도 + 경도 0.02도 ≈ 2.9km


def test_섞인_순서를_가까운_순서로_바로잡는다():
    points = [B, D, A, C]  # 일직선 위의 점을 뒤섞어 줬다
    order, exact = best_path(points)
    assert exact
    assert order in ([2, 0, 3, 1], [1, 3, 0, 2])  # A→B→C→D 또는 거꾸로
    assert path_length(points, order) < path_length(points, [0, 1, 2, 3])


def test_끝_장소를_고정하면_맨_마지막에_온다():
    points = [A, B, C, D]
    order, _ = best_path(points, end=0)  # A(맨 끝)를 마지막으로
    assert order[-1] == 0
    assert order == [3, 2, 1, 0]


def test_장소가_0_1_2개면_그대로():
    assert best_path([]) == ([], True)
    assert best_path([A]) == ([0], True)
    assert best_path([A, B]) == ([0, 1], True)
    assert best_path([A, B], end=0) == ([1, 0], True)  # 끝 고정이면 순서를 뒤집는다


def test_8곳_이하는_모든_순서를_따진_최적과_같다():
    random.seed(1)
    for n in (3, 5, 7):
        points = [(35.7 + random.random() * 0.3, 129.0 + random.random() * 0.4) for _ in range(n)]
        order, exact = best_path(points)
        assert exact and sorted(order) == list(range(n))
        assert abs(path_length(points, order) - brute_force(points)) < 1e-6
        end = n - 1
        order, _ = best_path(points, end=end)
        assert order[-1] == end
        assert abs(path_length(points, order) - brute_force(points, end=end)) < 1e-6


def test_9곳_이상은_근사해도_처음_순서보다_길지_않고_끝이_고정된다():
    random.seed(2)
    n = EXACT_MAX + 3
    points = [(35.7 + random.random() * 0.3, 129.0 + random.random() * 0.4) for _ in range(n)]
    order, exact = best_path(points)
    assert not exact and sorted(order) == list(range(n))
    assert path_length(points, order) <= path_length(points, list(range(n)))
    order, _ = best_path(points, end=4)
    assert sorted(order) == list(range(n)) and order[-1] == 4
