# 네온 대시 (NEON DASH) — CrazyGames edition

3레인 하이스피드 네온 서킷을 달리는 **무한 아케이드 러너**입니다.
레이저 게이트를 피하고, 낮은 펄스 배리어는 **페이즈 대시**로 통과하며, 아슬아슬한 회피와 콤보로
오버드라이브를 충전해 무적 질주를 터뜨립니다. 섹터가 오를수록 속도·패턴·배경 팔레트가 바뀝니다.

- **CrazyGames SDK v3 내장**: 로딩/게임플레이 상태, 플랫폼 음소거 동기화, 데이터 저장,
  미드게임·리워드 광고(부활 / 코인 2배)를 안전한 래퍼로 호출합니다.
- **영어 기본 + 한국어 전환** (타이틀/격납고에서 EN·KO)
- **순수 정적 파일**: 빌드 없음. 외부 라이브러리·폰트·이미지·오디오 파일 0개(사운드는 WebAudio 합성).
- 용량: 패키지 **약 38 KiB** (zip) — CrazyGames 20MB 제한 대비 여유.

## 플레이 방법

| 동작 | 데스크탑 | 모바일 |
| --- | --- | --- |
| 레인 이동 | `A` `D` 또는 `←` `→` | 좌우 스와이프 / 화면 좌·우 탭 |
| 페이즈 대시 | `Space` `W` `↑` | 위로 스와이프 / DASH 버튼 |
| 일시정지 | `P` `Esc` | 상단 일시정지 버튼 |

- **게이트 / 더블 게이트**: 레인을 바꿔 피합니다. 대시 중에는 통과됩니다.
- **로우 펄스 배리어**: 대시로 뚫거나 레인을 바꿉니다. 대시 통과 시 보너스.
- **레인 빔**: 경고 표시 후 발사됩니다. 경고 중에 레인을 비웁니다.
- **스위퍼 드론**: 좌우로 움직이며 레인을 막습니다.
- **코인 / 니어미스**: 콤보 → 최대 **x8** 배수. 게이지가 차면 **오버드라이브**(무적·2배 점수)가
  자동 또는 대시 입력으로 발동합니다.
- **파워업**: Shield(충돌 1회 방어) · Magnet(코인 흡수) · Overdrive 충전.
- **격납고**: 코인으로 기체 5종 해금, 영구 업그레이드 3종(자석 지속·오버드라이브 충전·시작 실드).
- 점수·코인·해금·설정은 CrazyGames `SDK.data`(+`localStorage` 미러)에 저장됩니다.

## 파일 구성

| 파일 | 설명 |
| --- | --- |
| `index.html` | 게임 셸(캔버스·HUD·오버레이) — 상대경로만 사용, SDK 스크립트 1개 |
| `src/game.js` | 엔진: 2.5D 원근 트랙, 스포너, 충돌, 콤보/오버드라이브, 렌더링, 입력, UI |
| `src/sdk.js` | CrazyGames SDK v3 안전 래퍼(init·loading·gameplay·mute·data·ads, 모두 try/catch) |
| `src/audio.js` | WebAudio 프로시저럴 신스웨이브 BGM + SFX (오디오 파일 없음) |
| `src/i18n.js` | EN/KO 문자열과 전환 |
| `src/ships.js` | 기체 5종, 업그레이드 정의, 섹터별 팔레트 5종 |
| `src/store.js` | 프로필 저장/검증(최고점, 코인, 해금, 업그레이드, 언어, 사운드) |
| `src/styles.css` | 네온 글래스 UI, 반응형/세이프에어리어, 데스크탑 16:9 + 모바일 세로/가로 |
| `tools/build_dist.py` | 제출용 클린 빌드 + 검증(광고·외부링크·디버그 훅 제거) |
| `dist/neondash-crazygames.zip` | CrazyGames 업로드용 패키지 |
| `legacy/index-adsense.html` | 이전 애드센스 단일 페이지(참고용, 패키지 미포함) |
| `privacy.html`, `ads.txt` | 기존 애드센스 사이트용 문서(게임 패키지 미포함) |

## 로컬에서 실행

ES 모듈을 쓰므로 `file://` 대신 정적 서버로 엽니다.

```bash
python3 -m http.server 8000
# http://localhost:8000/  (SDK 없이도 광고 없이 정상 동작)
```

로컬/미리보기 환경에서는 CrazyGames SDK가 `local` 모드로 동작하므로 리워드 광고 버튼이
자동으로 숨겨집니다(정상 동작). `?debug` 쿼리를 붙이면 `window.__neondash`로 상태를 볼 수 있습니다.

## 패키지 만들기

```bash
python3 tools/build_dist.py
```

- `dist/neondash-crazygames.zip` 생성 (index.html이 zip 루트)
- 검사: AdSense/구글 광고 스크립트, 외부 링크, `andxo.com` 브랜딩, 앵커 태그,
  디버그 훅(`window.__neondash`) 포함 시 빌드 실패 → 업로드 전에 자동 차단

## CrazyGames 제출

`CRAZYGAMES.md`에 영문 메타데이터(Title/Tagline/Description/Controls/Tags)와
SDK 연동 체크리스트를 정리했습니다.

## GitHub Pages

`main` 브랜치 루트를 그대로 Pages로 서빙하면 `index.html`이 이 게임으로 노출됩니다
(`ads.txt`·`privacy.html`은 함께 서빙되지만 게임에는 영향이 없습니다).
애드센스 버전을 되살리려면 `legacy/index-adsense.html`을 참고하세요.

## 크레딧

© 2026 앤드엑스오 · Andxo Studio
