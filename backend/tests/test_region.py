# GET /api/places 지역 필터(region · sigungu) 테스트 — spec/region-filter.md "확인할 것"
# 경주(시도 47 · 시군구 130) 638곳에 기댄다. 다른 지역은 DB에 있든 없든 상관없다.

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def get(**params):
    return client.get('/api/places', params=params)


def test_시도로_거르면_경주_638곳():
    data = get(region='47').json()
    assert data['total'] == 638


def test_시군구까지_거르면_경주시_638곳():
    assert get(region='47', sigungu='130').json()['total'] == 638


def test_없는_시군구는_빈_결과():
    res = get(region='47', sigungu='999')
    assert res.status_code == 200
    assert res.json()['total'] == 0
    assert res.json()['items'] == []


def test_없는_시도는_빈_결과():
    res = get(region='99')
    assert res.status_code == 200
    assert res.json()['total'] == 0


def test_시도_없이_시군구만_주면_400():
    res = get(sigungu='130')
    assert res.status_code == 400
    assert res.json()['detail'] == '시군구를 고르려면 시도도 골라야 합니다.'


def test_빈_값과_공백은_거르지_않는다():
    everything = get().json()['total']
    assert get(region='').json()['total'] == everything
    assert get(region='   ').json()['total'] == everything
    assert get(region=' 47 ').json()['total'] == 638


def test_제목_종류와_함께_쓰면_모두_맞는_것만():
    data = get(region='47', contenttypeid='39').json()
    assert data['total'] == 214
    assert get(region='99', contenttypeid='39').json()['total'] == 0
    both = get(region='47', title='불국사').json()
    assert 1 <= both['total'] <= 20
    assert all('불국사' in p['title'] for p in both['items'])


def test_응답에_지역_코드는_넣지_않는다():
    item = get(region='47').json()['items'][0]
    assert 'lDongRegnCd' not in item and 'lDongSignguCd' not in item
