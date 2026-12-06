# 네온 대시 (NEON DASH)

두 개의 레인을 오가며 레이저 게이트를 피하고 코인을 모으는 **60초 원터치 아케이드 웹게임**입니다.
설치·회원가입 없이 브라우저에서 바로 플레이하며, Google AdSense 광고가 붙어 있습니다.

- 테스트 라이브: <https://andxocom-dot.github.io/neondash/>
- 저장소: <https://github.com/andxocom-dot/neondash>
- 운영: 앤드엑스오 (<https://andxo.com/>)

## 파일 구성

| 파일 | 설명 |
| --- | --- |
| `index.html` | 게임 본체(캔버스·HUD·오버레이) + 게임 소개/조작법/점수 규칙/광고·개인정보 안내 섹션 + AdSense 자동 광고 스크립트 |
| `privacy.html` | 한국어 개인정보처리방침 (AdSense 쿠키·맞춤형 광고, localStorage 기록, 호스팅 로그, 문의처) |
| `ads.txt` | 애드센스 퍼블리셔 인증 — `google.com, pub-7999144867236526, DIRECT, f08c47fec0942fa0` |
| `favicon.svg` | 브라우저 탭 아이콘 |
| `.nojekyll` | GitHub Pages에서 Jekyll 처리를 건너뛰도록 하는 빈 파일 |

## 게임 규칙 (요약)

- 한 판 **60초**. **15초마다** 속도가 한 단계 올라갑니다(최대 4단계).
- 모바일은 화면 탭, PC는 `Space` 또는 클릭으로 두 레인을 오갑니다. `Esc`는 일시정지/재개.
- 코인 **10점 × 콤보 배수**(3초 안에 연속 획득, 3개마다 배수 상승, 최대 x5), 게이트 통과 +5점, 아슬아슬 회피 +8점, **60초 완주 +100점**.
- 최고점수·플레이 횟수·최고 콤보는 브라우저 `localStorage`(`best_score`, `total_plays`, `best_combo`, `sound_on`)에만 저장됩니다.

## 로컬에서 보기

정적 파일만으로 동작합니다. `index.html`을 브라우저로 열거나,

```bash
python3 -m http.server 8000
# http://localhost:8000
```

## GitHub Pages 배포

저장소 **Settings → Pages → Build and deployment**

- Source: `Deploy from a branch`
- Branch: `main` / **`/` (root)** → Save

1~2분 뒤 <https://andxocom-dot.github.io/neondash/> 에 배포됩니다.
`https://andxocom-dot.github.io/neondash/ads.txt`, `/privacy.html` 도 함께 서빙됩니다.

## 실제 애드센스 노출: Cloudflare Pages + `andxo.com` 서브도메인

`*.github.io` 임시 주소는 애드센스에 승인된 도메인이 아니어서, 자동 광고가 **빈 슬롯 또는 비노출**로 보이는 것이 정상입니다.
기존에 승인된 `andxo.com`(퍼블리셔 `ca-pub-7999144867236526`)의 서브도메인에 붙이면 바로 광고가 노출됩니다.

1. Cloudflare 대시보드 → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → 이 저장소 선택
2. 빌드 설정
   - Framework preset: **None**
   - Build command: *(비움)*
   - Build output directory: **`/`**
3. 배포 후 **Custom domains** → `neon.andxo.com` (또는 `game.andxo.com`) 추가
   - Cloudflare DNS에 CNAME이 자동 생성됩니다. (`andxo.com`이 같은 Cloudflare 계정에 있어야 합니다.)
4. 애드센스 콘솔 → **사이트**에 `neon.andxo.com` 추가 → 소유 확인
   - `https://neon.andxo.com/ads.txt` 가 HTTP 200으로 열려야 하며, 이 저장소의 `ads.txt`가 그 역할을 합니다.
   - 소유 확인은 ads.txt 또는 `<meta name="google-adsense-account">`(이미 `index.html`에 포함)로 통과할 수 있습니다.
5. 도메인을 옮긴 뒤 아래 값을 새 도메인으로 교체하세요.
   - `index.html` / `privacy.html`의 `rel="canonical"`
   - `index.html`의 `og:url`, JSON-LD `url`
6. 원한다면 GitHub Pages는 그대로 두거나(중복 콘텐츠 방지를 위해 `noindex`), 비활성화해도 됩니다.

### 애드센스 참고

- 자동 광고의 **앵커 광고**(화면 하단 고정)가 게임 조작을 가릴 수 있습니다. 방해가 되면 AdSense → **광고 → 자동 광고**에서 앵커 광고를 끄거나, 특정 영역을 제외하세요.
- 게임 페이지만 있는 사이트는 "콘텐츠 부족"으로 보일 수 있어, `index.html` 하단에 게임 소개·조작법·점수 규칙·개인정보처리방침 링크를 함께 두었습니다. 페이지를 추가할 때도 이 구성을 유지하는 편이 좋습니다.
- 광고 단위를 직접 배치하려면 `index.html`의 AdSense 스크립트 아래에 `<ins class="adsbygoogle">` 블록을 넣고 `(adsbygoogle = window.adsbygoogle || []).push({});`를 호출하면 됩니다.

## 문의

© 2026 앤드엑스오 · <andxo.com@gmail.com>
