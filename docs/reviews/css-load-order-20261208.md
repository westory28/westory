# 공용 화면 CSS 중복 제거: 접속 순서에 따라 화면이 달라지던 문제 (2026-12-08)

기준 커밋 `73b1d44b`. 앞선 기록: `docs/reviews/tailwind-build-css-20261207.md`의 "이번 변경과 무관하게 남아 있는 것".

## 원인

- Vite는 CSS의 `@import`를 가져오는 CSS마다 그대로 복사한다. `portalPage.css`는 `src/assets/index.css`가 가져와 진입 CSS에 들어가는데, `historyDictionary.css`·`portalSubNavigation.css`가 다시 `@import`했고 컴포넌트 10곳이 직접 import했다. `teacherSettings.css`는 `portalSubNavigation.css`를 `@import`했다.
- 그 결과 수정 전 빌드에는 같은 규칙이 여러 파일에 있었다.
  - `portalPage.css` 17개 규칙: `main-*.css`, `portalPage-*.css`, `teacherSettings-*.css`, `HistoryDictionaryCatalogBrowser-*.css`
  - `portalSubNavigation.css` 80개 규칙: `main-*.css`, `teacherSettings-*.css`
- 화면별 CSS는 그 화면을 처음 열 때 `<head>` 끝에 붙는다. 사본이 나중에 붙으면 같은 우선순위의 `ws-*` 규칙이 먼저 붙은 화면 CSS와 Tailwind 유틸리티를 다시 이긴다. 같은 화면이 "화면 CSS가 이긴 상태"와 "사본이 이긴 상태" 두 가지로 보였다.
- 사본이 붙는 경로
  - 교사: 설정·수업 자료·평가 관리·위스 관리(`teacherSettings-*.css`), 정기시험·생각모아·공부의 神문고·위플레이 관리·설정(`portalPage-*.css`, 그 화면 CSS 목록의 맨 끝), 역사 사전(`HistoryDictionaryCatalogBrowser-*.css`)
  - 학생: `/student/*` 화면에서 첫 그리기 직후 학습 도구가 `HistoryDictionaryCatalogBrowser-*.css`를 붙였다. 그래서 진입 CSS에 든 Tailwind 유틸리티는 학생 포털에서 늘 `ws-*`에 졌다. 위플레이 메뉴에 마우스를 올리거나 생각모아·공부의 神문고·위플레이를 열면 `portalPage-*.css`가 한 번 더 붙었다.

## 바꾼 것

- `portalPage.css`는 `src/assets/index.css`의 `@import` 하나만 남겼다. `historyDictionary.css`·`portalSubNavigation.css`의 `@import`와 컴포넌트 10곳의 import를 지웠다.
- `teacherSettings.css`의 `@import "portalSubNavigation.css"`를 지웠다. 이 파일은 `PortalSubNavigation.tsx`·`PortalWorkspace.tsx`가 import해 진입 CSS에 이미 있다.
- 수정 후 빌드: `portalPage-*.css` 파일이 없어졌고, `main-LHDY9EEg.css`는 수정 전과 바이트까지 같다. `teacherSettings-*.css`·`HistoryDictionaryCatalogBrowser-*.css`에서는 사본만 빠졌다.
- 지운 import로만 공용 CSS를 받던 검사용 고정 화면 4개(`verify-avatar-settings-browser`, `verify-layout-navigation-browser`, `verify-teacher-tree-navigation-browser`, `verify-weplay-title-browser`)에는 `portalPage.css` import를 직접 적었다.

## 자리별 판단

수정 후에는 화면을 열 때 따로 받는 화면 CSS와 Tailwind 유틸리티가 항상 `ws-*` 공용 값을 이긴다. 두 상태의 값이 다른 자리마다 어느 쪽이 의도인지 정하고, 공용 값이 의도인 자리는 소스에 고정했다.

진입 CSS 안의 순서는 다르다. `src/main.tsx`가 `App`을 `index.css`보다 먼저 가져오므로 `teacherLayout.css`·`studentLayout.css`·`portalSubNavigation.css`는 `portalPage.css`보다 앞에 놓이고, 같은 우선순위에서는 `ws-*`가 이긴다(예: `MyPage.tsx:1109`의 폭은 `.ws-page--reading`의 1152px). 이 순서는 수정 전후가 같다.

판단 기준(위에서부터 적용)

1. 운영에서 한쪽 값만 보였으면 그 값을 지킨다.
2. `DESIGN.md`가 그 요소의 값을 정했으면 그 값을 따른다. 화면별 계약과 "문서로 정한 예외"가 먼저이고, 없으면 "전 메뉴 공통 표준"(페이지 제목 28px/800/1.25에 화면별 크기를 덧붙이지 않는다, 보기 전환 탭 16px·비활성 500·활성 700·48px)이다.
3. 문서에 값이 없으면 그 요소를 위해 쓴 화면 규칙을 따른다(전용 클래스의 간격·정렬·배치).
4. 화면 안의 모든 버튼에 거는 범용 규칙(`font: inherit`, 높이 44px, 테두리, 글자색)이 공용 탭을 덮은 자리는 공용 탭 모양을 따른다. 같은 파일들의 탭 전용 규칙이 밑줄·배경·회색 글자를 되돌려 적고 있어, 범용 규칙이 탭에 닿은 것은 의도가 아니라고 본다.

독립 검토에서 처음 판단(제목과 탭을 화면 값으로 둠)이 문서 표준과 어긋난다는 지적을 받아 2·4번을 적용해 다시 정했다.

### 공용 값으로 고정한 자리 (소스 수정)

| 자리 | 고정한 값 | 화면 CSS가 이겼을 때 | 근거 |
| --- | --- | --- | --- |
| 학생 답안 기록 제목 `History.tsx:168·180`의 `mb-6` | 아래 16px | 24px | 기준 1. 학생 포털에서는 늘 16px이었다 |
| 학생 평가 제목 `QuizIndex.tsx:351`의 `mb-5` | 아래 16px | 20px | 기준 1 |
| 학생 점수 필터 `ScoreDashboard.tsx:662`의 `mb-6` | 아래 16px | 24px | 기준 1 |
| 교사 역사 사전 보기 탭 `ManageHistoryDictionary.tsx:1139`의 `mt-4` | 위 0 | 16px | 기준 1. 이 화면이 사본을 직접 실어 늘 0이었다 |
| 개발자 일지 제목 `DeveloperLog.tsx:1483`의 `mb-5` | 아래 16px | 20px | 두 포털 모두 두 값을 봤다(주소로 바로 열면 20px, 사본이 붙은 화면을 거쳐 오면 16px). `DESIGN.md`의 구역 간격(16/24px)에 맞는 16px로 정했다 |
| 정기시험 화면 제목 `WrittenExamAnalysis.tsx:353` | 28px | 20px | 기준 2. 20px 규칙은 보고서 소제목용 범용 `h2` 규칙이다 |
| 교사 위스 상점·주문 제목 `PointProductsTab.tsx:186`, `PointRequestsTab.tsx:305` | 28px | 24px(767px 이하 20px) | 기준 2. 예외 목록에 없다. 11/25에 같은 메뉴의 위스피 제목 24px 규칙을 지워 28px로 맞췄고(`d0d6ef51`), 같은 화면의 다른 탭 제목은 28px이다 |
| 학생 주문 내역 제목 `StudentPointOrdersTab.tsx:38` | 28px, 줄 높이 1.25 | 767px 이하 24px, 줄 높이 1.3 | 기준 2 |
| 지도 과목·보기 탭 `HistoryAtlas.tsx:2394`, `HistoryMaps.tsx:83` | 비활성 굵기 500 | 400 | 기준 2·4. `.history-atlas button { font: inherit }` |
| 공부의 神문고 보기 탭 `GongsinmoongoWorkspace.tsx:866` | 비활성 굵기 500 | 400 | 기준 2·4. `.gsm-workspace :is(button, …) { font: inherit }` |
| 학생 위스피 메뉴 탭 `WisStocks.tsx:157` | 높이 48px, 좌우 16px(639px 이하 12px), 비활성 회색·500, 포커스 테두리 안쪽 | 44px, 12px, 본문색·400, 바깥 테두리 | 기준 2·4. `DESIGN.md`가 "공통 밑줄 탭"으로 적었고, 화면 규칙은 패널 버튼용이다 |
| 위스피 봉 단위 탭 `WisStockPriceChart.tsx:315` | 비활성 회색·500, 포커스 테두리 안쪽 | 본문색·400, 바깥 테두리 | 기준 4. 전용 규칙이 정한 44px·14px·2px 밑줄은 그대로다 |
| 전광판 수익률 기간 탭 `WisStockInvestmentBoard.tsx:772` | 비활성 500, 올리면 파랑, 포커스 테두리 안쪽 | 400, 올려도 회색, 바깥 테두리 | 기준 4. 전용 규칙이 정한 44px·좌우 12px·회색은 그대로다 |
| 평가 분석 상세 탭 `QuizClassAnalysis.tsx:1451` | 높이 48px, 비활성 500, 줄 높이 1.5, 포커스 테두리 안쪽 | 44px, 400, 1.6, 바깥 테두리 | 기준 2·4. 전용 규칙(32px)은 어느 상태에서도 적용되지 않았다 |
| 학생 역사 사전 보기 탭 `StudentHistoryDictionaryWorkspace.tsx:396` | 포커스 테두리 안쪽(-3px), 공용 테두리 색 | 바깥 2px, 진한 파랑 | 기준 4. `.history-dictionary-workspace :is(button, …):focus-visible` |
| 학생 주문 상태 탭 `StudentPointOrdersTab.tsx:52` | 포커스 테두리 안쪽(-3px) | 바깥 3px | 기준 4. `.wis-shop :is(button, …):focus-visible` |
| 교사 사이트맵 대상 탭 `SettingsInterface.tsx:638` | 포커스 테두리 -3px | -2px | 기준 4. `.teacher-sitemap :is(button, input):focus-visible` |
| 교사 위스피 메뉴 탭 `TeacherWisStocks.tsx:619` | 포커스 테두리 안쪽(-3px) | 바깥 2px | 기준 4. `.wis-stocks :is(button, …):focus-visible` |
| 아바타 가격 메뉴 탭 `SettingsAvatarPricing.tsx:638` | 포커스 테두리 안쪽(-3px), 공용 테두리 색 | 바깥 2px, 진한 파랑 | 기준 4. `.avatar-pricing :is(button, …):focus-visible` |

탭의 포커스 테두리를 안쪽으로 둔 이유: 탭 줄은 가로 스크롤 영역이라 바깥 테두리는 위아래가 잘린다. 공용 탭이 안쪽 테두리를 쓰는 이유와 같다.

### 화면 CSS 값으로 둔 자리 (소스 수정 없음)

수정 후 빌드에 공용 CSS 사본을 맨 뒤에 한 번 더 붙여 비교했을 때 남는 차이 전부다. 비교 범위는 아래 "전수 비교"에 적었다.

| 자리 | 수정 후 값 | 사본이 이겼을 때 | 근거 |
| --- | --- | --- | --- |
| 지도 탭 줄 | 탭 아래 12px, 639px 이하 탭이 폭을 나눠 가짐 | 16px, 글자 폭 | `DESIGN.md` "탭·필터·지도 사이 12px", 전용 규칙 |
| 공부의 神문고 제목 줄 | 제목 아래 8px, 1279px 이하 제목 24px | 16px, 28px | `DESIGN.md` 예외(대화 높이를 위한 축소 제목·여백) |
| 주막·덩기덕 대기 화면 제목 `JumakGameEntry.tsx:16`, `RhythmGameEntry.tsx:89` | 제목 24px, 간격 8·16px | 28px, 12px | `DESIGN.md` 예외(위플레이 게임별 대기 화면) |
| 교사 위스 상점·주문 제목 줄 | 간격 16px, 아래 24px, 767px 이하 위 정렬 | 12px, 16px, 가운데 정렬 | 전용 규칙 |
| 학생 위스 상점·주문 제목 줄 | 아래 구분선, 안쪽 여백 8·24px(767px 이하 16px), 간격 24px | 구분선·여백 없음, 12px | 전용 규칙 |
| 학생 위스피 제목 줄 | 간격 8·16px | 12px | 전용 규칙 |
| 정기시험 분석 유형 탭, 점수 업로드 방식 탭 | 탭 아래 여백 0, 639px 이하 간격 8px | 16px, 4px | 도구 줄 안에 놓으려고 쓴 전용 규칙 |
| 아바타 가격 필터 | 아래 12px | 16px | 전용 규칙 |
| 생각모아 교사 필터 | 가운데 정렬, 아래 8px, 인쇄할 때 숨김 | 아래 정렬, 16px, 인쇄에 나옴 | 전용 규칙 |
| 역사 사전 검색 줄 | 격자 배치 | 한 줄 flex | 전용 규칙 |
| 교사 학생 명단 필터 묶음 `StudentList.tsx:701` | 가운데 정렬 | 오른쪽 정렬 | 세로로 쌓이는 묶음이라 보이는 차이가 없다 |

`portalSubNavigation.css` 사본(`teacherSettings-*.css`에 들어 있었고 교사 포털에서만 받았다)이 빠지면서 교사 화면에서 화면 값으로 정해진 자리는 넷이다.

| 자리 | 수정 후 값 | 사본이 이겼을 때 |
| --- | --- | --- |
| 공부의 神문고 본문 여백 | 위아래 8px(601~1023px는 12px), 좌우 12~24px | 위아래 24~32px, 좌우 16~32px(하위 탐색의 기본 본문 여백) |
| 공부의 神문고 질문 목록 높이(1024px 이상) | 제한 없음(목록 안에서 스크롤) | 화면 높이로 제한 |
| 공부의 神문고에서 펼친 질문 목록 아래 여백(767px 이하) | 0 | 8px |
| 정기시험 하위 메뉴의 제목 `정기시험` | 숨김 | 보임 |

모두 그 화면을 위해 쓴 규칙이다. 두 화면은 `teacherSettings-*.css`를 스스로 받지 않으므로 주소로 바로 열었을 때는 전부터 이 값이었다. 사본이 이긴 모습은 이 화면을 먼저 열고 설정·수업 자료·평가 관리·위스 관리 가운데 하나를 처음 연 뒤 돌아왔을 때만 보였다.

처음 기록에 있던 "지도 화면 여백, 지도 바닥글 위 24px"는 뺐다. 검사 탐침이 실제에 없는 클래스 조합(`teacher-sub-workspace--tabs history-atlas-page`)을 써서 나온 차이였고, 실제 구조(`main.history-atlas-page`)에 승격 전 운영 파일을 붙여 보면 두 상태가 같다. 탐침도 실제 구조로 고쳤다.

지도·공부의 神문고의 탭 포커스 테두리는 두 상태에서 같았다(화면 규칙의 우선순위가 더 높다). 과목 탭·차트 탭·위스피 메뉴 탭은 비활성화되지 않는다.

### 전수 비교

손으로 고른 탐침만으로는 빠진 자리가 있을 수 있어(실제로 포커스 테두리 다섯 곳이 빠져 있었다), 소스에서 공용 클래스가 붙은 요소를 모두 찾아 비교했다.

- 대상: `ws-page`, `ws-page--reading`, `ws-page-header`, `ws-page-tabs`, `ws-filter-bar`, `ws-flat-section`, `ws-surface`가 붙은 JSX 요소 147곳.
- 탐침 426개(요소 약 3만 5천 개): 요소마다 소스에서 따라갈 수 있는 상위 요소의 클래스 사슬(레이아웃의 `teacher-layout`/`student-layout` 포함)과 하위 요소를 그대로 옮겼다. 하위 요소에는 다른 파일이 `PortalSubNavigation`에 넘기는 하위 메뉴 탭 버튼과 `Link`도 넣었다. `className`이 삼항식으로 갈리는 자리는 분기별로 나눴고, 탭·버튼은 활성·비활성·비활성화 사본을 따로 두었다.
- 비교: 1280·1100·700·390px에서 평상시·마우스 올림·키보드 포커스 상태의 계산값 전체(폭·높이 포함)와 배치 뒤 값을 "수정 후 빌드"와 "사본을 맨 뒤에 붙인 상태"로 비교했다.
- 결과: 차이가 난 자리는 위 두 표의 자리와 포커스 테두리 다섯 곳(고정함)뿐이다. 세 곳은 이 비교가 찾았다. 교사 위스피·아바타 가격의 하위 메뉴 탭 두 곳은 독립 검토가 찾았는데, 처음 탐침이 상위 사슬 14개까지만 만들고 다른 파일이 넘긴 자식을 빼먹어 놓친 자리다. 탐침을 고쳐 다시 돌린 결과 21곳이 남았고, 모두 "화면 CSS 값으로 둔 자리"이거나 그 값에서 따라 나온 하위 요소의 배치 값, 또는 아래의 실제로 없는 조합이다.
- 실제로 없는 조합으로 확인해 뺀 것: 세로 목차(공부의 神문고 질문함, 수업 목차)의 버튼을 탭 줄 안에 놓은 조합, 정기시험 하위 메뉴 버튼을 위스피·아바타 가격 화면 안에 놓은 조합, 업로드 방식 탭 안에 분석 화면을 넣은 조합. 소스 모델이 `PortalSubNavigation`에 자식을 넘기는 호출자를 다 가르지 못해 생긴다. 실제 조합(위스피·아바타 가격의 `teacher-settings-section` 버튼, 정기시험 화면 안의 하위 메뉴 버튼)에서는 평상시·마우스 올림·포커스 모두 차이가 없다.
- 하위 탐색 CSS 사본 쪽도 같은 방식으로 비교했다. `portalSubNavigation.css`가 이름 붙인 클래스가 붙은 요소 67곳, 탐침 1,338개를 1280·1100·900·390px에서 "수정 후 빌드"와 "하위 탐색 CSS를 맨 뒤에 한 번 더 붙인 상태"로 비교했다(계산값 전체, 평상시·마우스 올림·포커스). 소스 모델이 탭 변형과 세로 목차 변형을 한 요소에 합치고 `PortalWorkspace`의 루트 요소를 따라가지 못해, 세로 목차 변형 탐침 131개와 화면별 작업 영역 루트 18종을 따로 만들어 한 번 더 비교했고, 공부의 神문고·지도는 실제 구조에 승격 전 운영 파일(`teacherSettings-Dr2cHXcT.css`)을 직접 붙여 확인했다. 실제 조합에서 차이가 난 자리는 위 표의 넷뿐이다.
- 한계: 삼항식이 아닌 조건부 클래스(`is-open` 등)는 함께 붙은 것으로 보았다. 하위 탐색 쪽 비교는 `TeacherSubNavigation`을 거치는 화면(평가 관리·수업 자료·설정)의 상위 사슬을 모델이 잇지 못해 작업 영역 루트 탐침으로 대신했다. 어디에서도 import하지 않는 `WisShopNavigation.tsx`, `SettingsGongsinmoongo.tsx`와 그 하위 컴포넌트는 빌드에 없어 대상이 아니다.

### 이전에 보이던 모습과 달라지는 자리

속성 하나하나는 전에도 보이던 값이다. 다만 아래 화면은 "새로고침 직후"나 "다른 화면을 거친 뒤" 가운데 한쪽 모습과 달라지고, 지도·위스피·위스 상점은 두 모습의 값이 섞인 조합이 된다.

새로고침 직후와 달라지는 자리

- 교사 정기시험: 분석 유형 탭 아래 여백 16px → 0, 639px 이하 업로드 방식 탭 간격 4px → 8px
- 교사 위스 관리의 상점·주문 탭: 제목 줄 간격 12px → 16px, 아래 16px → 24px (제목 28px는 그대로)
- 공부의 神문고(두 포털): 제목 아래 16px → 8px, 1279px 이하 제목 28px → 24px
- 교사 생각모아 필터: 아래 정렬·16px → 가운데 정렬·8px
- 주막·덩기덕 대기 화면 제목: 28px → 24px
- 아바타 가격 필터: 아래 16px → 12px
- 개발자 일지 제목: 아래 20px → 16px
- 교사 지도: 비활성 탭 굵기 400 → 500
- 교사 위스피: 봉 단위 탭 비활성 글자 본문색·400 → 회색·500, 전광판 기간 탭 400 → 500·올리면 파랑
- 학생이 첫 화면으로 연 경우: 지도 탭 아래 16px → 12px, 위스 상점 제목 줄에 구분선·여백, 위스피 제목 줄 간격 12px → 8·16px

다른 화면을 거친 뒤의 모습과 달라지는 자리

- 교사 위스 상점·주문 제목: 24px → 28px(767px 이하 20px → 28px)
- 교사 평가 분석 상세 탭: 44px·400 → 48px·500
- 교사 정기시험 제목: 20px → 28px
- 지도·공부의 神문고 비활성 탭: 400 → 500
- 학생 위스피 메뉴 탭: 44px·좌우 12px·본문색 400 → 48px·16px·회색 500
- 학생 주문 내역 제목: 767px 이하 24px → 28px
- 교사 공부의 神문고 본문 여백·질문 목록 높이, 정기시험 하위 메뉴 제목: 이 화면을 연 뒤 설정·수업 자료·평가 관리·위스 관리를 처음 열고 돌아왔을 때의 모습(여백 24~32px, 목록 높이 제한, 제목 보임)이 없어지고 바로 열었을 때의 모습으로 고정된다

키보드 포커스 테두리(학생 역사 사전 보기 탭, 학생 주문 상태 탭, 교사 사이트맵 대상 탭, 교사 위스피 메뉴 탭, 아바타 가격 메뉴 탭): 바깥 테두리로 보이던 경우가 안쪽 테두리로 바뀐다. 다섯 곳 모두 접속 순서에 따라 두 모습이 다 보이던 자리다.

## 검증

- `npm run build` 통과(빌드 전 검사 전체 포함), `npm run verify:tailwind-build` 통과, `npm run verify:portal-design` 통과.
- 새 검사 `scripts/verify-css-load-order.mjs`
  - 소스(빌드 전 검사에 연결): 빌드에 들어가는 CSS 168개가 한 번씩만 포함되는지 본다. `@import`로 포함된 CSS를 다른 곳에서 또 가져오면 실패한다. 주석 안의 import와 `?inline`·`?raw`·`?url` import는 세지 않는다. `./` 없이 적은 `@import "portalPage.css"`, `/src/…` 경로, 대문자 `@IMPORT`, `vite.config.ts`의 `@/…` 별칭도 잡는다. 다른 호스트의 CSS(`//host/…`, `https://…`)는 세지 않고, CSS를 `import.meta.glob`으로 가져오면 따라갈 수 없으므로 실패로 알린다(독립 검토 지적으로 보완, 임시 파일로 확인).
  - `--dist`(수동): 빌드 결과 CSS 사이에 같은 규칙이 4개 이상 겹치면 실패한다. `portalPage.css`·`portalSubNavigation.css` 규칙은 진입 CSS에만 있어야 한다.
  - `--browser`(수동): 고정 화면 8개와 충돌 자리를 실제 구조대로 옮긴 탐침 화면을 1280px·390px에서 연다. 빌드된 CSS를 여섯 가지 방문 순서(경로표 순서, 역순, 고정 시드 섞기 4개)로 붙이고 모든 요소와 `::before`·`::after`의 계산된 스타일 전체를 비교한다. 이 비교는 순서에 따라 달라지지 않는지를 보는 것이고, 운영과 같은 모습인지를 보는 것은 아니다.
  - 수정 후 빌드: 90회 비교에서 차이 0. 다만 사본과 무관하게 순서에 따라 달라지는 자리 한 곳(아래 "남은 것"의 교사 공부의 神문고 질문 목록)은 탐침에 표시해 두고 실패 대신 사유를 출력한다. 그 자리에서도 폭과 좌우 여백에서 나오는 속성 8개만 넘어가고, 다른 속성이 달라지면 실패한다. 그 자리나 목록의 속성이 더는 달라지지 않으면 표시를 지우라는 실패가 난다.
  - 이 비교는 평상시 상태만 본다. 마우스 올림·포커스 상태는 아래 "전수 비교"에서 한 번 비교했고 저장소 검사에는 넣지 못했다(상태를 강제하는 방식을 붙이면 고정 화면의 글꼴 로드가 달라져 글자 폭에서 거짓 차이가 났다).
  - 수정 전 빌드와 승격 전 운영 파일(`--browser-only`): 차이가 잡힌다. 지도 탭 줄 `margin-bottom 16px ↔ 12px`, 탭 굵기 `500 ↔ 400` 등.
- 위 두 표는 수정 후 빌드와 "사본을 맨 뒤에 붙인 상태"를 직접 비교해 만들었다("전수 비교"). 고정한 탭은 평상시·마우스 올림·포커스 상태 모두 사본이 이긴 상태와 같다.
- 고친 화면의 고정 화면 검사
  - 통과: `verify-avatar-settings-browser`, `verify-layout-navigation-browser`, `verify-gongsinmoongo-browser`, `verify-wis-shop-browser --check`, `verify-history-map-ui`, `verify-history-atlas-navigation`.
  - 이번 변경 전부터 실패하던 검사(결과를 얻지 못함): 묶음 단계에서 멈추는 `verify-student-wispi-browser`·`verify-wis-stocks-browser`·`verify-weplay-title-browser`(고정 화면이 서비스 함수를 따라가지 못함), `verify-wis-stock-candles-browser`·`verify-quiz-analysis-detail-browser`·`verify-teacher-tree-navigation-browser`(`.webp` 처리 없음), 구독을 기다리다 시간 초과로 끝나는 `verify-wis-stock-investment-board-browser`(변경 전 소스 사본에서도 같은 자리에서 멈춘다), 변경 전 CSS로도 같은 단언에서 실패하는 `verify-teacher-sub-navigation-browser`.

## 운영 반영 (2026-12-08)

- 커밋 `838ce332`(`fab47afd`, `dd3de824` 포함)를 `main`에 올렸고, Vercel 배포 `dpl_2NgkZGejACVWcy8aXXT4tjM2Vpr6`이 빌드에 성공한 뒤(Staged) 09:27에 승격했다. `www.westory.kr`이 이 배포를 가리킨다. 되돌릴 기준은 직전 운영 배포 `dpl_xV5JKb8jKRrQ1xaLq4maJ4771NKT`(커밋 `056a3b70`)이다.
- 진입 파일: JS `main-ChrfuM6Z.js` → `main-DY6Z8VgA.js`. 진입 CSS는 내용이 바뀌지 않아 `main-AqTiBO0i.css` 그대로다.
- 운영 화면 비교(Chrome `방재석` 프로필, 교사 계정, 주소 이동과 읽기만). 화면을 새로고침한 직후 모든 요소의 계산된 스타일을 적어 두고, 주소만 바꿔 교사 화면 16곳(설정, 위스 관리, 수업 자료, 평가 관리, 정기시험, 공부의 神문고, 위스피, 위플레이, 일정, 학생 명단, 역사 사전, 지도, 생각모아, 사료 창고, 대시보드, 개발자 일지)을 거친 뒤 돌아와 같은 요소끼리 비교했다. 폭·높이처럼 내용에 따라 달라지는 속성은 뺐다. CSS 파일은 새로고침 직후 4~7개, 거친 뒤 36개가 붙어 있었다.

| 화면 | 승격 전 | 승격 후 |
| --- | --- | --- |
| 교사 지도 | 466개 중 28개가 달라짐. 탭 줄 아래 12px → 16px, 비활성 탭 굵기 400 → 500, 글자 정렬 3곳(나머지는 그에 따른 배치와 지도 일시정지 표시) | 466개 모두 같음. 탭 줄 아래 12px, 비활성 탭 500 |
| 교사 위스피 | 907개 중 봉 단위 탭 2개가 달라짐. 본문색·400 → 회색·500 | 905개 비교, CSS로 인한 차이 0(그 사이 등락이 바뀐 종목 2개의 글자색만 다름). 봉 단위 탭은 처음부터 회색·500·44px |
| 교사 역사 사전 | 재지 않음(이 화면은 사본을 직접 실어 전부터 한 값이었다) | 603개 비교, CSS로 인한 차이 0(사이드바 묶음 펼침 표시와, 패치 메모 버튼이 사라지며 늘어난 초성 줄 최대 높이만 다름). 보기 탭 위 0 |
| 교사 학생 명단 | 재지 않음(보이는 차이가 없던 자리) | 960개 모두 같음. 필터 묶음 가운데 정렬 |

- 운영 CSS 파일(같은 브라우저 안에서 진입 JS가 적어 둔 CSS 51개를 받아 규칙을 비교): `portalPage-*.css` 파일이 없고, 공용 화면 규칙은 `main-AqTiBO0i.css`에만 있다. 같은 규칙이 4개 이상 겹치는 쌍은 위플레이 예외(`yongmoHelp-*`·`Weplay-*`, 66개) 하나뿐이다. 화면 CSS 이름(`teacherSettings-DWMekuFi.css` 등)은 로컬 빌드와 같다.
- 하지 못한 것
  - 운영 파일을 전부 내려받아 `--dist-dir`로 돌리는 검사: 승격 직후부터 스크립트 요청이 Vercel의 봇 확인(403)에 걸려 받지 못했다. 브라우저 접속은 정상이다.
  - 학생 화면의 운영 확인: 교사 계정은 학생 주소를 열면 교사 대시보드로 돌아온다. 학생 쪽은 고정 화면 검사(학생 지도·학습 노트·생각모아)와 탐침, 위 CSS 파일 비교까지만 확인했다.
- 지나가다 본 것(이번 변경과 무관, 승격 전에도 같음): 패치 메모 버튼(`button[data-patch-memo-root]`)이 새로고침 직후에는 있고 위 16곳을 거친 뒤에는 없었다. 어느 화면에서 사라지는지, 의도인지는 확인하지 않았다.

## 남은 것

- **교사 공부의 神문고 질문 목록은 아직 접속 순서에 따라 달라진다(이번 변경 전부터, 사본과 무관).** `src/pages/teacher/teacherSettings.css`에는 교사 포털 전체에 걸리는 하위 탐색 규칙(`.teacher-layout .teacher-settings-sections { padding-inline: 16px }`, `.teacher-layout .teacher-sub-navigation.teacher-settings-navigation { width: … }`, `.teacher-layout .teacher-sub-workspace { grid-template-columns: … }`)이 들어 있는데, 이 파일은 설정·수업 자료·평가 관리·위스 관리 화면을 열 때만 받는다(빌드 결과의 화면별 CSS 목록으로 확인). 공부의 神문고는 이 파일을 받지 않는다.
  - 공부의 神문고를 먼저 열고 위 화면 가운데 하나를 처음 연 뒤 돌아오면: 질문 목록 폭 320px → 256px(1024px 이상), 목록 좌우 여백 0 → 16px(모든 폭).
  - 위 화면을 한 번이라도 연 뒤에는 순서와 무관하게: 768~1023px에서 목록 칸 폭 208px → 240px.
  - 바로 열면 모든 폭에서 공부의 神문고 값 그대로다. 위 화면을 먼저 연 뒤 열면 768~1023px의 칸 폭만 240px이고 나머지는 공부의 神문고 값이다.
  - 고치려면 이 규칙들을 늘 받는 CSS로 옮기거나 그 파일을 쓰는 화면으로 범위를 좁혀야 하고, 768~1023px의 폭은 어느 쪽이 의도인지 정해야 한다. 같은 원인(포털 전역 규칙이 일부 화면의 CSS에만 있음)이 다른 화면에도 있는지는 조사하지 않았다. 이번 범위(공용 CSS 사본 제거) 밖이라 손대지 않았고, 순서 검사에 알려진 자리로 적어 두었다.

- `src/components/common/weplay/weplay.css`도 두 군데에서 포함돼 `Weplay-*.css`와 `yongmoHelp-*.css`에 66개 규칙이 겹친다. 학생은 늘 두 파일을 같은 순서로, 교사는 한 파일만 받으므로 접속 순서에 따라 달라지지는 않는다. 다만 같은 규칙 충돌이 포털마다 다르게 풀린다. 이번에는 건드리지 않았고 검사 스크립트에 사유와 함께 예외로 적었다.
- `src/pages/teacher/components/points/WisStockChart.css`, `src/components/common/WisShopNavigation.tsx`, `src/pages/teacher/components/SettingsGongsinmoongo.tsx`(와 이 파일만 쓰는 하위 컴포넌트)는 아무도 import하지 않는 파일이다.
- `.qaa-detail-tabs button { min-height: 32px }`는 지금도 적용되지 않는 규칙이다. 그대로 두었다.
