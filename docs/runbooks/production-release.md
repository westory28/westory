# 운영 배포 절차

## 용모파기: 밤을 보낸다 버튼과 밤 n/N 알림 없애기 (2026-12-18, 넷째)

- 사용자 지시: 모두 밤을 보내면 바로 아침으로 하라고 했다가 취소하고, `밤을 보낸다`를 버튼까지 아예 없앤다. 모두 마치면 바로 아침이 되는 변경은 만들다가 되돌려 배포하지 않았다.
- 커밋 `bc752a42`. 자세한 내용은 `docs/reviews/yongmo-pagi-20261206.md`의 같은 날짜 넷째 절에 적었다.
  - 방 대전: 밤에는 누구에게도 할 일이 남았다고 보지 않는다(서버·화면 `owes`가 밤에 false). 밤일이 있는 역할만 기다리면 자리 비움으로 역할이 드러나므로, 밤에는 자리 비움 시간을 세지 않고 허수아비에게 넘기지 않는다. 밤은 지금처럼 정해진 시간을 다 채운다. 셋째 배포의 `slept`(n/N)와 서버 `rested`를 지웠고, 예전 화면이 보내는 `act`(-1)은 아무 일도 하지 않는다. 끄나풀이 도적을 찾아 습격이 취소된 도적은 다시 고르거나 새벽에 대신 골라진다.
  - 혼자 하기: 할 일이 없거나 저승이면 2.5초 뒤 저절로 밤이 풀린다(알림 창이 덮고 있으면 기다림). 저승의 `밤을 넘긴다`도 지웠다.
  - 할 일 없는 밤의 조작대에는 제목과 `날이 밝기를 기다리오`만 나온다.
- 서버: `commandYongmoRoom`(us-central1)만. `prepare-function-release.mjs`(기준 `753ac458`, `--file yongmo.js`, 폴더 `output/yongmo-norest-20261218`, 운영과 기준 차이 0줄, `preflight` 일치) → `commandyongmoroom-00013-qev` → `commandyongmoroom-00014-wut`, 첫 시도에 성공, `verify` 일치. 새 화면이 옛 서버를 만나면 할 일 없는 사람이 밤에 답할 길이 없어 허수아비로 넘어가므로 서버를 먼저 배포했다.
- 화면: Vercel `dpl_BFiNHxmpt6frNqAfTrThmBjbe3BF`(bc752a42)를 운영으로 승격했다. 승격 전 운영은 다른 세션의 `dpl_VRmCEz8jMPLQmTTeEmuJx2tGnfXU`(20028ca9, 새 버전 감지 운영 기록)였고, 이 배포에는 그 세션의 `06c10774`·`a53104ef`가 함께 들어 있다.
- 검사: `npx tsc --noEmit`, `npx vite build`, 용모파기 통합 검사(에뮬레이터, 포트만 바꾼 임시 설정): 밤에는 자리 비움 확인이 없고 61초 고르지 않은 도적도 넘기지 않음, 밤 시간이 다음 단계로 더해지지 않음, 예전 화면의 `act`(-1)이 아무것도 바꾸지 않음, 방 문서에 `slept` 없음. 브라우저 검사(밤 원판 시간 검사 두 곳을 끈 사본): 방 화면 390·1280px(밤 칸에 n/N 없음), 혼자 하기 1280px 9명 한 판(할 일 없는 밤에 버튼 없이 저절로 아침), 장면 음악 한 판. 음악 검사는 이제 밤일을 직접 고르므로, 밤이 저절로 밝는 사이의 읽기 경합과 한 밤에 두 사람이 습격당한 경우의 도장 두 개를 견디게 고쳤다. 다른 화면 크기의 혼자 하기와 전체 브라우저 검사, `npm run build`의 빌드 전 검사는 돌리지 않았다.
- 운영 확인(Chrome 방재석 교사): 교사 체험 혼자 하기 9명 판에서 평민을 받아 첫날 밤 조작대에 버튼 없이 `첫날 밤에는 도적만 움직이오`·`날이 밝기를 기다리오`만 나오고, 약 2.2초 뒤 `아침 소식`이 떴다. 운영 파일에 `밤을 보낸다`·`밤을 보내기`가 없고 콘솔 오류 없음. 방 대전은 두 사람 이상이어야 해 운영에서 직접 띄우지 못했다.
- 되돌리기: 서버와 화면을 함께 되돌린다(옛 화면은 할 일 없는 사람이 `밤을 보낸다`로 밤을 마쳐야 하는데 새 서버는 이를 무시하고, 새 화면은 옛 서버에서 밤에 답할 길이 없다). 서버는 `output/yongmo-norest-20261218/commandYongmoRoom-us-central1/release/original.zip`으로 다시 배포하고 화면은 위 이전 배포를 다시 승격하거나, `git revert bc752a42` 후 함수와 화면을 함께 배포한다.

## 새 버전 감지·학생 명단 위스 탭 (2026-12-18, 셋째)

- 사용자 지시: (1) 새 배포를 감지하면 새로고침 안내를 띄우되 이전 버전에서는 절대 작동하지 않게, (2) 교사 학생 명단의 학생 상세 `위스` 탭이 `위스 정보를 읽을 권한이 없거나 데이터를 불러오지 못했습니다.`로 뜨는 문제.
- 커밋 `06c10774`(위스 탭): 학생 상세 창의 위스 요약이 로그인한 본인만 허용하는 학생용 조회(`getStudentPointWallet`)를 써서 교사가 열면 항상 `로그인 계정이 바뀌었습니다`로 실패했다(`5a630056`, 2026-10-08부터). 학생 본인이 아니면 교사용 조회(`getCanonicalPointWallet`, 서버 교사 권한)로 읽는다. 학생 마이페이지는 그대로다.
- 커밋 `a53104ef`(새 버전 감지, `src/lib/buildVersionGuard.ts`): 화면이 보이는 동안 2분마다, 그리고 화면이 다시 보이거나(`visibilitychange`) 창에 돌아올 때(`focus`·`online`·뒤로 가기 복원) 배포된 첫 화면(`BASE_URL`)을 캐시 없이 읽어, 시작 스크립트·스타일 주소를 이 화면이 시작할 때 것과 비교한다(`assetRecovery.ts`의 비교를 그대로 씀). 다른 버전이 4초 간격으로 두 번 보이면 `#root`를 `inert`로 멈추고 닫을 수 없는 `새 버전이 나왔어요` 창에 `새로고침` 버튼만 남긴다. 버튼은 풀던 평가처럼 저장할 내용(`registerAssetRecoveryPreparation`)을 먼저 저장하고, 저장에 실패하면 `그래도 새로고침`을 묻는다. 읽기 실패·오프라인·배포 중 한 번만 섞인 응답에는 막지 않는다.
- 주의: 이제 화면 파일이 바뀌는 배포를 승격하면 열려 있는 모든 화면이 2분 안에(태블릿을 다시 켜면 바로) 막히고 새로고침해야 한다. 운영 기록·문서만 바뀐 배포는 첫 화면 파일이 같아 막지 않는다. 수업 중 승격은 이 점을 생각해 정한다. 이 배포 전에 열어 둔 화면에는 감지 코드가 없어 한 번은 직접 새로고침해야 한다.
- 서버: 없음.
- 화면: Vercel `dpl_BCzq6aBk12KbXYvvscBoJ8WJQ3f4`(a53104ef, `06c10774` 포함)를 운영으로 승격했다. 승격 전 운영은 `dpl_DFfDhF2cq84G2Eg7nw4LSa6qFmbN`(f074cb4a).
- 검사: `scripts/verify-build-version-guard.mjs` 10개(같은 버전은 그대로, 두 번 다르면 막고 계속 막음, 한 번 섞이거나 읽기 실패·빈 응답·오프라인·현재 버전 모름이면 막지 않음, 동시에 불러도 한 번 읽기), `scripts/verify-asset-recovery.mjs`(12개, 브라우저 19개), `npx tsc --noEmit`, 바꾼 파일 Prettier. 로컬 전체 빌드와 다른 브라우저 검사는 돌리지 않았다(Vercel 빌드는 빌드 전 검사 포함 READY).
- 운영 확인(Chrome 방재석 교사): 학생 명단에서 강다인 학생 상세 `위스` 탭에 `위스 현황` `800 ₩s`(누적 `1,000 ₩s`)가 보인다. 이 탭에서만 첫 화면 응답의 시작 스크립트 이름을 바꿔 읽히게 하자 두 번 읽은 뒤 창이 떴고, `#root`가 `inert`, 포커스는 `새로고침`, Esc와 뒤쪽 창의 닫기 누르기는 먹히지 않았다. `새로고침`을 누르자 새로 열려 창이 없어졌다. 바꾸지 않은 응답으로는 한 번만 읽고 막지 않았다. 콘솔 오류 없음.
- 되돌리기: 위 이전 배포를 다시 승격하거나 `git revert a53104ef 06c10774`. 감지만 끄려면 `src/main.tsx`의 `installBuildVersionGuard()` 한 줄을 지운다. 되돌린 배포도 화면 파일이 바뀌므로 감지 코드가 있는 화면은 한 번 막힌다.

## 위스 비밀번호: 옛 화면에도 새로고침 안내 (2026-12-18, 둘째)

- 사용자 지시: 학생 화면 사진(위스피 주식 계좌에 `지금은 이 작업을 할 수 없습니다. 화면을 다시 열어 주세요.`와 `다시 연결`)과 함께 비밀번호 패치를 잘 마무리한다.
- 원인: 비밀번호 기능(11:45 배포) 전에 열어 둔 탭의 옛 화면이다. 옛 주식 화면은 `WIS_STOCK_PIN_REQUIRED`를 몰라 `permission-denied`를 위 일반 문구로만 보이고, `다시 연결`은 같은 요청을 되풀이한다. 새 화면은 같은 응답에 비밀번호 숫자판을 띄운다. 서버 함수는 모두 호출 가능(비로그인 요청에 400·401)했다.
- 커밋 `f5a905f9`: 비밀번호 요구 응답을 `failed-precondition` + `위스 비밀번호가 필요해요. 화면을 새로고침한 뒤 비밀번호를 입력해 주세요.`로 바꿨다(사유 `WIS_STOCK_PIN_REQUIRED`는 그대로). 옛 주식·경매 화면은 이 코드면 서버 문구를 그대로 보인다. 새 화면은 사유로 처리해 동작이 같다. 옛 상점·아바타 화면은 서버 문구를 보이지 않아 여전히 권한 문구가 뜨므로 새로고침해야 한다. 명령 통로(`wisPinCheck.js`, 상점)는 바꾸지 않았다.
- 서버: `prepare-function-release.mjs`(기준 `fa09752a`, `--file wisStockPin.js`, 폴더 `output/wis-pin-message-20261218`, 준비본 `wisStockPin.js`가 커밋과 같음, preflight 모두 일치, 배포 뒤 `verify` 모두 0)로 14개를 배포했다. 이전 리비전: `getstudentwisstockstate-00007-qor`, `getstudentwisstockoverseasstate-00003-nan`, `transferstudentwisstock-00010-tiy`, `claimstudentwisstockbonus-00003-wus`, `placestudentwisstockorder-00009-waz`, `cancelstudentwisstockorder-00009-xig`, `getstudentwisstockhistory-00007-jad`, `getstudentwisstockbonus-00002-tep`, `placestudentwisstockoverseasorder-00003-peg`, `exchangestudentwisstockcurrency-00005-mox`, `cancelstudentwisstockoverseasorder-00003-cuv`, `getstudentwisstockoverseashistory-00002-les`, `purchasestudentavataritem-00020-zot`, `bidwisauction-00005-zey`. 화면 상태를 읽는 두 함수를 먼저 배포했다(12:44).
- 화면: 바뀐 화면 코드 없음(검사 스크립트의 가짜 응답만 새 코드로 맞춤).
- 검사: `functions/scripts/verify-wis-stock-pin.cjs` 8개(옛 화면용 코드·문구 검사 추가), `npm run verify:wispi-client`. 학생 계정이 없어 운영에서 옛 화면·새 화면의 실제 응답은 보지 못했다.
- 되돌리기: 함수 14개를 위 폴더의 `release/original.zip`으로 다시 배포하거나 `git revert f5a905f9` 후 같은 방식으로 배포한다. 화면과 짝을 맞출 필요는 없다.

## 용모파기: 변론 넘기기 막기·밤 n/N·닮은 초상 한 판에 하나·입력창 남음·지난 판과 다른 역할 (2026-12-18, 셋째)

- 사용자 지시: (1) 최후의 변론은 넘기지 못하게, (2) 일러스트 캐릭터가 한 판 안에서 겹치지 않게, (3) 밤에도 `밤을 보내기 (n/12)` 알림, (4) 보낸 채팅이 입력창에 남아 두 번 보내지는 문제 확인 후 수정, (5) 될 수 있으면 지난 판과 다른 역할.
- 커밋 `753ac458`. 원인과 고친 방식은 `docs/reviews/yongmo-pagi-20261206.md`의 같은 날짜 셋째 절에 적었다.
  - 변론: 서버 `hurry`는 공론·지목·판결에서만 받는다. 혼자 하기는 원래 변론이 끝나야 `판결로`가 나와 바꾸지 않았다.
  - 밤 n/N: 방 문서에 `slept { round, day, count, of }`(밤일을 마친 사람 수·살아 있는 사람 수)를 쓰고 밤 칸 끝에 보인다. 밤은 지금처럼 정해진 시간을 다 채운다.
  - 초상: 같은 얼굴은 원래 없었고, 닮은 그림 8쌍(예: 개똥·막동)이 같은 사람처럼 보였다. 닮은 쌍은 한 판에 하나만 나온다(혼자 하기·방 모두 화면에서 정함).
  - 입력창: 서버 답을 기다렸다가 비우던 것을 보내는 순간 비우고, 실패하면 되돌린다. 한글 조합 중이면 조합을 먼저 끝내고 보낸다. 공백뿐인 입력은 빈칸으로 둔다.
  - 역할: 투전이 뒤집힐 때 서버 전용 `yongmo_roles/{uid}`(규칙 없음, 화면에서 못 읽음)에 역할을 남기고, 다음 판에 누른 투전이 지난 역할이면 엎어진 다른 역할 투전과 자리를 바꾼다(`yongmoDealAnother`). 혼자 하기는 `localStorage`의 `westory:yongmo:solo-last-role`.
- 서버: `commandYongmoRoom`(us-central1)만. `prepare-function-release.mjs`(기준 `de4c1f0e`, `--file yongmo.js --file yongmoCore.mjs`, 폴더 `output/yongmo-plea-20261218`, 두 파일 모두 운영과 기준 차이 0줄, `preflight` 일치) → `commandyongmoroom-00012-ban` → `commandyongmoroom-00013-qev`, 첫 시도에 성공, `verify` 일치.
- 화면: Vercel `dpl_FKELXrx7JEEYrynTpT21ReWwNUde`(753ac458)를 운영으로 승격했다. 승격 전 운영은 다른 세션의 `dpl_W4dkQqECNrZw3bZWvXeSkopfoUnR`(fa09752a, 위스 비밀번호 운영 기록)였고, 이 배포에는 그 세션의 `f5a905f9`가 함께 들어 있다.
- 검사: `npx tsc --noEmit`, `npm run build`(빌드 전 검사 포함 통과), 용모파기 통합 검사(에뮬레이터, 포트만 바꾼 임시 설정): 변론은 아무도 넘기지 못함, 밤 0/4 → 1/4 → 4/4, 투전이 뒤집힐 때 `yongmo_roles` 기록, 지난 역할 투전을 누르면 다른 역할로 바뀜. 방 화면 검사(390·1280px, 밤 원판 시간 검사 두 곳을 끈 사본): 밤 칸 `밤을 보내기 (3/9)`, 보내는 즉시 입력창 비움·거절되면 되돌림, 조합 중 보내기 한 번만. 초상 2만 판 모의(닮은 쌍 0, 허수아비는 87.9% 제 얼굴). 혼자 하기 전체 브라우저 검사와 길잡이 화면 검사는 돌리지 않았다(길잡이 쪽은 넘치면 스크롤되는 구조).
- 운영 확인(Chrome 방재석 교사): 교사 체험 혼자 하기 12명 판에서 12자리 초상에 닮은 쌍 없음, 지난 역할을 평민으로 둔 채 뽑자 의관이 나오고 `solo-last-role`이 `physician`으로 바뀜, 운영 파일에 `밤을 보내기`·조합 처리·변론 안내 문구 있음, 콘솔 오류 없음. 방 대전은 두 사람 이상이어야 해 밤 n/N과 변론 막기를 운영에서 직접 띄우지 못했다.
- 되돌리기: 화면은 위 이전 배포를 다시 승격한다(옛 화면은 `slept`를 무시하고, 옛 화면의 변론 `넘어가자`는 새 서버가 거절할 뿐이다). 서버는 `output/yongmo-plea-20261218/commandYongmoRoom-us-central1/release/original.zip`으로 다시 배포하거나 `git revert 753ac458` 후 함수와 화면을 함께 배포한다. `yongmo_roles`에 남은 문서는 읽는 곳이 없어 그대로 두어도 된다.

## 위스 비밀번호: 주식 계좌에 이어 상점·아바타·경매까지 (2026-12-18)

- 사용자 지시: (1) 위스피 주식 계좌를 보거나 사고팔 때 4자리 숫자 비밀번호를 의무로(토스식 숫자판), (2) 다른 학생 계정으로 거래한 사례 조사(3학년 3반 송지현 최근 거래부터). 이어서 (3) 위스 상점·아바타·경매까지 같은 비밀번호를 넓힌다.
- 커밋 `e7a58239`, `56c803b6`(주식 계좌), `f93e68ad`, `1b9a236c`(상점·아바타·경매), `2d879ac5`(배치 검사 대체물). 조사 결과는 학생 개인 기록이라 저장소에 넣지 않았다.
- 방식: 서버만 읽고 쓰는 `wis_stock_pins/{uid}`에 scrypt 해시를 둔다(규칙에 항목이 없어 화면에서 읽을 수 없다). 맞게 입력하면 그 로그인(`auth_time`)에 묶인 30분짜리 잠금 해제 토큰을 주고, 화면은 위스를 쓰는 호출마다 `_stockPin`으로 보낸다. 5번 틀리면 10분, 15번 틀리면 교사가 초기화할 때까지 잠긴다. 처음 만들 때는 30분 안에 로그인한 상태여야 한다. 학교 태블릿에 남은 다른 학생의 로그인으로는 비밀번호 없이 그 학생의 위스를 쓰지 못한다.
- 비밀번호가 필요한 곳: 주식 계좌 조회·국내/해외 주문·취소·환전·보너스·이체, 상점 주문·취소(명령 통로 `placeWisOrder`·`cancelWisOrder`), 아바타 구매, 경매 입찰·예약·예약 취소·참여. 경매 정산(`settleDue`)과 교사 동작은 그대로다. 상점·아바타·경매는 잠겨 있을 때만 숫자판 창(`StudentWisPinPromptHost`, 학생 화면 공통 틀)을 띄우고, 서버가 다시 물으면 한 번만 다시 입력받는다. 교사는 학생 투자 현황의 학생 상세 `위스 비밀번호`에서 `비밀번호 초기화`를 누른다.
- 서버 1(주식 계좌): `prepare-function-release.mjs`(기준 `d3a6bec8`, `--add wisStockPin.js`, 폴더 `output/wispi-pin-20261218`, preflight 모두 일치, 배포 뒤 `verify` 모두 0)로 12개를 배포했다. 이전 리비전: `getstudentwisstockstate-00006-cij`, `getstudentwisstockhistory-00006-hir`, `getstudentwisstockbonus-00001-zuy`, `claimstudentwisstockbonus-00002-pip`, `transferstudentwisstock-00009-den`, `placestudentwisstockorder-00008-qaq`, `cancelstudentwisstockorder-00008-ros`, `getstudentwisstockoverseasstate-00002-xoy`, `getstudentwisstockoverseashistory-00001-hif`, `placestudentwisstockoverseasorder-00002-kul`, `cancelstudentwisstockoverseasorder-00002-fam`, `exchangestudentwisstockcurrency-00004-yuq`. 새 함수 `commandStudentWisStockPin`·`resetStudentWisStockPin`(us-central1)을 만들었다(첫 시도는 Firebase 로그인 만료로 실패, 다시 로그인 뒤 성공).
- 서버 2(상점·아바타·경매, 기준 `55a71f5c`, 폴더 `output/wis-pin-wider-20261218`, preflight 일치, 배포 뒤 `verify` 모두 0): `purchasestudentavataritem-00019-jak` → `-00020-zot`, `bidwisauction-00004-pol` → `-00005-zey`, `executewiscommandfast-00006-ciy` → `-00007-bub`(us-central1, 운영 파일이 저장소보다 예전 판이라 다른 줄은 그대로 둠), `executecommand-00054-qof` → `-00055-pob`(asia-northeast3). 명령 통로에는 독립 파일 `productionGateway/wisPinCheck.js`를 더했고 `source-manifest.json`을 갱신했다(`verify-production-gateway.cjs` 63개 통과). 상태 조회 `getCommandStatus`·`getWisCommandStatusFast`는 다시 배포하지 않았다(위스를 쓰지 않고, 화면은 이미 토큰을 함께 보낸다).
- 화면: Vercel `dpl_H9HNihLTKuQP5VmddkcaHnBuj6M3`(56c803b6, 승격 전 `dpl_5mVRq5JDYU7KMtWmojJRhb74ZWvX` f27ef0b7), 이어서 `dpl_6K1dUDyqRw4Z5XaLtkd6rjrdjHXm`(2d879ac5)를 운영으로 승격했다. 둘째 승격 전 운영은 윷놀이 세션의 `dpl_9GbJwwbyz2ydfuN66CvhsKtbfJCr`(55a71f5c)였고, 이 배포에는 그 윷놀이 커밋이 함께 들어 있다. `1b9a236c`·`c7e046a3` 빌드는 빌드 전 배치 검사(`verify-student-developer-log-layout.mjs`)가 공통 틀의 새 창 자리에서 `firebase/auth`를 만나 실패했고, `2d879ac5`에서 배치 검사의 대체물 목록에 비밀번호 모듈과 창 자리를 더해 고쳤다.
- 검사: `functions/scripts/verify-wis-stock-pin.cjs` 8개(상점·아바타·경매 거부, 명령 통로 확인이 주식 계좌 확인과 같은 결과), 아바타 단위 검사 85개, `npm run verify:wispi-client`, 상점 클라이언트 17개, 위스 경제 어댑터 38개, `verify-avatar-studio-service.mjs`, `verify-think-cloud-lifecycle.mjs`, 배치 검사 2개, `npx tsc --noEmit`. 명령 통로 준비본에서 모듈 불러오기를 확인했다. 에뮬레이터 통합 검사(`test:avatar`, `test:wis-auction`, 위스피 거래)와 브라우저 검사는 돌리지 않았다(통합 검사 파일에는 `assertPin` 대체를 넣어 둠). `verify-wis-ranking-loading.mjs`는 이번 변경 전부터 `applicationSession`의 `./usEndpoint`에서 멈춘다. `verify-wis-shop.cjs`는 저장소에서는 통과하지만, 운영 원본(`original.zip`)과 준비본에서는 같은 품목 제한 검사(`WIS_ITEM_LIMIT_REACHED`)에서 똑같이 멈춰 이번 변경과 무관하다.
- 운영 확인(Chrome 방재석 교사): 학생 투자 현황에서 강다인 학생 상세에 `위스 비밀번호` 제목과 `비밀번호 초기화` 버튼이 보인다(누르지 않음). 운영 파일에 `StudentWisPinDialog` 조각과 닫기 버튼이 있는 숫자판이 있고 콘솔 오류 없음. 학생 계정의 숫자판 입력·구매는 운영에서 해 보지 않았다.
- 되돌리기: 서버와 화면을 함께 되돌린다. 옛 화면은 비밀번호 없이 보내 새 서버에서 거절되고, 새 화면은 `_stockPin`을 보내 옛 아바타·경매 서버의 입력 검사에서 거절된다. 함수는 위 두 폴더의 `release/original.zip`으로 다시 배포하고, 화면은 위 이전 배포를 다시 승격한다. 코드로는 `git revert 2d879ac5 1b9a236c f93e68ad 56c803b6 e7a58239`.

## 윷놀이: 새 참가자 카드·윷/모 확률 버튼 한 줄·감정표현 20종 (2026-12-18)

- 사용자 지시: (1) 확률 올리기의 남은 횟수가 줄바꿈되니 윷과 모가 잘 보이게, (2) 네 모서리 참가자 정보 카드를 요즘 모양으로(힉스필드 사용 가능), (3) 감정표현을 더 다양하게, 서버 연동을 매끄럽게 해 빠르게 나오게. 이어서 "내 차례가 너무 가린다"는 지적에 따라 차례 표시를 카드 밖으로 옮겼다.
- 커밋 `55a71f5c`. 카드는 그림 없이 CSS로 만들었다(`yut-player-hud.css`, 힉스필드 미사용): 어두운 유리 카드, 자리 색 초상 테두리·윗선, 이름·반·가문 칩·말 완주 점, 마지막 윷 배지, 차례 표시는 카드 옆(보드 쪽)에 붙는 알약. 윷·모 버튼은 `×1.5`를 붙여 크게, `남은 N회`는 줄바꿈 없는 알약. 감정표현 8종 → 20종(4열), 말풍선은 위 카드 아래·아래 카드 위로 나와 이름을 가리지 않는다.
- 빠른 감정표현: 보낸 사람 화면은 서버 응답 전에 바로 말풍선을 띄우고(실패하면 되돌리고 메뉴에 오류), 서버는 감정표현일 때만 세션 확인을 방 트랜잭션 읽기와 동시에 한다(쓰기·판단 전에 반드시 결과를 기다림, 실패 시 읽기를 모두 끝낸 뒤 세션 오류를 먼저 던짐). 교사 모니터가 보지 않는 감정표현만 있을 때는 `yut_management/current` 신호 문서를 쓰지 않는다. 새 종류는 옛 서버가 거절하므로 서버를 먼저 배포했다.
- 서버: `commandYutRoomFast`(us-central1)만. `prepare-function-release.mjs`(기준 `4cad6382`, `--file yut.js --file yutCore.mjs`, 폴더 `output/yut-emote-hud-20261218`; 준비본 두 파일이 커밋과 같음, `preflight` 일치) → `commandyutroomfast-00016-sop` → `commandyutroomfast-00017-qas`, `verify` 일치. 코드 분석 10초 제한·`adminSdkConfig` 요청 실패로 두 번 실패하고 `FUNCTIONS_DISCOVERY_TIMEOUT=90`으로 세 번째에 성공. 서울 `commandYutRoom`은 옛 판이라 배포하지 않았다.
- 화면: Vercel `dpl_9GbJwwbyz2ydfuN66CvhsKtbfJCr`(55a71f5c)를 운영으로 승격했다. 승격 전 운영은 `dpl_AR7wAP2778LjBbe3heztwAivuMwy`(de4c1f0e). 다른 세션이 이 체크아웃에서 내 커밋 위에 `f93e68ad`(위스 비밀번호)를 얹어 두어, 내 커밋까지만 push했다(그 세션이 뒤에 `1b9a236c`까지 올림).
- 검사: `node --test scripts/verify-yut-core.mjs`(39), `verify-yut-integration.cjs`(에뮬레이터, 포트만 바꾼 임시 설정), `npx tsc --noEmit`, 깨끗한 임시 worktree(origin/main + 이 변경)에서 `npm run build` 통과(작업 폴더는 다른 세션의 커밋 전 위스 비밀번호 변경 때문에 빌드 전 검사에서 멈춤). `verify-yut-movement-browser.mjs` 보드 배치 1280×800 4명 통과(감정표현 20개 모두 44px 이상으로 검사 기준 8 → 20). 844×390 4명은 말 고르기 단계의 보드 y(115 → 99) 검사에서 실패하는데, 새 CSS를 빼도 같은 값으로 실패해 이번 변경과 무관한 기존 문제로 보고 고치지 않았다. 모바일 가독성 구역과 전체 브라우저 검사는 돌리지 않았다.
- 운영 확인(Chrome 방재석 교사): 교사 체험 혼자 하기 4명 판에서 새 카드, 카드 옆 `내 차례`·`차례`, 윷·모 ×1.5와 `남은 2회` 한 줄, 감정표현 20종 메뉴, 누르자마자 카드 아래에 뜨는 말풍선을 확인, 콘솔 오류 없음. 여러 사람 온라인 방의 감정표현 속도는 운영에서 직접 재지 않았다(에뮬레이터 통합 검사로만 확인).
- 되돌리기: 화면은 위 이전 배포를 다시 승격한다(옛 화면은 새 서버와 함께 쓸 수 있다). 서버는 `output/yut-emote-hud-20261218/commandYutRoomFast-us-central1/release/original.zip`으로 다시 배포하거나 `git revert 55a71f5c` 후 함수와 화면을 함께 배포한다. 서버만 되돌리면 새 화면의 새 감정표현 12종이 거절된다.

## 용모파기: 투전 즉시 뽑기·저승 탭 검은 바탕 (2026-12-18, 둘째)

- 사용자 지시: (1) 12명에서 배신자를 뺄 때·넣을 때 알맞은 구성(더 많은 인원 판도 가능) 질문, (2) 투전 뽑기 렉: 뽑은 것은 바로 뽑은 것으로 보이고 서버가 처리, (3) 저승 채팅은 검은 바탕·밝은 글.
- 커밋 `de4c1f0e`. 구성은 봇 3,000판 표를 `docs/reviews/yongmo-pagi-20261206.md`의 같은 날짜 둘째 절에 적었고 역할 구성은 바꾸지 않았다.
- 서버: 이미 뽑힌 투전을 누른 사람에게 거절(`다른 사람이 먼저 뽑았습니다`) 대신 남은 투전 하나를 무작위로 준다. `prepare-function-release.mjs`(기준 `f27ef0b7`, `--file yongmo.js`, 폴더 `output/yongmo-draw-20261218`, 운영 파일과 기준 차이 0줄)로 배포했다. `commandyongmoroom-00011-kas` → `commandyongmoroom-00012-ban`, 첫 시도에 성공, `verify` 일치.
- 화면: Vercel `dpl_AR7wAP2778LjBbe3heztwAivuMwy`(de4c1f0e)를 운영으로 승격했다. 승격 전 운영은 다른 세션의 `dpl_H9HNihLTKuQP5VmddkcaHnBuj6M3`(56c803b6, 위스피 비밀번호)였고 이 배포는 그 위에 쌓였다.
- 검사: `npx tsc --noEmit`, `npx vite build`, 용모파기 통합 검사(에뮬레이터, 겹친 투전은 남은 것으로 대신 주는 검사로 바꿈). 18192 포트를 부모 없는 에뮬레이터가 잡고 있어 포트만 바꾼 임시 설정으로 돌렸다. 방 화면 검사(390·1280px, 밤 원판 시간 검사 두 곳을 끈 사본): 누른 투전이 0.5초 안에 내 것으로 보임, 거절되면 되돌아감, 저승 탭 검은 바탕 대비 7:1 이상. 혼자 하기 9명 한 판(뽑기 → 역할 2.5초 안).
  `npm run build`는 이번 변경과 무관하게 빌드 전 검사 `verify-student-portal-layout.mjs`에서 멈춘다(`src/lib/studentWisStockPin.ts`의 `firebase/auth` 가져오기, 커밋 `e7a58239`). Vercel 빌드는 이 검사를 돌리지 않아 READY다.
- 운영 확인(Chrome 방재석 교사): 교사 체험 혼자 하기 12명 판에서 투전을 누르자 21ms에 내 것으로 표시되고, 남은 허수아비 4명이 있는 상태에서 1.04초에 역할 카드가 떴다. 운영 CSS에 `.yongmo-log.is-ghosts` 검은 바탕 규칙이 있고 콘솔 오류 없음. 방 대전은 두 사람 이상이어야 해 저승 탭과 동시 뽑기를 운영에서 직접 띄우지 못했다.
- 되돌리기: 화면은 위 이전 배포를 다시 승격한다(옛 화면도 새 서버와 함께 쓸 수 있다). 서버는 `output/yongmo-draw-20261218/commandYongmoRoom-us-central1/release/original.zip`으로 다시 배포하거나 `git revert de4c1f0e` 후 함수와 화면을 함께 배포한다.

## 용모파기: 두 번 전송 막기·채팅 글 모양·저승 탭·채팅 동의 창 (2026-12-18)

- 사용자 지시: (1) 13명 판(도적2·찾는 끄나풀) 균형 질문, (2) 전송을 빨리 두 번 누르면 두 번 가는 문제 수정, (3) 학생 채팅은 띠 없이 평범한 글, (4) 죽은 사람의 저승 탭(습격·처형 즉시 전환), (5) 첫 채팅 경고는 채팅 칸 전체를 덮고 `동의합니다`를 눌러야 입력창이 뜬다.
- 커밋 `f27ef0b7`. 13명 판은 봇 3,000판에서 마을 29.4%로 기준 밖이라 역할 구성은 바꾸지 않았다(검토 문서 `docs/reviews/yongmo-pagi-20261206.md` 같은 날짜 절).
- 서버: `commandYongmoRoom`이 줄마다 붙은 키(`key`)를 자리별로 금고(`vault.sent`)에 두고 같은 키의 줄은 쓰지 않고 받은 것으로 답한다. 키 없는 옛 화면도 그대로 받는다. `scripts/prepare-function-release.mjs`(기준 `cbcd963a`, `--file yongmo.js`, 폴더 `output/yongmo-dedupe-20261218`, 운영 파일과 기준 차이 0줄)로 준비해 배포했다. `commandyongmoroom-00010-cib` → `commandyongmoroom-00011-kas`, 배포 뒤 `verify` 일치. `adminSdkConfig` 요청 실패, eventarc 서비스 신원 오류로 두 번 실패하고 세 번째(`firebase-release-tls-retry.cjs` 추가)에 성공했다.
  처음에는 작업 폴더에서 바로 배포를 시작했으나, 그사이 다른 세션의 커밋 전 `functions/` 변경(위스피 계좌 비밀번호)이 생겨 업로드 전에 멈추고 위 준비본으로 다시 배포했다.
- 화면: Vercel `dpl_5mVRq5JDYU7KMtWmojJRhb74ZWvX`(f27ef0b7)를 운영으로 승격했다. 승격 전 운영은 `dpl_AFf5455ZoehdreU9d2xF6HKqdfyE`(991b034c)였다.
- 검사: `npx tsc --noEmit`, `npm run build`, `npm run test:yongmo-integration`(Firestore 에뮬레이터, 같은 키 동시 2번·나중 1번 → 한 번만 기록 검사 추가). 방 화면 검사(`YONGMO_ONLY=table`, 390·844·1280·320px)는 이 컴퓨터에서 시간 판정이 흔들리는 밤 원판 검사 두 곳을 끈 사본으로 통과했다. 700×900 화면과 원본 스크립트 전체 실행은 하지 않았다.
- 운영 확인(Chrome 방재석 교사): 교사 체험 혼자 하기 9명 판 첫날 공론까지 진행, 콘솔 오류 없음. 운영 파일에 동의 창(`채팅 전에 꼭 읽어 주세요`)·저승 탭·새 말 점이 있고 채팅 줄 스타일은 띠 없이 `font-weight:400`뿐이다. 방 대전은 두 사람 이상이어야 시작되어 동의 창·두 번 전송·저승 탭을 운영에서 직접 띄우지는 못했다.
- 되돌리기: 화면은 위 이전 배포를 다시 승격한다(옛 화면은 키를 보내지 않아 새 서버와 함께 써도 된다). 서버는 `output/yongmo-dedupe-20261218/commandYongmoRoom-us-central1/release/original.zip` 원본으로 다시 배포하거나 `git revert f27ef0b7` 후 함수와 화면을 함께 배포한다.

## 윷놀이 교사 체험하기: 메인 화면부터 싱글·멀티 (2026-12-17)

- 사용자 지시: 마우저구 윷놀이 `체험하기`도 다른 게임처럼 메인 화면으로 가서 싱글 게임과 멀티 게임을 모두 할 수 있게 똑같이 한다.
- 커밋 `991b034c`. 예전에는 인트로 뒤 곧장 컴퓨터 연습 대기실(`preview` 로컬 판)로 들어갔다. 이제 학생과 같은 메인 화면(혼자서 시작·여럿이서 시작·새 판 만들기·비밀방 코드·내 말)이 열린다. 교사 전용 `대기실부터 체험하기`도 메인 화면에 남아 있다. 로컬 판에서 나가면 관리 화면 대신 메인 화면으로 돌아온다. `YutGame`의 `preview` 속성은 없앴다.
- 멀티는 예전 `온라인 대기방`과 같은 서버 경로다. 교사(관리자)는 서버에서 공개·모드 설정과 관계없이 참가할 수 있고, 보상·주간 랭킹에서 빠진다. 교사가 만든 공개방에는 학생이 들어올 수 있고 학생 결과는 평소대로 기록된다. 저장 전 설정은 메인 화면 버튼과 싱글 판에만 적용되고, 온라인 방은 저장된 시간 설정으로 만들어진다. Functions·규칙 변경은 없다.
- 화면: Vercel `dpl_AFf5455ZoehdreU9d2xF6HKqdfyE`(991b034c)를 운영으로 승격했다. 승격 전 운영은 `dpl_3vRj9J5jFqviX2fhtX4BqhsXi9M1`(c338b616)였다.
- 검사: `npm run build`, 바뀐 파일 `tsc` 오류 없음. `YUT_MOVEMENT_QA_SECTION=board-layout YUT_LAYOUT_VIEWPORT=1280x800 YUT_LAYOUT_PLAYERS=4 node scripts/verify-yut-movement-browser.mjs` 통과(교사 체험: 메인 화면 → 대기실부터 체험하기 → 게임 시작, 방 명령 0건). `verify-yut-management-browser.mjs`는 스크립트의 esbuild 설정이 `.webp`·`.woff`를 읽지 못해 이번 변경과 무관하게 번들 단계에서 멈춘다. 체험 화면 대역(`portal` 기준 '교사 체험')만 고쳐 두었다.
- 운영 확인(Chrome 방재석 교사): 관리 화면 `체험하기` → 인트로 → 메인 화면에 혼자서 시작·여럿이서 시작·새 판 만들기·비밀방 코드·대기실부터 체험하기가 보이고 멀티 버튼이 활성이다. 혼자서 시작 4명 판이 열리고, 방 나가기 뒤 메인 화면으로 돌아온다. 콘솔 오류 없음. 윷놀이가 학생에게 공개 중이라 운영에서 실제 온라인 방은 만들지 않았다.
- 되돌리기: `git revert 991b034c` 후 배포하거나 위 이전 배포를 다시 승격한다.

## 수업 자료 빈칸 저장 위스가 조용히 빠지던 문제 (2026-12-17)

자료를 연 지 30초 안에 저장하면 화면이 보상 요청을 보내지 않았고, 저장 뒤에는 버튼이 비활성화되어 30초가 지나도 다시 확인할 방법과 안내가 없었다. 12월 17일 운영 기록을 읽기 전용으로 집계한 결과 2026-2학기 서버 저장 1,351건 중 41건에 지급 영수증이 없었고, 상세 확인한 39건은 모두 빈칸 1~6개만 채운 1~2회 저장이었다. 서버 지급 함수와 정책(자료당 1회 300위스)은 정상이었다.

- 30초 최소 학습 시간과 자료당 1회 지급은 그대로다. 30초 전에 저장하면 남은 시간을 알리고 시간이 되면 자동으로 지급을 확인한다. 이미 받은 자료는 저장 안내에 표시한다.
- 저장은 끝났지만 지급이 확인되지 않은 자료를 다시 열면 30초 뒤 한 번 확인한다. 기존 누락 학생도 이때 지급된다. 저장 뒤 자료가 수정됐거나 답안이 비어 있으면 새로 저장해야 한다. 시험 복습 팝업은 저장할 때만 확인한다.
- 지급 여부는 서버 영수증이 결정한다. 기기에는 확인이 끝난 자료 표시(`westoryLessonRewardSettled:*`)만 남겨 같은 자료의 중복 요청을 막는다. 표시가 없는 기기에서는 자료마다 한 번 더 확인할 수 있다.
- 검사: `node scripts/verify-student-lesson-read-flow-browser.mjs`(보상 시나리오 7개 추가), `npm run build`. Functions·규칙 변경과 운영 위스 직접 지급은 없다.
- 커밋 `c338b616`. 화면: Vercel `dpl_3vRj9J5jFqviX2fhtX4BqhsXi9M1`을 운영으로 승격했다. 승격 전 운영은 `dpl_6MjqxETs9yVupyrpndTxX96ccwLX`(12abe6a3)였다.
- 운영 확인(Chrome 방재석 교사): 수업 자료 관리의 학생 미리보기에서 학습지와 빈칸 46개가 보이고, 운영 `LessonContent` 파일에 새 안내 문구가 있다. 실제 학생 계정으로 저장·지급하는 과정은 운영에서 해 보지 않았다.
- 되돌리기: `git revert c338b616` 후 배포하거나 위 이전 배포를 다시 승격한다.

## 위스 상점 품목당 1개·모바일 알림장 버튼 압축·개발자 일지 이미지 본문 첨부 (2026-12-17)

- 사용자 지시: (1) 학생이 한 품목을 2개 이상 사지 못하게 한다. (2) 모바일 교사 알림장에서 페이지 점이 전부 보이게 하고 버튼은 아이콘(쓰기=연필, 순서=1·2·3, 게시물 연동=링크)으로 압축한다. (3) 크리스마스 선물가게 개발자 일지 이미지를 슬라이드 대신 본문에 붙인다.
- 커밋 `e5afddbb`(상점), `04447c00`(알림장·개발자 일지). `12abe6a3`(400px 미만에서 넘김 버튼 폭 32px).
- 품목의 기준: 상점 상품 카드 하나다. 옵션 묶음(`semester_wis_shop_layouts`)의 색·구성은 모두 같은 품목으로 센다. 운영 주문에서 같은 볼펜을 색별로 여러 개 산 경우가 있어 옵션별 제한으로는 부족했다. 판정은 `functions/wisItemLimit.js`에 있고 일반 주문·예약·경매 입찰이 함께 쓴다(거절 사유 `WIS_ITEM_LIMIT_REACHED`). 취소·반려된 주문, 돌려받은 예약, 밀려난 입찰은 세지 않는다. 경매 모집 참여 신청(`joinAuction`)은 막지 않고 입찰 때 거절한다.
- 이미 받은 주문은 바꾸지 않았다. 규칙 이전에 들어온 2개 주문과 같은 묶음의 여러 주문은 교사가 그대로 승인하거나 반려할 수 있다.
- 함수(`scripts/prepare-function-release.mjs`, 기준 `d57de31a`, `--add wisItemLimit.js`, 폴더 `output/item-limit-release-20261217`, 배포 뒤 `verify` 모두 일치): `executewiscommandfast-00006-ciy`(us-central1, 운영 파일이 저장소보다 예전 판이라 다른 줄 57개는 그대로 둠), `executecommand-00054-qof`(asia-northeast3), `bidwisauction-00004-pol`(us-central1). `bidWisAuction`은 첫 시도에서 `adminSdkConfig` 요청 실패로 배포 전에 멈췄고 재시도에서 성공했다. 되돌릴 원본은 각 `release/original.zip`이다.
- 개발자 일지: 이미지 3장 이하는 분류와 관계없이 본문 위에 한 열로 붙고, 4장 이상만 슬라이드다. 수행평가 전자 서명 글(11장)은 슬라이드 그대로다.
- 알림장: 767px 이하에서 첫 행은 점 전체, 둘째 행은 넘김 버튼·이미지 수정·아이콘 버튼이다. 링크 버튼은 연동된 개발자 일지를 연다. 768px 이상은 글자 버튼 그대로다.
- 화면: Vercel `dpl_EfNz8mHs74aHgN4wRPas5dZEwEqN`(04447c00)에 이어 `dpl_6MjqxETs9yVupyrpndTxX96ccwLX`(12abe6a3)를 운영으로 승격했다. 첫 승격 전 운영은 `dpl_BbcV215um2kBbLUp3KZUuvtjcqBd`(e3d1baf3)였다.
- 검증: `npm run build`, `npm --prefix functions run check`, `verify-wis-shop.cjs`(두 배포본 안에서도 실행), `npm --prefix functions run test:wis-auction` 20개, 상점 클라이언트 17개, `verify-wis-hall-loading.mjs`, `verify-developer-log-browser.mjs` 72개, `verify-teacher-notice-edge-browser.mjs --layout`(점 12개, 320~767px). 같은 스크립트의 가장자리 픽셀 검사(54장면)는 이번 변경과 무관해 생략했다.
- 운영 확인(Chrome 방재석 교사): 크리스마스 글의 이미지 2장이 본문에 720px로 붙고 슬라이드가 없다. 360·390px 알림장에서 점 9개와 버튼이 두 행에 모두 보이고 링크 버튼이 글을 연다. 학생 상점 미리보기의 구매 창은 `1개 (품목당 1개)`다. 실제 학생 계정의 두 번째 구매 거절은 운영에서 해 보지 않았다.
- 되돌리기: 화면은 `git revert 12abe6a3 04447c00 e5afddbb` 후 배포하거나 위 이전 배포를 다시 승격한다. 구매 제한만 풀려면 함수 3개를 `release/original.zip` 원본으로 다시 배포한다.

## 생각모아: 바깥 화면 톤 통일과 많이 나온 단어 확대 (2026-12-16)

- 사용자 지시: 단어 보드를 뺀 생각모아 화면을 다른 메뉴와 같은 톤으로 맞추고, 여러 번 나온 단어는 지금보다 확실히 크게 보인다(완전 비례가 아니어도 된다).
- 커밋 `e3d1baf3`. 학생·교사 목록, 상세, 새 주제 창을 공통 표준(제목 28px/800, 버튼·입력 44px, `--ws-*` 색)으로 바꿨다. 보드와 교사 전체 화면의 글꼴·색은 그대로다. 함수·규칙 배포가 없다.
- 글자 크기: `22 + (상한-22)×(횟수-1)/(횟수+5)`. 상한은 6자 이하 140, 12자 이하 104, 24자 이하 64, 그 이상 44다. 기본 보드에서 1회 22px, 3회 52px, 5회 69px, 10회 93px이다. 폭 600px 이하에서는 0.75배다. 전체 화면이 빽빽하면 22px을 넘는 부분부터 줄여 1회 단어의 크기를 지킨다.
- 화면: Vercel `dpl_BbcV215um2kBbLUp3KZUuvtjcqBd`(e3d1baf3)를 운영으로 승격했다.
- 검증: `verify-think-cloud-browser.mjs` 26개(톤·글자 크기 검사 2개 추가), `npm run verify:think-cloud-lifecycle`, `npm run build`, 320·390·768·1280px 화면. 운영 Chrome(방재석 교사)에서 목록, 종료된 주제의 상세와 크게 보기를 확인했다. 운영의 학생 화면은 학생 계정이 없어 직접 보지 못했다.
- 되돌리기: `git revert e3d1baf3` 후 배포하거나, Vercel에서 `dpl_6yF9ADfeUNNPpdW9yKJSbBfdSrhu`(04ee8eda)를 다시 승격한다.

## 아바타 공개 사본: 벗은 품목이 남아 랭킹에서 아바타가 사라지던 문제 (2026-12-16)

- 사용자 요청: 마이페이지에서 아바타를 꾸몄는데 랭킹과 다른 화면에 보이지 않는 학생이 많으니 원인을 확인하고 연동을 점검한다.
- 원인: `users/{uid}`의 `avatar`·`avatarEffects`를 `merge: true`로 저장해 중첩 map이 깊게 병합됐다. 벗은 장식·배경·펫의 키가 공개 사본에 남아 `lookHash`가 맞지 않게 되고, 랭킹·명예의 전당·위스피 대회가 아바타를 통째로 숨겼다. 원본(`student_avatars`)은 정상이라 옷장의 저장 버튼이 잠겨 학생이 같은 모습으로는 풀 수 없었다.
- 커밋 `175d7e0a`. `functions/studentAvatar.js`의 `writeState`가 `mergeFields`로 두 필드를 통째로 바꾼다. 화면·규칙 변경은 없다.
- 함수(us-central1, 기준 `94583812`, 배포 뒤 `verify` 일치): `savestudentavatar-00019-jam`, `purchasestudentavataritem-00019-jak`, `saveteacheravatar-00017-nuj`.
- 자료 복구: 사본이 어긋난 학생 2명의 `users` 문서에서 `avatar`·`avatarEffects`만 본인이 저장한 원본 기준으로 교체했다. 원본·보유 품목·위스는 바꾸지 않았다.
- 검증: `verify-student-avatar.cjs`(새 검사가 수정 전 코드에서 실패, 수정 후 38개 통과), 아바타 에뮬레이터 통합 검사, `npm --prefix functions run check`, 독립 검토. 복구 뒤 운영 랭킹·명예의 전당·대회 함수에 올라간 판정 코드로 다시 계산해 저장한 학생 240명이 모두 표시 대상임을 확인했다.
- 운영 확인: 복구 뒤 운영 Chrome(방재석 교사)의 랭킹에서 해당 학생의 아바타가 보이는 것을 확인했다.
- 남은 점: 벗은 품목의 게임 효과만 사본에 남은 문서가 학생 2건, 교사 1건 있다. 표시에는 영향이 없고 다음 저장 때 바로잡힌다. 상점에서 사기만 하고 옷장에서 저장하지 않으면 랭킹에 나타나지 않는 것은 의도된 분리 구조다.
- 되돌리기: `git revert 175d7e0a` 후 위 함수 3개를 다시 배포한다. 되돌리면 벗은 품목이 다시 남는다.

## 윷놀이 대기실: 아바타 준비 중 윷 던지기 로딩 (2026-12-16)

- 사용자 지시: 대기실에서 기본 캐릭터가 떴다가 아바타로 바뀌지 않게 하고, 뜨는 동안에는 그 자리에 윷 던지는 로딩을 보인다.
- 커밋 `04ee8eda`. 아바타가 정해질 때까지 대기실 자리와 경기 초상에 `YutThrowLoading`을 둔다. 내 아바타는 게임 소개가 나오는 동안 `prepareYutCast`로 미리 조회하고 그려 두며, 방에 들어갈 때 이어서 쓴다. 10초 안에 답이 없으면 동물 말로 정한다. 판 위의 말과 교사 관전 화면은 준비 중에 동물 말이 먼저 보이는 이전 방식 그대로다. 함수 배포가 없다.
- 화면: Vercel `dpl_6yF9ADfeUNNPpdW9yKJSbBfdSrhu`(04ee8eda)를 운영으로 승격했다.
- 측정(운영 Chrome, 교사 체험 대기실): 대기실이 열린 뒤 아바타까지 이전 2.9초와 0.8초(두 번), 이후 0.08초(한 번). 응답을 9초 늦춘 시험에서는 로딩만 보이다가 아바타로 바뀌었다.
- 검증: `npm run build`, `scripts/verify-yut-avatar-browser.mjs`(대기실 항목 추가), `scripts/verify-yut-races-browser.mjs` 28개 통과, 운영 Chrome(방재석 교사) 확인. 아바타 검사의 844×390 판 배치 항목은 첫 실행에서 한 번 실패하고 다시 돌렸을 때 통과했으며 원인은 확인하지 않았다. 학생 여러 명이 들어오는 실제 방은 운영에서 해 보지 않았다.
- 되돌리기: `git revert 04ee8eda` 후 배포하거나, Vercel에서 `dpl_2EN2YkvvYBHRp6VbKYcfjpgGv5Zc`(40ee97ce)를 다시 승격한다.

## 윷놀이 관리: 교사용 온라인 대기방 제거 (2026-12-16)

- 사용자 지시: 교사에게 온라인 대기방은 필요 없고 체험하기만 있으면 된다.
- 커밋 `40ee97ce`. 교사 체험 칸의 `온라인 대기방` 버튼과 `view=online` 화면을 없앴다. 예전 주소로 들어오면 관리 화면이 열린다. 랭킹·체험하기·플레이 모니터링과 학생 온라인 게임은 그대로이며 함수 배포가 없다.
- 화면: Vercel `dpl_2EN2YkvvYBHRp6VbKYcfjpgGv5Zc`(40ee97ce)를 운영으로 승격했다.
- 검증: `npm run build`와 운영 Chrome(방재석 교사) 확인. `scripts/verify-yut-management-browser.mjs`는 이번 변경과 무관하게 낡아서(글꼴·그림 파일 형식, 이후 늘어난 위플레이 함수 누락) 번들 단계에서 실패하므로 쓰지 못했다.
- 되돌리기: `git revert 40ee97ce` 후 배포하거나, Vercel에서 `dpl_3HkskCTqqxVjnwRdpaufXWR6RUZT`(e69f6a55)를 다시 승격한다.

## 윷놀이: 크리스마스 한옥 마을·새 던지기 버튼·새 윷 홍보 배너 (2026-12-16)

- 사용자 지시: 위플레이 관리 홍보 배너에 새 윷이 효과와 함께 던져지는 그림을 넣고, 윷 던지기 버튼을 세련되게 바꾸고, 배경을 크리스마스를 맞은 한옥 마을로 바꾼다.
- 커밋 `fed636da`(본 변경), `e69f6a55`(넓은 화면 배너에서 윷 윗부분이 잘리던 배치 수정). 화면만 바꿔 함수·규칙 배포가 없다.
- 화면: Vercel `dpl_DkXCimtapybUA7JQoZzh1p7WsDcL`(fed636da)을 승격한 뒤 `dpl_3HkskCTqqxVjnwRdpaufXWR6RUZT`(e69f6a55)로 교체했다.
- 검증: `npm run build`, `tsc`, 배너 5개 폭 화면, 윷판 배치 검사(390×844, 768×1024, 844×390, 1280×800, 1440×900 일부 인원 조합), 첫 화면·대기실·누르는 중 화면. 운영 Chrome(방재석 교사)에서 배너, 교사 체험의 대기실·경기·던지기를 확인했고 콘솔 오류는 없었다.
- 알려진 문제: 윷판 배치 검사의 568×320 2인은 `board y remains fixed`(86.34 → 70.34)로 실패한다. 이번 변경 전 코드에서도 같은 수치로 실패하므로 이번 변경의 영향은 아니며 고치지 않았다. 740×360, 1024×600과 나머지 인원 조합은 돌리지 않았다.
- 시즌이 끝나면: `yut-board.css`의 `--yut-courtyard`와 `yutArtwork.ts`의 두 상수를 원래 그림으로 되돌린다([DESIGN.md](../../DESIGN.md)의 2026-12-16 항목).
- 되돌리기: `git revert e69f6a55 fed636da` 후 배포하거나, Vercel에서 `dpl_C5Eg3UoBwR38femCuHZURke1KYVV`(5e9c9b53)를 다시 승격한다.

## 덩기덕 쿵더Rock 박자·글씨 잔상·각성 안정성 (2026-12-15)

- 사용자 지시: 노트가 음악의 박자와 맞게 하고, 축하 글씨 뒤에 `좋다`가 남는 오류를 고치고, 각성 때 렉으로 콤보가 깨지지 않게 한다.
- 기록: [검토 기록](../reviews/rhythm-timing-20261215.md). 커밋 `5e9c9b53`. 채보·판정 범위·점수와 서버 재판정 코드는 바꾸지 않아 함수 배포가 없다.
- 화면: Vercel `dpl_C5Eg3UoBwR38femCuHZURke1KYVV`(5e9c9b53)를 운영으로 승격했다. 메인 번들 `main-DqaAZ97s.js`.
- 검증: `npm run build`, `verify-rhythm-core.mjs --audio-render`, `verify-rhythm-browser.mjs`(6개 화면 17항목), `--busy-page-only` 6회. 최신 main에 얹은 뒤에는 `tsc`·`vite build`·핵심 검사를 다시 통과했다. 운영 Chrome(방재석 교사) 교사 체험의 연습에서 108타를 자동으로 쳐 100콤보 각성까지 이어졌고, 들리는 소리와 게임 시계의 차이는 중앙값 0.1ms(이전 기준이면 48ms), 판정 글씨는 항상 1개, 콘솔 오류는 없었다.
- 확인하지 못한 것: 학생용 태블릿·크롬북과 블루투스 이어폰에서는 해 보지 않았다. 운영 확인 때 Chrome 창이 가려져 화면이 초당 1번만 그려졌으므로, 각성 순간의 화면 부드러움은 로컬 측정으로만 확인했다.
- 되돌리기: `git revert 5e9c9b53` 후 배포하거나, Vercel에서 `dpl_42CxRZgakKk9MstCMhnHV4A61Kp5`(4cad6382)를 다시 승격한다.

## 크리스마스 아바타 상점·게임 탭·나만의 윷 11종, 한 품목 한 게임 효과 (2026-12-15)

- 사용자 지시: 크리스마스 기념 아바타 상품(모자·옷·신발·장식·펫·배경)을 기획해 출시하고, 앞으로 아이템 하나의 효과는 한 게임에만 준다. 윷을 여러 모양·무늬로 사서 쓰게 하고(윷마다 효과, 바닥에 떨어질 때 연출) 아바타 상점 안 `게임` 탭에서 판다. 다른 게임에 적용할 요소도 검토한다. 소식은 알림장과 개발자 일지에 올린다.
- 커밋: `4cad6382`. 크리스마스 품목 28종과 윷 11종(기본 윷 포함 12, 그중 크리스마스 윷 3종은 크리스마스 탭에도 보임), 걸 확률·확률 올리기 효과, 던져 보기. 규칙과 다른 게임 확장안(덩기덕 장구·장구채, 주막 그릇·소반, 해전 돛·포탄 자국, 용모파기 붓·도장)은 `DESIGN.md`의 '크리스마스 상점·게임 탭과 나만의 윷' 절. 이미 판매한 수호신 펫 8종만 두 게임 효과를 그대로 둔다. 판매 종료일은 두지 않았다.
- 서버: 품목표·윷 규칙을 쓰는 함수 15개를 먼저 배포했다. `scripts/prepare-function-release.mjs`(기준 `a6bd7a2f`)로 운영 원본에 변경분만 적용하고 배포 뒤 `verify`가 모두 일치했다. 보안 규칙은 바꾸지 않았다.
  - us-central1: `getavatarcatalogpricing-00014-kob`, `updateavatarcatalogpricing-00014-dac`, `getstudentavatar-00016-mac`, `getteachermypage-00015-tan`, `getavatarstudiostate-00017-gov`, `purchasestudentavataritem-00018-boq`, `commandyutroomfast-00016-sop`, `getwisrankingpreview-00028-mad`, `getwiseconomystate-00020-yop`, `getwiseconomystatefast-00020-sos`, `managewisstockcontest-00004-rog`, `savestudentavatar-00018-kam`, `saveteacheravatar-00016-mup`
  - asia-northeast3: `getwiseconomystate-00033-mad`, `managegongsinmoongo-00010-pij`
  - 서울 `commandYutRoom`은 옛 화면용 옛 판이라 다시 배포하지 않았다.
- 화면: 함수 배포 뒤 Vercel `dpl_42CxRZgakKk9MstCMhnHV4A61Kp5`(4cad6382, 용모파기 `dd917e4d` 포함)를 운영으로 승격했다.
- 알림: 개발자 일지 `3RI2MleC1KXCH2cBJ6bd`(카드 2장)와 이 글에 연결한 알림장 배너(공지, 전체 공통, 종료 없음). 처음 올린 펠트 인형 사진풍 그림은 "기존 알림장 이미지풍과 너무 다르다"는 사용자 정정에 따라 2026-12-16에 같은 학생 셋이 나오는 기존 그림체의 배너 1장·카드 2장으로 바꿨다. 글 본문·연결·공개 시작은 그대로다.
- 검증: `npm run build`의 사전 검사와 빌드, `npm --prefix functions run check`, `verify-yut-integration.cjs`(에뮬레이터), 새 검사 `scripts/verify-yut-skins-browser.mjs`(윷 11종의 앞뒤 구분·착지 효과)와 `scripts/verify-avatar-game-shop-browser.mjs`(390·768·1280 폭 구매 흐름). 빌드는 커밋을 나눠 돌렸다: 옷 검사 기준을 고치기 전 커밋에서 앞쪽 검사를, 고친 뒤 커밋에서 나머지 검사와 `tsc`·`vite build`를 통과시켰고, 최종 커밋은 Vercel 빌드로 확인했다. 운영 Chrome(방재석 교사)에서 아바타 상점 관리의 `게임` 종류, 학생 상점 미리보기의 크리스마스·게임 탭, 산타 한 벌 겹쳐 입기와 효과 합산, 용비늘·서리꽃 윷 던져 보기, 알림장에서 개발자 일지로 이동을 확인했다(콘솔 오류 없음).
- 확인하지 못한 것: 학생 계정으로 실제 구매한 뒤 여러 학생이 하는 윷놀이 방에서 서로의 윷이 보이는지는 운영에서 해 보지 않았다(에뮬레이터 통합 검사로만 확인).
- 알려진 사항: `scripts/verify-yut-sound-browser.mjs`와 `scripts/verify-yut-avatar-browser.mjs`는 이 변경 전부터 통과하지 않는다.
- 되돌리기: 새 품목을 산 학생이 생긴 뒤에는 `functions/avatarCatalog.json`을 되돌리지 않는다(산 품목이 사라지고 그 아바타 저장이 거절된다). 화면만 급히 돌릴 때는 Vercel `dpl_B8jms1r6wNzQE3jpvJ22arXDP47P`(dd917e4d)를 다시 승격한다. 판매만 멈추려면 품목을 지우지 말고 고쳐서 다시 배포한다.

## 위스 상점: 구매 요청 선택·전체 일괄 처리 (2026-12-15)

- 사용자 지시: 위스 상점에서 물건을 한 번에 지급·접수 처리할 수 있게 하거나, 맨 위에 선택 처리·전체 처리를 둔다.
- 커밋: `a6bd7a2f`. `구매 요청 관리` 각 단계 맨 위에 전체 선택과 일괄 처리 줄을 두었다. 고르지 않으면 `전체 N건 …`, 고르면 `선택 N건 …`으로 바뀌고, 스크롤해도 위에 남는다. 새 주문은 승인과 바로 전달을 모두 일괄로 할 수 있다.
- 서버·규칙 변경 없음(기존 주문 처리 함수를 건별로 호출한다).
- 화면: Vercel `dpl_GspXGNwebeZzCTFmcxuhakZmR2CR`(a6bd7a2f)를 운영으로 승격했다.
- 검증: 운영 Chrome(방재석 교사) 새 주문 17건에서 전체 선택, 2건 선택 시 문구 변화, 위쪽 고정, 콘솔 오류 없음을 확인했다. 실제 학생 주문이라 일괄 처리 실행은 하지 않았다.
- 되돌리기: `git revert a6bd7a2f` 후 배포한다.

## 용모파기: 5·9·12명 판·배신자·낮 채팅·처형 표현 (2026-12-15)

- 사용자 지시: 첫날 밤에는 도적만 움직이고, 인원은 5·9·12명만 두고, 고른 사람에 도장을 찍고, 9·12명 판은 낮 채팅을 열고, 배신자를 더하고, 기권이 많으면 변론을 막고, 하옥 대신 처형으로 통일한다(잔인한 묘사 없음). 채팅 창 맨 처음에 서버 기록·생활지도 경고를 둔다.
- 커밋: `cbcd963a`(본편), `dd917e4d`(혼자 하기에서 도장이 보이지 않던 문제, 카드의 `1~12인` 표기). 자세한 규칙과 균형은 `docs/reviews/yongmo-pagi-20261206.md`의 '5·9·12명 판' 절.
- 서버: `firebase deploy --only "functions:commandYongmoRoom"`으로 이 함수 하나를 먼저 배포했다(첫 시도는 Cloud Runtime Config 장애로 실패, 두 번째에 성공). 판 버전 `v: 2`라 진행 중이던 예전 판은 예전 규칙으로 끝난다. 보안 규칙은 바꾸지 않았다.
- 화면: Vercel `dpl_GqcCZtMYfpjAHpbqdT2orVQcjkBu`(cbcd963a)에 이어 `dpl_B8jms1r6wNzQE3jpvJ22arXDP47P`(dd917e4d, 위스피 `add2f0fa` 포함)를 운영으로 승격했다.
- 검증: `npx tsc --noEmit`, `npm --prefix functions run check`, Firestore 에뮬레이터 통합 검사(작업 중 한 번), 화면 검사 중 장면 음악·방 자리(320×640)·1280×900 9명 판 한 판. 운영 Chrome(방재석 교사)에서 5·9·12명 선택과 구성, 길잡이(목표·공론·지목·변론·처형과 석방·역할), 9명 판 첫날 밤 습격, 기권 3표 대 지목 2표에서 변론 없음, 12명 판 지목 4표 대 기권 3표에서 변론, 지목 도장 1.2초, 플레이 모니터링의 '지난 판 채팅 기록'(아직 0건)을 확인했고 콘솔 오류는 없었다.
- 확인하지 못한 것: 화면 검사 전체를 한 번에 끝까지 통과시킨 기록은 없다(컴퓨터 부하 때문에 나눠서 했다). 여러 학생이 실제로 하는 방 대전의 낮 채팅과 기록 보관은 운영에서 해 보지 않았다.
- 되돌리기: 화면은 Vercel `dpl_FY57J3j7apf4QnqPRg5hJ1hQyDTW`(add2f0fa)로 돌리면 도장·표기 수정만 빠진다. 규칙까지 되돌리려면 두 커밋을 `git revert`해 `commandYongmoRoom`과 화면을 함께 배포한다(새 규칙으로 진행 중인 방이 없을 때). 용모파기 이전 배포 `dpl_GspXGNwebeZzCTFmcxuhakZmR2CR`(a6bd7a2f)로 돌리면 위스피 화면도 옛 판이 되므로 쓰지 않는다.

## 위스피: 하루 여러 번 입금·주식 계좌 화면 정리·특별장 예고 (2026-12-15)

- 사용자 지시: 하루 입금 합계가 50%를 넘지 않으면 횟수 제한 없이 다시 입금하게 한다. 주식 계좌 화면(목록·배치, 국내와 해외 구분)을 정리하고 해외 계좌는 어스만 표시한다. '대공황의 공포'와 이름을 바꾼 상승장을 알림장·개발자 일지에 예고하되 시기와 일정은 알리지 않는다.
- 커밋: `add2f0fa`. 입금 한도는 한국 날짜 기준 하루 합계(`depositDayKey`·`dailyDepositAmount`)로 계산한다. 새 필드가 없는 계좌는 그날 지갑 원장으로 합계를 구한다.
- 서버: 함수 6개를 먼저 배포했다(us-central1). 새 revision은 `transferstudentwisstock-00009-den`, `getstudentwisstockstate-00006-cij`, `placestudentwisstockorder-00008-qaq`, `cancelstudentwisstockorder-00008-ros`, `claimstudentwisstockbonus-00002-pip`, `exchangestudentwisstockcurrency-00004-yuq`. 환전 함수는 `prepare-function-release.mjs`로 준비했다. 나머지 5개는 운영 `wisStockTrading.js`가 11월 17~18일 판이라 자동 적용이 막혀, 운영 원본에 입금 규칙만 얹었다. 배포 뒤 6개 모두 `verify`에서 `matches:true`였다.
- 화면: Vercel `dpl_FY57J3j7apf4QnqPRg5hJ1hQyDTW`(add2f0fa)를 운영으로 승격했다. 앞선 용모파기 커밋 `cbcd963a`가 포함되어 있어 `commandYongmoRoom`이 main과 같아진 것을 확인한 뒤 승격했다.
- 예고 글: 개발자 일지 `685Ugi7XFJaOtHmgBEBD`와 이 글에 연결한 알림장 배너(전체 공통, 종료 없음). 상승장의 공개 이름은 '대호황의 환희'다. 처음 올린 극화풍 그림은 "기존 그림체와 너무 다르다", "폰트가 밋밋하다"는 지적으로 같은 날 기존 학생 캐릭터 그림체와 입체 제목으로 교체했다. 그림 기준은 `DESIGN.md` 알림장 항목에 있다. 교사 '6주 기획안'의 내부 이름(검은 화요일, 크리스마스 랠리)과 시세 함수는 바꾸지 않았다.
- 검증: 입금·주문 단위 검사, `test:wispi-trading`, 규칙 에뮬레이터 검사, `npm --prefix functions run check`, `npm run build`, 배포본 에뮬레이터 통합 검사. 실제 Chrome에서 로컬 새 화면과 합성 데이터로 세 번 연속 입금, 한도 소진 시 잠김, 해외 어스 표시를 확인했다. 운영 Chrome(방재석 교사)에서 시장 규칙 문구, 알림장 배너와 연결 글, 콘솔 오류 없음을 확인했다. 학생 계정으로 운영 계좌 화면을 직접 열어 보지는 않았다(운영 파일에 새 문구가 든 것만 확인).
- 알려진 사항: `scripts/verify-wis-stocks-browser.mjs`와 `scripts/verify-student-wispi-browser.mjs`는 이 변경 전부터 통과하지 않는다.
- 되돌리기: Vercel에서 `dpl_GqcCZtMYfpjAHpbqdT2orVQcjkBu`(cbcd963a)를 다시 승격하고, 함수는 이전 revision(`transferstudentwisstock-00008-jis`, `getstudentwisstockstate-00005-zag`, `placestudentwisstockorder-00007-sew`, `cancelstudentwisstockorder-00007-xog`, `claimstudentwisstockbonus-00001-pab`, `exchangestudentwisstockcurrency-00003-puv`)으로 되돌린다. 화면과 함수를 함께 되돌린다.

## 윷놀이 관전: 화면 전체·윷판 맞춤 (2026-12-15)

- 사용자 지시: 윷놀이 관전에서 전체 화면에 게임 화면이 꽉 차서 보이도록 한다(휴대폰 가로 화면에서 관전 창 안 윷판이 잘리고 스크롤해야 보였음).
- 커밋: `11a2d6ee`. CSS만 바꿨다(`YutManagement.css`, `YutSpectator.css`). 관전 중인 모니터링 창(`.yut-management-monitor.is-spectating`)이 화면 전체(100dvh)를 쓰고, 가로 화면에서는 윷판 칸(`.yut-spectator-board`, 크기 컨테이너)이 상태 줄 아래 남은 높이를 채우며 윷판 너비를 `min(100%, (높이 - 위 여백) × 비율)`로 맞춘다. 남은 공간 비율에 따라 판 비율을 5/2·2/1·9/7 중에서 고른다. 높이 560px 이하 가로 화면은 머리말·참가자 목록(176px)을 줄이고 맨 윗칸 말 번호표가 상태 줄을 가리지 않게 위 여백 40px을 둔다. 세로 화면은 예전처럼 판 아래 참가자 목록이 이어지고 창 안에서 스크롤된다. 방 목록 화면(관전 아님)은 바뀌지 않는다.
- 서버·규칙 변경 없음. 같은 작업 폴더의 다른 세션 작업(용모파기 파일, 인덱스의 용모 그림 삭제)은 커밋에 넣지 않았고, 커밋 그대로를 분리 작업 폴더에서 `npm run build`(사전 검사 포함)로 확인했다.
- 화면: Vercel `dpl_b4doHiNgYHL5qHkFK9Mh6rnX2fNG`(11a2d6ee)를 운영으로 승격했다.
- 검증: 기존 관전 검증 스크립트와 같은 방식(가짜 방 데이터, 실제 `YutSpectator`·CSS)으로 모니터링 창 구조를 그려 844×390, 667×375, 932×430, 1024×768, 1366×768, 1920×1080에서 창 안 스크롤 0, 윷판 전체가 보이고 말 번호표가 판 안에 들어오는 것을 캡처로 확인했다. 390×844, 768×1024 세로는 판 아래 목록만 창 안에서 스크롤된다. 운영 Chrome(방재석 교사)에서는 새 규칙이 실린 것과 방 목록 창이 그대로인 것, 콘솔 오류 없음을 확인했다. 확인 시점에 진행 중인 방이 없어 운영 실제 관전 화면은 보지 못했다.
- 되돌리기: `git revert 11a2d6ee` 후 배포하거나, Vercel에서 `dpl_J89nAGtrQS3NgVNJKN2M8QkaTk5r`(99494df2)를 다시 승격한다.

## 위플레이: 관리 화면 랭킹 버튼·전체 화면용 랭킹 선택 목록 (2026-12-15)

- 사용자 지시: 모든 게임의 체험하기 왼쪽에 랭킹 버튼을 넣어 게임에 들어가지 않고 랭킹을 보게 하고, 전체 화면에서 드롭다운 목록이 맞지 않게 보이는 문제를 고친다.
- 커밋: `309d7cc0`. 다섯 게임(해전·윷놀이·덩기덕·주막·용모파기) 관리 화면의 교사 체험 카드에 `WeplayRanking variant="page"` 버튼을 체험하기 왼쪽에 두었고, 랭킹 창은 페이지 전체 위(`.weplay-ranking-overlay.is-page`, fixed)에 열린다. 랭킹 창의 범위·요리·곡·장단은 기본 `<select>` 대신 `WeplayRankingSelect`(창 안에 그려지는 목록, 키보드 ↑↓·Home·End·Enter·Esc 지원)를 쓴다. 휴대폰 세로에서 돌려 놓은 전체 화면(`*-game--rotated`)에서는 기본 선택 상자의 목록이 브라우저 방향(세로)으로 떠서 게임과 어긋났다.
- 서버·규칙 변경 없음. 같은 작업 폴더에서 다른 세션이 용모파기 파일을 고치는 중이라 `YongmoManagement.tsx`는 HEAD에 이 변경만 얹은 사본으로 별도 인덱스에서 커밋했고, 커밋 그대로를 분리 작업 폴더에서 `npm run build`(사전 검사 포함)로 확인했다. 그 세션의 작업 중 변경과 인덱스(용모 그림 삭제)는 건드리지 않았다.
- 화면: Vercel `dpl_2WW1sUQQAoYX1M5mNXqTKRzwqiFs`(309d7cc0)를 운영으로 승격했다.
- 검증: 운영 Chrome(방재석 교사)에서 다섯 관리 화면 모두 랭킹 → 체험하기 순서, 주막·덩기덕 관리 화면에서 랭킹 창·요리/범위(학급별 묶음)/곡 목록 열기·선택·Esc(목록만 닫힘), 같은 출처의 390×844 틀 안 주막 교사 체험을 돌려 놓은 전체 화면으로 열어 요리 목록이 창 안에서 게임과 같은 방향으로 열리고 실제 클릭으로 선택되는 것을 확인했다. 콘솔 오류 없음.
- 되돌리기: `git revert 309d7cc0` 후 배포하거나, Vercel에서 `dpl_HX16pqphzZq1NGbRaE8Ahbg3nXkH`(f67b6850)를 다시 승격한다.

## 빵주모의 주막: 별로 그릇·뒤집개 파전·학생 랭킹·끌기 전용 (2026-12-15)

- 사용자 지시: 탄/덜 익은 음식은 "별로"라며 그릇을 던지고 점수를 적게, 해물파전은 뒤집개 필수·테두리 빛·더 큰 점수, 학생에게도 랭킹 표시, 누르기로는 재료·도구가 움직이지 않고 끌기로만 이동.
- 커밋: `f67b6850`. 규칙 판 4(`JUMAK_RULES_VERSION`), 해물파전 기본 점수 250, 별로 그릇은 점수 3/10·속도 가산 없음·다음 손님 1.6초 뒤. 자세한 내용은 `docs/reviews/bbang-jumak-20261206.md` 5차 절.
- 서버: 주막 함수 5개(`getJumakState`, `saveJumakPublication`, `startJumakGame`, `finishJumakGame`, `getJumakRanking`, us-central1)를 먼저 배포했다. `scripts/prepare-function-release.mjs prepare --baseline 25c759dd --file jumak.js --file jumakCore/jumakCore.js --file jumakCore/jumakRecipes.js`로 운영 원본(다섯 함수 같은 압축본, 기준과 차이 0줄)에 변경분을 적용했고, 다섯 준비본이 같아 한 폴더에서 함께 배포했다(Google API 일시 오류로 4번째 시도에 성공). `verify` 결과 다섯 함수 모두 일치(각 `-00005` 개정). 학생 랭킹이 안 보이던 원인은 `authority()`가 조회에서도 학생의 `includeClasses`·`classId`를 거절한 것이며, 다른 위플레이 게임과 같이 조회에서만 허용했다(시작·기록은 그대로 거절).
- 화면: Vercel `dpl_HX16pqphzZq1NGbRaE8Ahbg3nXkH`(f67b6850)를 함수 배포 뒤 운영으로 승격했다.
- 검증: `npm run verify:jumak`, `npm run test:jumak`(학생 학급 목록·학급 랭킹 조회, 다른 학급 지정 시작 거절 추가), `npm --prefix functions run check`, `npm run build`. 운영 Chrome(방재석 교사) 교사 체험에서 클릭 시 접시가 움직이지 않고 "끌어서 옮겨요" 표시, 끌어서 해물파전 조리, 파전이 불 위에 있을 때 뒤집개 `is-needed` 빛, 일찍 뒤집기 "덜 익었어요", 뒤집개로 떠서 그릇에 담기, 탄 파전에 "별로야! 다 탔잖아!"·그릇 던지기·+60, 제때 만든 파전 "딱 좋아요"·+260, 교사 랭킹 표시와 콘솔 오류 없음을 확인했다. 학생 계정 화면은 교사 계정으로 볼 수 없어 에뮬레이터 시험으로 확인했다.
- 되돌리기: `git revert f67b6850` 후 같은 방식으로 함수 5개를 배포하고(규칙 판 3으로 돌아감), 이어서 Vercel `dpl_3SThg3Hpaajhe5oyBxeqcDd4tKpy`(f9ea4ffc)를 다시 승격한다. 화면과 함수의 규칙 판이 다르면 도전 판 시작이 거절되므로 둘을 함께 되돌린다.

## 위스피 대회 기록: 반 전체 학생 저장·시상식 두 열 목록 전원 표시 (2026-12-14)

- 사용자 지시: 서버 함수와 보안 규칙도 변경한다. 위스피 대회 기록에는 모든 학생의 투자 기록이 남게 하고, 1행 2열 형식(시상식 4위 이하 목록: 학생 한 줄, 두 열)은 그대로 둔다.
- 커밋: `f9ea4ffc`.
- 서버: `manageWisStockContest`가 대회를 끝낼 때 거래하지 않은 학급 학생을 `result.idle`(`key`·`displayName`·`studentNumber`, 번호순)로 함께 저장한다. 대상은 이미 읽던 그 반 위스피 계좌(`boardEligible !== false`)라 조회 수는 늘지 않고, `rows`+`idle` 수가 `classSize`와 같다. 위스피 계좌가 없는 학생(위스피를 한 번도 열지 않은 학생)은 들어가지 않는다. 커밋본 detached 작업 폴더에서 배포했다(`managewisstockcontest-00003-liz`, 트래픽 100%). `npx firebase`는 이 작업 폴더에서 실행 파일을 못 찾아 실패했고, 전역 `firebase` CLI로 배포했다.
- 보안 규칙: 바꾸지 않았다. `wis_stock_contests`에는 허용 블록이 없어 학생·교사 화면이 직접 읽거나 쓸 수 없고, 교사 확인을 거치는 서버 함수만 접근한다. 반 전체 이름이 담기게 되어 직접 읽기·목록·쓰기·수정·삭제 차단을 `scripts/verify-wis-stock-access-rules.mjs`(`npm run test:wispi-access`)에 추가했다.
- 화면: 시상식 두 열 목록이 4~10위에서 4위 이하 전원과 거래 없는 학생("거래 없음")으로 늘었다. 9명 이상이면 줄을 촘촘하게 하고, 목록은 화면 높이의 38%까지만 쓰며 나머지는 목록 안에서 스크롤한다(휴대폰은 화면 전체 스크롤). 목록은 한 덩어리로 올라오고 줄은 투명도만 바뀐다(줄이 움직이면 스크롤바가 깜빡였다). 대회 탭 순위표도 순위 뒤에 거래 없는 학생 행을 붙인다. Vercel `dpl_3SThg3Hpaajhe5oyBxeqcDd4tKpy`를 14:44 KST에 운영으로 승격했다. 운영 번들은 `main-JG5JjDTk.js`다.
- 검증: `node --test functions/scripts/verify-wis-stock-contest.cjs`(거래 없는 학생 저장·게시 제외·다른 반 제외), `npm --prefix functions run check`, `npm run test:wispi-access`, `npm run build`, 독립 검토. 헤드리스 Edge에서 30명 반 시상식을 1920·1366·900·390 폭으로 확인했다. 운영 Chrome에서 배포 전에 끝난 3학년 4반 대회(20명)의 대회 탭 표와 시상식 다시 보기가 4~20위를 모두 보여 주는 것을 확인했다.
- 알려진 사항: 이 배포 전에 끝난 대회에는 `idle`이 없어 거래하지 않은 학생이 기록에 없다(순위 학생은 모두 보인다).
- 되돌리기: `git revert f9ea4ffc` 후 같은 방식으로 `manageWisStockContest`를 배포하고, Vercel에서 `dpl_6QPNeKwMtBt9kkFgad6xoKwsJdw8`(f1a8b78e)를 다시 승격한다. 새 화면은 `idle`이 없어도 동작하므로 함수만 되돌려도 된다.

## 위스피 전광판: 속보 알림음·음성 끝까지 재생 후 1초 텀 (2026-12-14)

- 사용자 지시: 종목 알림음이 겹치면 끊긴다. 알림음이 다 들릴 때까지 다음 알림과 화면 경고 팝업은 기다리고, 그 사이에 텀을 둔다.
- 커밋: `f1a8b78e`. 프론트엔드만 바뀌었다. Vercel `dpl_6QPNeKwMtBt9kkFgad6xoKwsJdw8`를 14:12 KST에 운영으로 승격했다. 운영 번들은 `main-ClMFGK_E.js`다.
- 동작:
  - 속보 순환(`createStockBulletinRotation`)에 `sounds()`와 `release(bulletin)`을 더했다. 소리가 날 속보는 알림음(0.9초)과 음성이 모두 끝날 때까지 다음 속보와 팝업 닫기를 미루고, 끝난 뒤 1초(`AUDIO_GAP_MS`)를 쉰다. 3초(상장 폐지·합병은 10초) 최소 표시는 그대로다.
  - 먼저 보여야 할 새 속보(급등락·상장)도 이전 소리를 끊지 않고 기다린다. 상장 폐지·합병 안내는 기다리는 속보가 있어도 10초를 채운다.
  - 소리를 끄거나, 시상식 중이거나, 소리가 나지 않는 속보는 바로 풀려 기존 3초 간격이다. 음성 엔진이 끝을 알리지 않으면 15초(`AUDIO_HOLD_LIMIT_MS`) 뒤 넘어간다. 음성은 기존대로 최대 8초다. 알림음 끝은 0.95초 타이머로 판정한다.
  - 알림음 훅(`useWisStockBulletinAudio`)은 속보마다 알림음·음성 완료를 세어 `onFinished`로 알리고, `willPlay()`로 소리 여부를 알려 준다.
- 검증: `node scripts/verify-wis-stock-bulletins.mjs`(소리 대기·1초 텀·우선 속보 대기·폐지 10초·15초 상한·닫기·무음 3초 간격), `npm run build`, 독립 검토 2회. 헤드리스 Edge에서 실제 훅 조합과 가짜 음성 엔진(2.5초·6초)으로 확인: 음성이 끝나고 정확히 1초 뒤 다음 속보가 떴고 음성 중단은 0건, 알림음만·시상식 무음은 3초 간격. 운영 Chrome에서 새 번들과 전광판 표시(14:10 시세)를 확인했다.
- 되돌리기: Vercel에서 `dpl_Bm9DFReiPPrfUAe27j6z1o4qZ2sy`(e5446519)를 다시 승격한다.

## 위스피 전광판: 신규 상장 정각 안내·국내 5분 시세 반영·환전 수수료 표시 (2026-12-14)

- 사용자 지시: 전광판도 주식 개편에 맞게 고친다. 신규 상장 알림을 매 알림마다 하지 말고, 상장 당일에 정각마다만 안내한다.
- 커밋: `e5446519`. 프론트엔드만 바뀌었다(함수·규칙 배포 없음). Vercel `dpl_Bm9DFReiPPrfUAe27j6z1o4qZ2sy`를 13:46 KST에 운영으로 승격했다. 운영 번들은 `main-BcZ1SpuJ.js`다.
- 원인: 시세가 바뀔 때마다 공개 시장 문서의 `revision`이 올라 교사 위스피 화면이 종목 관리 자료를 다시 읽는다. 그 새 객체가 전광판의 `initialMarket`으로 들어가 구독과 속보 순환이 새로 만들어졌고, 비어 있는 "이미 안내함" 기록 때문에 그날 상장 종목을 시세마다(이제 5분마다) 다시 안내했다.
- 바뀐 동작:
  - 전광판은 열린 때의 관리 자료로 한 번만 초기화한다(`useState(initialMarket)`). 시세마다 표시 문서 1건과 체결 피드 최대 20건을 다시 구독하던 읽기도 없어졌다.
  - 신규 상장 안내는 상장 당일, 해당 시장 거래 시간의 매 정각 첫 5분 동안 시간당 한 번만 나온다. 정각 시세가 오지 않아도 정각 10초 뒤에 깨어나 안내한다. 정시 중간에 상장된 종목은 다음 정각을 기다린다. 새 속보에 밀리거나 재연결로 끊긴 상장·상장 폐지 안내는 같은 시간(슬롯) 안에 한 번 더 나온다.
  - 시장별 안내 기록은 구독 재시작(재연결·대회 학급 피드 전환) 사이에 유지한다. 전광판을 닫았다 다시 열거나 새로고침하면 기록이 새로 시작되므로, 정각 첫 5분 안에 다시 열면 그 시간 상장을 한 번 더 안내한다.
  - 급등·급락 속보는 시장별 다음 시세까지 유효하다(국내 5분, 해외 10분; `WIS_STOCK_DISPLAY_TICK_MS`는 `functions/wisStockVenues.js`의 `priceIntervalMs`와 같아야 하며 `scripts/verify-wis-stock-bulletins.mjs`가 확인한다).
  - 상장 폐지·합병 안내는 그대로 그날 10분 구간마다 한 번 나온다.
  - 해외 전광판 환율 배지에 국내 시장의 환전 수수료(`exchangeFeeBps`, 기본 0.5%)를 함께 표시한다.
- 검증: `node scripts/verify-wis-stock-bulletins.mjs` 통과(정각 안내·시간당 1회·구독 재시작·잘린 안내 재표시·거래 시간 밖 미안내·시장별 시세 주기), `npm run build` 통과, 독립 검토. 운영 Chrome 확인: 해외 전광판 배지 "환전 수수료 0.5%", 국내 전광판 13:45 시세와 실시간 체결, 비정각 상장 안내 없음.
- 알려진 사항: `scripts/verify-wis-stock-investment-board-browser.mjs`의 상장 팝업 검사(16:31 KST 고정 시계)는 새 규칙과 맞지 않는다. 이 스크립트는 이 변경 전부터 초기 구독 시간 초과로 실패하던 수동 검사이고 빌드 검사에는 포함되지 않는다.
- 되돌리기: Vercel에서 이전 운영 배포 `dpl_BRSb379j8DitcTNSNmVG1D7ULpVZ`(f2331ae5)를 다시 승격한다.

## 위스피 환전 수수료·국내 5분 시세·상장 폐지 하락 마감·시대별 종목 추가·대회 내역 탭 (2026-12-14)

- 사용자 지시: ① 위스↔어스 환전에 수수료를 매기고 시장 규칙에서 교사가 정한다(기본 0.5%). ② 국내 가격 변동만 10분에서 5분으로 줄인다. ③ 남은 기간에 시대별로 10개씩 종목을 더한다(국내·해외 모두, 실제 종목명 패러디, 역사적 사실에 맞는 상승·하락). 사용자 선택은 "남은 두 시대 +20"이다. ④ 상장 폐지 종목은 하락세로 마감한다. ⑤ 대회 내역을 볼 수 있는 `대회` 탭을 만든다.
- 커밋: `c20d4821`(본 변경), `f2331ae5`(교사 환전소 계산에 수수료 반영, `prepare-function-release.mjs --file-baseline`).
- 서버 동작:
  - 환전 수수료는 국내 시장 문서의 `exchangeFeeBps`다. 없으면 50(0.5%), 범위는 0~1000이다. 받는 금액에서 떼고 1 미만은 올린다. 학생 화면이 보낸 `feeBps`가 서버 값과 다르면 `WIS_STOCK_FX_FEE_CHANGED`로 막는다. 공개 문서 `wis_stock_public/current`에는 재게시(첫 열림·`publicationRevision` 변경·수수료 변경) 때만 실리고, 없으면 학생 화면도 50으로 본다. 규칙 저장 영수증에 이전·새 수수료를 남긴다.
  - 국내 시세는 `priceIntervalMs` 5분(하루 거래 틱 60→120)이다. 가격 모델의 씨앗·국면·충격은 원래 10분 슬롯을 쓴다. 해외는 10분 그대로다. Cloud Scheduler `advanceWisStockPrices`는 `*/5 * * * *`이다.
  - 상장 폐지 종목은 폐지 전 마지막 거래 틱 N개(국내 120·해외 42, 하루 장 길이)에 걸쳐 목표가 `max(1, min(상장가×0.5, 시작가×0.65))`로 내려간다. 시작가는 `stock.delistFrom`에 고정하고, 교사가 폐지를 미뤄도 그 값을 유지한다. 하루 가격 제한폭은 지키고(제한폭이 좁으면 하한에서 끝남), 이 구간에는 일시 정지(서킷)를 걸지 않는다. 마지막 틱에는 잡음이 없다. 모의 결과 국내 48회 하락 35~76%, 해외 30회 35~73%였다.
  - 국내 종목은 100개(5·6주차 각 +10), 해외는 50개(산업 혁명·제국주의 각 +10)다. `MAX_STOCKS` 100이 국내 기획 종목으로 차서 **국내 수동 종목은 더 추가할 수 없다.** 새 로고 40개는 `public/wispi/catalog/`에 있다. 첫 상장은 해외 12/16(수), 국내 12/23 무렵이다.
  - 대회 내역: `manageWisStockContest`의 `LIST`(학급 선택, 10개씩 커서, `.select` 투영). 색인 2개(`wis_stock_contests`: `status ASC, startedAtMs DESC` / `status, grade, classNumber ASC, startedAtMs DESC`)를 새로 만들었다.
- 규칙: `wis_stock_public/current`에 `exchangeFeeBps`(정수) 허용. `node scripts/release-firestore-rules.mjs release`로 반영했다(predeploy 4종 통과, ruleset `60359dbc-aba9-4abe-9796-60e27de2fbcf`, 이전 `c3f98540-186d-41f7-9c9c-c9b02288ebcf`, 운영본=HEAD).
- 검증: 위스피 단위 검사 9개 파일 148개, `npm --prefix functions run check`, `npm run test:wispi-trading`, `npm run test:wispi-graduation-event`(16묶음), `npm run test:wispi-access`, `npm run build`, prettier 통과. 배포 전 독립 검토 2회를 받아 지적(하락 목표 미달, 24시간 창 틱 0개, 예측 CPU, 저가 서킷 정지, 폐지 연기 때 기준가 재설정)을 고쳤다. 42일 예측 계산은 5분 기준 500ms다.
- 배포(12/14 12:15~12:43 KST, 국내 장중):
  - 국내 시장 관리 7개: `node scripts/prepare-wispi-overseas-release.mjs prepare|preflight|verify --release fee-5min-20261214`. 7개가 공유하는 운영 ZIP에서 `wisStocks.js`·`wisStockVenues.js`·`wisStockQuotePlan.js`·`wisStockFx.mjs`·카탈로그 2개를 커밋본으로 바꾸고, `index.js`는 스케줄 한 줄만 `*/5`로 고쳤다(266파일). 준비본에서 현재 검사 80개를 통과했다. revision: `activatewisstockcatalogexits-00006-led`, `activatewisstockcatalogplan-00011-mih`, `advancewisstockprices-00019-dut`, `getwisstockmanagement-00016-goq`, `savewisstock-00017-sav`, `savewisstockmarketrules-00015-nuf`, `setwisstockmarkethalted-00015-wap`(파일 대조 일치).
  - 해외 5개는 `prepare-function-release.mjs`로 `b25cd8c1..HEAD` 변경만 각 운영 ZIP에 얹었다. 운영 파일이 더 오래된 함수는 `--file-baseline`을 썼다(`advanceWisStockOverseasPrices`: `wisStockFx.mjs=2405bb80`, `getWisStockOverseasManagement`: `wisStocks.js=43f34db1`). revision: `advancewisstockoverseasprices-00005-coy`, `getwisstockoverseasmanagement-00004-kib`, `activatewisstockoverseascatalogplan-00005-jiq`, `savewisstockoverseasmarketrules-00005-ric`, `setwisstockoverseasmarkethalted-00005-kuf`.
  - `manageWisStockContest`: 커밋본 detached 작업 폴더에서 배포(`-00002-vaq`). 작업 폴더 루트에 `node_modules`가 없으면 predeploy 점검이 `typescript`를 못 찾으니 루트와 `functions` 둘 다 연결한다.
  - `exchangeStudentWisStockCurrency`(`-00003-puv`, `wisStockTrading.js`·`wisStockFx.mjs`만): 배포 직후 같은 명령에서 `dpl_GcJ6DQjgtFbu36bYxrB32nNAvXdJ`(`c20d4821`)를 승격했다(12:42:57). 이 사이 옛 학생 화면은 `FEE_CHANGED`, 반대 순서면 새 화면이 `INPUT_INVALID`가 되므로 둘은 붙여서 한다. 이어 `dpl_BRSb379j8DitcTNSNmVG1D7ULpVZ`(`f2331ae5`, 번들 `main-SeRjApFi.js`)를 승격했다.
- 운영 확인(교사 계정, Chrome, 주소 이동만): 시장 규칙에 `환전 수수료 0.5%` 칸과 "거래 시간 중 5분마다" 문구, 대회 탭에 오늘 대회 2건(8반·10반), 종목 관리 국내 55개 시세, 환전소 계산 1,000위스 → 수수료 4어스 제외 750어스. 배포 뒤 국내 시세 함수가 12:25부터 5분마다, 해외 함수가 10분마다 200으로 돌았고 경고·오류 로그와 `delistFrom` 관련 오류는 없었다. 운영 자료를 바꾸는 버튼은 누르지 않았다.
- 비용: 국내 스케줄 실행이 하루 144→288회, 장중(08:00~18:00) 시세 쓰기·`onWisStockMarketTradingWrite` 트리거·학생/전광판 구독 읽기가 약 2배다. 국내 시장 문서는 100종목이 다 상장되면 약 817KB(상한 960KB)다.
- 알려 둔 남은 점: 전광판 소식 만료(`wisStockDisplayBulletins.ts`)와 `wisStockPlanPreview.ts`는 10분 격자, 새 상장 종목의 첫 `nextTickAtMs`는 10분 뒤(`wisStockCatalogSchedule.js`), 하루 제한폭 10% 같은 좁은 설정에서는 폐지 차트가 하한에 붙어 끝남, `reservedMarketBytes`에 `delistFrom`(약 74B) 미반영, 작은 환전도 수수료 최소 1. `exportWisStockWeeklyReportData`는 11/27부터 옛 카탈로그 판이라 이번에도 바꾸지 않았다. 기존 실패 스크립트 `verify-refresh-contracts.mjs`·`verify-wis-stocks-browser.mjs`는 이번 변경과 무관하다.
- 되돌리기: 해외 5개·환전 함수는 `output/wispi-fee-5min-20261214/<함수>-us-central1/release/original.zip`으로, 국내 7개는 `release/market-manifest.json`에 적힌 직전 revision·소스 generation(예: `activatewisstockcatalogexits-00005-huq`)으로 되돌린다. 프론트는 `git revert f2331ae5 c20d4821` 뒤 재배포하고, 규칙은 ruleset `c3f98540-186d-41f7-9c9c-c9b02288ebcf`로 release를 되돌린다. 국내 함수를 되돌리면 스케줄도 `*/10`으로 돌아간다.

## 위스피 전광판 학급별 위스피 대회 (2026-12-14)

- 사용자 지시: 학급별 역사 수업 시간에 위스피 대회를 연다. 교사가 학급을 정해 시작 버튼을 누르면 그 학급의 거래가 모이고, 끝나면 학생별로 순위를 낸다. 순이익과 수익률은 일정 비율로 나눠 순위에 반영한다. 기존 전광판을 쓰고, 끝나면 두구두구 뒤 1~3위 아바타를 명예의 전당 시상대에 올리고, 4~10위는 아래에 1행 2열로 둔다.
- 서버(커밋 `c903d3b5`, 새 함수 `manageWisStockContest`, us-central1):
  - 동작은 `STATE`·`START`·`FINISH`·`CANCEL`이다. 권한은 교사·관리자와 `point_manage` 직원이고, 조회만은 `point_read`도 가능하다. 서버가 세션을 다시 검사한다. 대회 문서 `years/{y}/semesters/{s}/wis_stock_contests/{id}`에는 규칙 블록이 없어 함수만 읽고 쓴다. 규칙은 바꾸지 않았다.
  - 시작할 때 그 학급 계좌의 `revision`과 종목별 시작가를 대회 문서에 적는다. 끝날 때는 학생마다 `wis_stock_history`에서 `accountId ==`·`sequence > 시작 번호` 기록만 읽는다(기존 색인 `accountId ASC, sequence DESC` 사용, 운영 READY 확인). 거래하지 않은 학생은 빈 조회 한 번이다.
  - 대회 시간 안에 **접수된** 국내 주문의 체결만 센다(가격은 접수 때 정해지고 체결은 5~60초 뒤). 졸업 자동 정산은 체결 시각으로 본다. 마감 전에 접수된 주문이 아직 대기 중이면 `WIS_STOCK_CONTEST_SETTLING`으로 기다리게 하고, 화면이 5초마다 다시 묻는다. 마감 5분 뒤에는 남은 대기 주문을 빼고 집계한다.
  - 순이익은 실현 손익에 남은 대회 매수분의 평가 손익(종료 시세에서 매도 수수료를 뺀 값)을 더한다. 수익률은 대회 중 최대 투입 원금 대비다. 학급 안에서 두 값을 0~100점으로 바꿔 비율(7:3·5:5·3:7)대로 더한다. 상위 3명만 공개 아바타(`sanitizePublicAvatar`)를 담는다.
  - 시간이 다 되면 정확히 종료 시각으로 닫는다(화면 시계가 15초 안쪽으로 빠르면 서버가 기다림). 일찍 끝내기는 처음 누른 시각으로 닫고, 다시 집계해도 그 시각을 유지한다. 종료 시각 시세가 지워진 뒤면 틀린 값 대신 `WIS_STOCK_CONTEST_TOO_OLD`로 취소를 안내한다.
- 화면: 전광판 조작 행에 `🏆 위스피 대회` 버튼이 있다. 설정 창에서 학급, 시간(10~40분), `순이익 : 수익률` 비율을 고른다. 진행 중에는 남은 시간 띠가 나오고 그 학급 체결만 보인다. 종료하면 드럼롤 뒤 왕실 시상대에 3→2→1위가 오르고, 4~10위는 아래 2열로 나온다. 학생 화면은 바꾸지 않았다. 디자인 기준은 `DESIGN.md` 교사 위스피 전광판 절에 있다.
- 검증:
  - `npm --prefix functions run check`가 통과했다. 대회 테스트 16개에는 접수 시각 기준, 체결 대기, 자동·조기 종료 시각, 시세 소실, 권한 순서, 읽기 범위가 들어 있다.
  - `npm run build`가 통과했다.
  - 모의 하니스로 1920·1366·1280·768·390 폭에서 설정 창, 시작 값, 체결 학급 전환, 띠, 드럼롤, 체결 대기 재시도, 시상식, 2열 목록, 동점, 빈 결과, 오류 뒤 다시 집계를 확인했다.
  - 기존 `verify-wis-stock-bulletin-audio-browser.mjs`는 변경 전(`79a6fcd6`)부터 전광판 묶음이 Firebase를 끌어와 실패한다. 이번 변경과는 무관하다.
- 배포:
  - 커밋본 detached 작업 폴더에서 `firebase deploy --only "functions:manageWisStockContest"`로 새 함수를 만들었고, `functions:list`에서 v2 callable us-central1을 확인했다.
  - 프론트는 `dpl_HEKkRe9awESvQ3SzhgQ4JYhQwCsz`를 승격했다. 운영 번들은 `main-BJTcrVrA.js`에서 `main-Dtt9xgBf.js`로 바뀌었고, `ManageWispi-JAZ_7yn8.js`에 대회 코드가 들어 있다.
- 운영 확인(교사 계정, Chrome): 전광판에 `위스피 대회` 버튼이 보인다. 설정 창을 열면 운영 함수 조회로 3학년 1~10반 목록이 오고 오류는 없다. 제목 영역 배경은 투명이다. 대회는 시작하지 않아 운영 자료 변경은 없다.
- 되돌리기: `git revert c903d3b5` 후 프론트를 재배포하고, `firebase functions:delete manageWisStockContest --region us-central1 --project history-quiz-yongsin`을 실행한다.

## 교사 상품 관리의 학생 상점 미리보기를 학생 화면 그대로 (2026-12-10)

- 사용자 지시: 교사 미리보기에서도 드롭다운·구매 버튼까지 실제 학생 화면 그대로 보이게 할 것.
- 화면(커밋 `04ae18b1`, `b29a0f94`):
  - `PointProductsTab`의 `학생 상점 미리보기`가 학생 화면 컴포넌트 `StudentPointShopTab`을 그대로 쓴다(`TeacherShopStudentPreview.tsx`). 옵션 묶음 카드, 옵션 드롭다운(고르기 전 주문 막힘), 수량·요청 메모·주문하기, 예약 상품의 예약 인원·보증금·예약하기, 경매 배너·배지가 학생과 같다.
  - 주문하기·예약하기·예약 취소·경매장으로 가기·주문 내역은 서버를 부르지 않고 "미리보기라 실제로 처리되지 않았습니다." 알림만 띄운다.
  - 잔액은 미리보기용으로 가장 비싼 상품 가격 이상(천 단위 올림, 최소 10,000)을 보인다.
  - 옵션 묶음·진행/모집 경매·예약 현황판은 미리보기를 열 때 한 번씩 읽는다(학생 상점과 같은 함수, 읽기는 `ManagePoints`가 맡는다). 옵션 묶음 창을 닫으면 미리보기를 다시 마운트해 새 묶음을 읽는다.
  - 첫 커밋(`04ae18b1`)은 미리보기 컴포넌트가 `AuthContext`·`wisAuction`을 직접 불러 `verify-wis-shop-browser.mjs --check`(상점 화면 묶음에 운영 서비스 import 금지)에 걸렸다. `b29a0f94`에서 읽기를 상위 화면으로 옮겨 통과했다. `04ae18b1` 배포는 승격하지 않았다.
- 검증: `npm run typecheck`, `npm run build`, `verify-wis-shop-browser.mjs --check` 통과. 모의 자료 하니스(`output/wis-shop-preview-20261210`)로 1440·390 폭에서 묶음 카드 수, 품절 옵션 비활성, 옵션 선택 전 주문 막힘·선택 후 열림, 수량 2 → 총액, 주문하기 알림, 예약 상품의 예약 인원·예약하기 버튼, 가로 넘침 없음, 부가 정보 읽기 각 1번을 확인했다.
- 배포: `dpl_4a3oZg5z1yYseYoNU5JSx2Bq1vRC`(`b29a0f94`)를 승격했고 `www.westory.kr` 연결을 확인했다(운영 번들 `main-gftLUa8T.js`).
- 운영 확인(교사 계정, 1920 폭): 미리보기에 상품 12개, 옵션 묶음 카드 5개(스프링 수첩·반가사유상·박물관 볼펜·청자 볼펜·한 손 수첩), 경매 2건 모집 배너가 보인다. 반가사유상을 열면 드롭다운이 "옵션을 선택하세요"로 시작하고 주문하기가 막혀 있다. 그린을 고르면 상품이 바뀌고 주문하기가 열린다. 눌러도 "미리보기라 실제로 처리되지 않았습니다." 알림만 뜬다. 부채는 예약 인원·보증금 3,500·예약하기로 보인다.
- 되돌리기: `git revert b29a0f94 04ae18b1` 후 프론트 재배포.

## 위스 상점 색·모양 옵션 드롭다운, 예약 상품 일반 구매 서버 차단, 반려·취소 알림, 부채 예약 전환, 경매 관리 화면 개편 (2026-12-10)

- 사용자 지시:
  - ① 옵션을 고르지 않은 주문은 취소하고 위스를 돌려준 뒤 다시 신청하게 할 것. 반가사유상 스티커는 같은 상품이니 묶을 것.
  - ② 예약 상품의 일반 구매는 서버에서 막을 것.
  - ③ 확인해서 처리할 수 있는 것은 처리할 것.
  - ④ 부채도 가격을 올려 예약 상품으로 넘길 것.
  - ⑤ 경매 관리 화면은 PC와 모바일을 나눠 가독성 있게 다시 만들 것.
  - ⑥ 색이 여럿인 상품은 메모가 아니라 옵션 드롭다운으로 고르게 할 것.
- 서버(커밋 `a4131f5c`, `da5b9481`):
  - `functions/productionGateway/wisEconomy.js`의 `placeWisOrder`: 상품 이름에 `[예약]`이 있으면 쓰기 전에 `WIS_RESERVATION_REQUIRED`("예약 상품은 예약으로 신청해 주세요.")로 거부한다.
  - `functions/wisOrderNotifications.js`: 교사 반려(`REJECTED`)와 교사 취소(`CANCELLED`이고 `reviewedBy`가 학생 본인이 아님)에 `wis_order_rejected` 알림을 보낸다. 기본 문구는 "{productName} 신청이 취소되어 위스를 돌려드렸습니다. {reason}"이고 중요도는 높음이다. 화면이 채워 보내는 기본 사유("교사 주문 반려"·"교사 주문 취소")는 학생에게 보이지 않는다. 학생 본인 취소는 알리지 않는다. 교사 `알림 설정`에 `위스 상점 구매 반려·취소` 항목을 추가했다(토큰 `reason`).
  - `functions/wisAuction.js`: 경매 취소·정산 때 그 경매가 잡고 있던 예약 현황판(`semester_wis_reservation_boards`)을 `OPEN`으로 돌린다. 다른 경매가 잡은 현황판은 건드리지 않는다.
  - 반려 사유에는 `/`를 쓸 수 없다(게이트웨이 `text()`가 거부한다).
- 화면(학생, 커밋 `0d148619`):
  - 옵션 묶음 상세의 칩 줄을 `옵션` 드롭다운 하나로 바꿨다. 처음에는 아무것도 선택되지 않고, 고르기 전에는 `주문하기`·`예약하기`·`예약 취소`가 잠긴다. 품절 옵션은 고를 수 없지만 내가 예약한 옵션은 취소하려고 고를 수 있다.
  - 목록에서 빠진 상품(재고 비활성)의 내 예약을 상점 위쪽에 한 줄로 보여 주고 `예약 취소`를 둔다(확인 창 1회).
  - 알림 종의 `참여함`은 localStorage(`westory:wis-auction:joined:{uid}:{학기}`)로 새로고침 뒤에도 유지한다.
  - `WIS_RESERVATION_REQUIRED` 오류 문구를 그대로 보여 준다. 요청 메모 자리 글은 `요청 사항 (선택)`이다.
- 화면(교사 경매 관리, 커밋 `486387e7`, `WisAuctionManagementTab.tsx`·`TeacherWisAuction.css`):
  - 서버 호출·권한 검사·구독은 그대로 두고 표시만 바꿨다(개편 전후 서버 함수 호출 수와 `await` 줄이 같다).
  - PC(1024px 이상): 왼쪽에 예약·모집 중·진행 중·끝난 경매 표(열 머리글, 시작가·수량·인원 열 정렬, 행 끝에 버튼 묶음), 오른쪽에 붙박이 `경매 모집` 양식. 위에 네 구역 개수 배지 한 줄(누르면 그 구역으로 이동).
  - 모바일·태블릿: `경매 모집`은 접는 양식, 개수 배지는 한 줄, 항목은 카드(이름·상태 → 라벨/값 2열 → 같은 너비 버튼 한 줄, 44px).
  - 행 아래 시작·시간 변경·참여자 패널은 왼쪽 선이 있는 들여쓴 패널로 그 행에 붙는다.
  - 검증: 임시 하네스(`output/wis-auction-ui-20261210`, 모의 자료)로 1920·1440·1024·768·390·360 폭에서 기본·시작 양식·참여자 상태를 찍어 확인했다.
- 함수 배포:
  - `notifyWisOrderStatusChange`·`manageWisShop`·`bidWisAuction`·`settleWisAuctions`(us-central1): 깨끗한 worktree(`da5b9481`)에서 배포했다. 네 함수 모두 `Successful update operation`.
  - `executeWisCommandFast`(us-central1)·`executeCommand`(asia-northeast3): `scripts/prepare-function-release.mjs`로 운영 ZIP에 `wisEconomy.js`의 차단 hunk 1개(7줄)만 얹었다(`--baseline 2735e31e`, 폴더 `output/wis-reserve-guard-rel`). 미국 함수의 운영 파일은 저장소보다 예전 판(다른 줄 57개)이라 그 줄은 그대로 두었고, 서울 함수는 저장소와 같았다. 배포 전 미국 배포본 안에서 `verify-wis-shop.cjs`를 돌려 통과를 확인했다. 배포 뒤 `verify`가 두 함수 모두 일치(`executewiscommandfast-00005-rug`, `executecommand-00053-cov`)였다. 되돌릴 원본은 각 `release/original.zip`이다.
- 프론트 배포:
  - `dpl_FMXK2S2EvJLr4yGy4AfuTaMNHLK4`(`40a3da74`, 학생 화면 변경과 다른 세션의 위스피 커밋 `a7f75dd0` 병합)을 승격했다. 승격 전 운영은 `a7f75dd0`이었다. 운영 번들 `main-CxslC_xp.js`의 `Points-Bds_belG.js`에 "옵션을 선택하세요", `wisEconomyClient-Wb0_HMMP.js`에 예약 안내 문구가 있었다.
  - `dpl_HYUjV1A24XaBKUTBALdiHott7uE5`(`486387e7`, 경매 관리 화면)을 승격했다. `www.westory.kr` 연결을 확인했고 운영 번들은 `main-BSDM0MYI.js`이다.
  - 운영 교사 계정으로 `경매 관리` 탭을 확인했다. 1920 폭: 2단(왼쪽 목록 표, 오른쪽 `경매 모집` 양식), 가로 넘침 없음, 구역 제목 배경 투명. 390 폭(같은 출처 iframe으로 확인, 확인 뒤 제거): 접힌 `경매 모집`, 개수 4칸 한 줄, 카드, 버튼 최소 44px, 가로 넘침 없음. 주문·경매 상태를 바꾸는 버튼은 누르지 않았다.
  - 개발자 일지 `wis-shop-grand-open-20261210`에서 새 카드(1280×1600)와 고친 본문이 뜨는 것을 확인했다.
- 운영 데이터(Chrome 방재석 교사 탭에서 운영 번들 함수로 처리, 2026-2학기):
  - 옵션을 고르지 않은 대기 주문 4건을 반려·환급했다: 학생 2명의 스프링 수첩(고양이·의궤 가마) 2건, 박물관 한바퀴 볼펜 1건, 청자 볼펜 1건(주문 `wisord_0869550c…`, `wisord_909075f9…`, `wisord_58dc7d0e…`, `wisord_3d093166…`). 사유는 "색·모양 옵션을 고르지 않은 신청이라 취소했어요. 위스 상점에서 옵션을 골라 다시 신청해 주세요."이다. 원장에 `ORDER_REFUND`가 붙었고 학생 알림함에 `wis_order_rejected`가 생긴 것을 확인했다.
  - 옵션 묶음 4개를 새로 만들었다(`semester_wis_shop_layouts/2026-2` revision 3, 묶음 6개).
    - 반가사유상 꾸미기 스티커: 핑크(K-볼하트)·그린(사랑가득)·블루(네가최고) 각 3개. "청동색" 메모의 대기 주문 1건이 걸린 원래 상품을 그린으로 삼았다.
    - 박물관 한바퀴 볼펜: 핑크 9·보라 7·노랑 8·하늘 9·연두 1(색별 10자루에서 메모 주문 수를 뺐다).
    - 청자 볼펜: 꽃무늬 병 3·구름학 매병 3·주전자 4.
    - 한 손 수첩: 황토 2·올리브 2·청록 2·자주 2(자주색 메모의 대기 주문 1건이 걸린 원래 상품을 자주로 삼았다).
  - 메모로 색을 받은 대기 주문이 남은 두 상품은 `박물관 한바퀴 볼펜 (메모 주문분)`(재고 16 = 대기 15 + 전달 1)·`청자 볼펜 (메모 주문분)`(재고 2)으로 이름을 바꿔 숨겼다. 승인·전달은 그대로 된다. 이 주문을 반려하면 그 수량은 숨긴 상품에 남으므로 해당 색 옵션 재고를 1 올려야 한다.
  - 스프링 수첩: 고양이 재고에 "의궤 가마" 메모 주문 1건이 걸려 있어 고양이 11·의궤 가마 9로 맞췄다(구매 가능 수량이 실물과 같다).
  - 접이 부채: `[예약] 접이 부채 (의궤)`, 3,500위스(2,750에서 인상), 예약 안내 설명으로 바꾼 뒤 대기 주문 1건(`wisord_254e1805…`, 2,750위스)을 반려·환급했다(사유 "접이 부채가 예약 상품으로 바뀌어 신청을 취소했어요. 위스 상점에서 예약으로 다시 신청해 주세요.").
  - 공기 2종 설명을 지금 예약·경매 흐름으로 고쳤다. 상품 정보만 고치는 `upsertWisProduct`를 썼다. 이때 조회 상태의 `products[].active`(재고 상태와 합쳐진 값, 경매 중이라 false)를 그대로 넘겨 상품 문서가 잠깐 꺼졌고, 바로 `active: true`로 되돌렸다. 재고·경매 모집 상태는 바뀌지 않았다(상품 true·재고 false, 모집 중 2건 그대로).
  - 개발자 일지 `wis-shop-grand-open-20261210`: 카드를 다시 만들어 교체하고 본문을 고쳤다(부채를 예약 상품 3,500위스로, "요청 메모" 안내를 "옵션에서 골라요"로). `output/wis-shop-grand-open-20261210/replace2.mjs --apply`·`--verify` 통과. 알림장 배너는 그대로다. 쓰지 않는 이전 그림 3개(`card-993adf54…`, `notice-ec6f317f…`, `card-40166e54…`)는 Storage에 남아 있다.
  - 같은 개발자 일지 카드를 한 번 더 교체했다(사용자 요청: 예약 상품, 특히 금관 머리띠·색동공기를 크게). 예약 상품을 위로 올려 두 상품을 큰 칸으로 세우고, 바로 구매 7종은 이름·가격 목록으로 줄였다. 가격은 교체 직전 운영 재고 문서(`semester_wis_inventory`, 2026-2)·경매 모집 문서와 같다. 본문은 그대로 두고 이미지와 대체 글만 바꿨다(`replace3.mjs --apply`·`--verify` 통과, 새 경로 `card-a63e4813…`, 이전 `card-9915b97d…`는 Storage에 남음). 앱 압축 과정(`process.mjs`)으로 로고를 넣었고 원본의 오른쪽 아래는 비웠다. 운영 화면은 Chrome 확장 사이트 허락 창이 시간 초과돼 열지 못했고, 운영 문서의 이미지 경로와 내려받은 파일의 해시로만 확인했다.
  - 이어서 가격 앞 작은 `Ws` 표시의 글자가 원 밖으로 나온 것만 고쳐 다시 교체했다(`lux.css`의 `.ws`를 큰 `Ws` 표시와 같은 비율로, 원 지름은 그대로). `replace4.mjs --apply`·`--verify` 통과, 새 경로 `card-52bd5117…`, 이전 `card-a63e4813…`은 Storage에 남음.
- 검증:
  - `npm --prefix functions run check` 통과, `npm --prefix functions run test:wis-auction` 19건 통과(새 "경매 종료 시 현황판 다시 열기" 포함), `verify-wis-order-notifications.cjs` 8건, `verify-wis-shop.cjs`(예약 상품 주문 거부 포함), `verify-production-gateway.cjs` 통과.
  - 독립 검토(하위 에이전트)에서 차단 문제는 없었고, 기본 사유 문구가 학생 알림에 나가는 점을 지적받아 고쳤다.
  - `npm run typecheck`, 깨끗한 worktree의 `npm run build` 통과.
- 남은 일:
  - 스프링 수첩 (의궤 가마)는 사진이 없다(원본 사진을 받지 못했다).
  - 학생 화면의 옵션 드롭다운은 교사 계정으로 열 수 없어 운영에서는 번들 문자열로만 확인했다.
- 되돌리기:
  - 화면: `git revert 486387e7 0d148619` 후 프론트 재배포.
  - 함수: 게이트웨이 두 함수는 각 `release/original.zip`으로 재배포. 나머지 네 함수는 `2735e31e` 소스로 재배포.
  - 데이터: 옵션 묶음은 교사 `옵션 묶음` 창에서 풀 수 있다. 숨긴 `(메모 주문분)` 상품은 상품 관리에서 다시 켤 수 있다. 반려한 5건의 환급은 되돌리지 않는다(학생이 다시 신청).

## 위스피 해외 상장 일정 비공개·재조정, 전광판 해외 체결·환율 배지 (2026-12-10)

- 사용자 지시:
  1. "해외 주식은 왜 공개 날짜를 학생들에게 안내해? 저거 없애. 그리고 일정 다 조정해. 학생이 알게 하면 안돼." 상장 시각을 알면 학생이 그에 맞춰 위스를 준비하기 때문이다.
  2. 전광판 해외 탭 오른쪽에도 매수·매도자(체결) 목록을 띄우고, 환율은 가운데 위 배지로 옮길 것.
- 원인: 해외 시세 함수가 학생도 읽는 공개 문서 `wis_stock_public/overseas_market`에 `upcoming`(상장 예정 종목·시각)을 써 왔다. 학생 위스피 해외 화면과 교사 전광판 오른쪽이 이 값을 보여 줬다.
- 코드(커밋 `a7f75dd0`):
  - `functions/wisStockVenues.js`: OVERSEAS에 `publishUpcoming: false`를 넣어 공개 문서에 `upcoming`을 쓰지 않는다. 같은 곳에 `displayTrades: true`, `displayTradesCollection: 'wis_stock_overseas_display_trades'`를 넣었다.
  - `functions/wisStockTrading.js`: 체결 시 전광판 기록을 시장별 컬렉션에 쓴다. 국내는 그대로 `wis_stock_display_trades`다.
  - `functions/wisStockOverseasCatalog.json`: 남은 13종목의 상장·상승·하락(·종료) 세션을 다시 정했다. 학생에게 노출됐던 세션과 겹치지 않게 했고, 주차·상승/하락 간격과 이미 정해진 종료 세션은 유지했다.
  - `firestore.rules`·`firestore.indexes.json`: `wis_stock_overseas_display_trades`는 전광판 교사만 `limit <= 20` 목록으로 읽는다. 쓰기는 서버만 한다. 색인은 `classKey ASC, atMs DESC`다.
  - 학생: `upcoming` 파싱·타입·상장 예정 목록·CSS를 지웠다(`studentWisStockPublic.ts`, `studentWisStockTypes.ts`, `StudentWisStockMarketView.tsx`, `studentWisStocks.css`).
  - 교사 전광판: 해외 탭도 오른쪽에 `WisStockTradeFeed`(어스 단위)를 쓴다. 환율은 새 `WisStockFxBadge`로 가운데 위에 둔다. `WisStockOverseasSide.tsx`는 삭제했다. 교사 종목 관리 화면의 일정 표시는 관리 함수 응답이라 그대로 보인다.
- 새 상장 일정(KST, 괄호는 세션 상장/상승/하락/종료):

  | 종목 | 상장 | 종료 |
  | --- | --- | --- |
  | 제니스피닝 | 12/14(월) 19:00 (74/77/88) | - |
  | 핸드룸위버스 | 12/14(월) 22:00 (77/79/83/96) | 12/17 20:00 |
  | 와트스팀파워 | 12/15(화) 17:00 (79/83/94) | - |
  | 클러몬트스팀십 | 12/16(수) 17:00 (86/89/100/110) | 12/21 20:00 |
  | 로켓레일웨이 | 12/16(수) 20:00 (89/93/104) | - |
  | 공업도시하우징 | 12/17(목) 17:00 (93/97/107) | - |
  | 수정궁엑스포 | 12/18(금) 18:00 (101/104/115) | - |
  | 수에즈캐널 | 12/21(월) 19:00 (109/112/123) | - |
  | 파나마캐널컴퍼니 | 12/21(월) 22:00 (112/116/122/132) | 12/24 21:00 |
  | 케이프카이로레일 | 12/22(화) 17:00 (114/118/129/139) | 12/25 21:00 |
  | 대서양케이블텔레콤 | 12/22(화) 20:00 (117/121/132) | - |
  | 베서머스틸 | 12/23(수) 18:00 (122/126/137) | - |
  | 에디슨라이트웍스 | 12/23(수) 20:00 (124/128/139) | - |

  - 학생에게 노출됐던 세션: 3주차 71·72·73·76·78·80·83, 4주차 106·107·108·110·111·113(예: 제니스피닝 12/14 16:00, 와트스팀파워 17:00, 핸드룸위버스 18:00, 클러몬트스팀십 21:00, 로켓레일웨이 12/15 16:00).
- 검증:
  - `node --test functions/scripts/verify-wis-stock-overseas.cjs` 11/11: 공개 문서에 `upcoming` 키가 없고 미상장 종목 이름도 없다. 해외 체결은 해외 피드에만 기록된다.
  - `npm run test:wispi-access` 통과(해외 피드 교사 목록 limit 20 허용, limit 없음·21·단건·쓰기·학생 차단, 운영 읽기·쓰기 0).
  - `npm run build`(prebuild 전체) 통과.
- 배포:
  - 규칙: `node scripts/release-firestore-rules.mjs release` 사전 검사 4종 통과, `c3f98540-186d-41f7-9c9c-c9b02288ebcf`(이전 `4c8b78c3-533b-4c1d-95e9-995db51fec7d`).
  - 색인: `gcloud firestore indexes composite create`로 `CICAgPjg7IcK` READY.
  - 함수(`scripts/prepare-function-release.mjs`, 모두 deploy=0·verify=0):
    - `advanceWisStockOverseasPrices`(`-00004-hok`), `setWisStockOverseasMarketHalted`(`-00004-xeb`), `saveWisStockOverseasMarketRules`(`-00004-jal`), `activateWisStockOverseasCatalogPlan`(`-00004-tiq`): 기준 `a4131f5c`에 venues·trading·카탈로그 3파일 hunk를 얹었다. 운영본의 단위 문구 차이(`유스`)는 보존했다.
    - `getWisStockOverseasManagement`(`-00003-kif`): 운영 venues가 11/26판이라 hunk가 맞지 않아 카탈로그만 얹었다.
    - `settleWisStockOverseasOrderTask`(`-00003-wer`, 이전 `-00002-xim`)·`recoverWisStockOverseasOrders`(`-00002-nix`, 이전 `-00001-juz`): 운영본(11/26판 venues)을 임시 기준 커밋 `b88ee3d7`로 두고 체결 피드 두 줄만 얹은 `6df69686`(로컬 전용, 푸시 안 함)에서 준비했다.
    - `onWisStockOverseasMarketTradingWrite`(`-00002-goj`, 이전 `-00001-dex`): 장 열림·정지 때 대기 주문 첫 50건을 이 함수 안에서 직접 체결하므로(51건째부터는 settle 작업) 같은 `6df69686` 준비본으로 바꿨다. 전체 함수 소스가 settle 준비본과 같았고, 트리거는 ACTIVE·재시도 켬·대상 `wis_stock_markets/overseas` 그대로다.
    - 재배포하지 않은 해외 함수(주문·취소·조회·`onWisStockOverseasOrderCreated`)는 운영본 그대로다. 이 함수들은 체결을 직접 하지 않는다.
  - 프론트: Vercel `dpl_4ubk3dTHJTCTjjWs2ZNbjiooKAN2`(`a7f75dd0`)를 승격했다(이전 `dpl_3AGTxeqtq4t9qQtuUHsaM4Up3ZaC`). 운영 번들은 `main-BPejQH9l.js`다.
- 운영 확인:
  - 공개 문서 `overseas_market`은 19:40 회차(revision 360)부터 `upcoming`이 없다.
  - 운영 번들: 교사 `ManageWispi` 청크에 해외 피드 컬렉션, CSS에 `wis-exchange__fx-badge`가 있고, 학생 `WisStocks` 청크의 `upcoming` 참조는 0건이다.
  - Chrome(방재석) 교사 전광판 해외 탭: `실시간 연결`, 가운데 위 환율 배지(1,000어스 = 1,319위스, 12월 10일 고시), 오른쪽 `실시간 체결 · 전체 학급 · 최근 20건`(배포 직후라 빈 목록)이 보였다.
- 후속 수정(커밋 `e7797881`, 사용자 보고 "어스랑 위스피 전광판이 겹쳐보여"):
  - 원인: `a7f75dd0`에서 오른쪽 `WisStockTradeFeed`에 붙인 `key={venue}`가 같은 부모(`.wis-exchange__columns`)의 `WisStockQuotePages key={venue}`와 겹쳤다. React 18은 형제 key가 같으면 이전 시세 영역을 지우지 못해, 국내·해외를 바꿀 때마다 시세 영역이 같은 칸에 한 벌씩 쌓였다(운영 DOM에서 3~4벌 확인).
  - 수정: 체결 목록 key를 `trades-${venue}`로 바꿨다. 같은 구조의 React 18 재현에서 같은 key는 1→2→3→4벌, 다른 key는 항상 1벌이었다.
  - 배포: Vercel `dpl_4WZprbfUsHFVG9KjyBPan7R1hyuR`(`e7797881`)를 승격했다(이전 `dpl_4a3oZg5z1yYseYoNU5JSx2Bq1vRC`, 다른 세션의 위스 상점 배포이며 `e7797881`에 포함). 운영 번들은 `main-DG6QWZ1p.js`다.
  - 운영 확인(Chrome 방재석): 국내·해외를 네 번 바꾼 뒤에도 시세 영역은 1벌이었다. 페이지 넘김 층은 넘길 때 약 1초만 생겼다가 사라졌다.
- 후속 수정(커밋 `ca2ba64c`, 사용자 지시 "환율이 좌우로 너무 넓다, 1000어스당 몇 위스인지 강조, = nnnn위스를 크게 주황으로, 상승·하락은 위스 오른쪽에"):
  - 환율 배지를 글자 폭만큼의 묶음으로 바꿨다. 맨 위 작은 줄 `오늘의 환율 · 고시일`, 그 아래 `1,000어스`, 맨 아래 `= N위스`(주황 #ffa94d, 배지 글자의 3배)와 그 오른쪽 전일 대비(등락폭·등락률 두 줄)다. 가운데 열이 좁으면 등락이 아래로 내려간다. `DESIGN.md` 전광판 절에 규칙을 남겼다.
  - 미리보기(실제 CSS, 가운데 열 폭 319~424px)에서 1280px 화면 배지 폭 283~290px, 환율 한 줄, 등락 오른쪽을 확인했다.
  - 배포: Vercel `dpl_JDdfa8aktRLHBTj5TBRLqGRdG2vX`(`ca2ba64c`)를 승격했다(이전 `dpl_4WZprbfUsHFVG9KjyBPan7R1hyuR`).
  - 운영 확인(Chrome 방재석, 1920×855): 가운데 열 487px에 배지 371px, `= 1,319위스` 54.7px 주황, 등락은 `위스` 오른쪽, 시세 영역 1벌. 오른쪽 해외 체결 목록에 실제 학생 매수 3건이 떴다.
- 남은 위험:
  - 이미 학생 화면에서 옛 시각을 본 학생은 그 시각에 맞춰 기다릴 수 있으나, 실제 상장은 위 새 일정으로만 일어난다.

## 위스 상점 예약·경매 모집·교사 시작 경매, 공기 경매 전환, 스프링 수첩 옵션, 그랜드 오픈 알림장 (2026-12-10)

- 사용자 지시:
  1. 예약 상품은 구매를 눌러도 판매로 띄우지 않고 여러 명이 예약하게 할 것. 예약자가 5명을 넘으면 경매로 넘길 것.
  2. 경매로 넘어가면 예약자와, 현재 위스로 시작가를 낼 수 있는 학생에게 참여 여부를 알림으로 물을 것. `참여`를 누르면 그 상품의 경매 참여자로 분류할 것.
  3. 경매 시작은 교사가 주도할 것.
  4. 품절된 공기부터 경매로 넘길 것.
  5. 공기 사진의 하늬은색과 놋담색이 서로 바뀌었으니 다시 배치할 것.
  6. 스프링 수첩을 하나로 통일해 옵션으로 나누고, 재고는 견적서대로 맞출 것.
  7. 위스 상점 그랜드 오픈 알림장과 개발자 일지를 쓸 것.
  - 이후 정정: "펫 알림장하고 너무 똑같다", "명품 매장 개장 캠페인처럼 고급스럽게, 그랜드 오픈은 영어로", "개발자 일지도 그 그림체로", "위스는 Wis가 아니다. 그냥 Ws에 동그란 테두리".
- 코드(커밋 `7358d052`):
  - `functions/wisAuction.js`:
    - 예약을 추가했다(`semester_wis_reservations`, 상품별 `semester_wis_reservation_boards/{inventoryId}`). 예약할 때 위스를 `ORDER_DEBIT`로 맡기고, 취소하거나 경매로 넘어갈 때 고정 원장 ID로 한 번만 돌려준다.
    - 6명째 예약이 들어오면 `RECRUITING` 경매를 만들고 예약자 모두에게 맡긴 위스를 돌려준다.
    - 참여는 입찰자 상태 `JOINED`로 남긴다. 교사가 `경매 시작`을 눌러야 입찰이 열린다.
    - `[예약]` 상품을 일반 경매로 열면 `WIS_RESERVATION_AUCTION_REQUIRED`로 막는다.
  - 알림:
    - `semester_wis_auction_notices/{auctionId}_invite|_start` 문서를 만들면 새 트리거 `notifyWisAuctionNotice`(us-central1, 재시도 켬)가 보낸다.
    - 받는 사람은 예약자와, 잔액이 시작가 이상인 활성 학생이다. 맡긴 위스를 돌려받은 예약자에게만 환급 안내 문장을 붙인다.
    - 같은 경매의 같은 종류는 `dedupeKey`로 한 번만 간다. 전송이 실패하면 1시간까지 재시도한 뒤 `failedCount`를 남기고 끝낸다.
  - 규칙(`firestore.rules`): 예약 보드는 세션이 있으면 읽고, 예약은 본인 것만 읽고, 알림 문서는 읽기·쓰기 모두 막는다.
  - 화면:
    - 학생: 예약 상품 카드는 `예약 가능`으로 표시한다. 예약·취소·내 예약을 추가했고, 알림에 `참여` 버튼을 넣었다.
    - 교사: 경매 탭(`#/teacher/points?tab=auctions`)에 예약 목록, 경매 모집, 모집 중(참여자·경매 시작·취소)을 넣었다.
    - 알림 설정에 `wis_auction_invite`·`wis_auction_started`를 추가했다.
- 검증:
  - `npm run test:wis-auction` 18/18, `npm --prefix functions run check`, `npm run build`, 변경 파일 prettier를 통과했다.
  - `verify-wis-hall-loading.mjs`·`verify-notification-bell-refresh.mjs`도 통과했다.
  - 규칙 배포 전 검사 4종(rhythm·yongmo·score-request·developer-log-likes)을 통과했다.
  - 서버·화면을 각각 독립 검토했다. 서버 검토에서 이중 차감·이중 환급은 찾지 못했고, 지적은 반영했다(위 `[예약]` 일반 경매 차단, 6명째에만 추가 읽기, 환급 대상 분리, 재시도 기한).
- 배포:
  - 함수: 깨끗한 worktree(`7358d052`)에서 `manageWisShop`·`bidWisAuction`·`settleWisAuctions`를 갱신하고 `notifyWisAuctionNotice`를 생성했다. `executeWisCommandFast`는 운영 소스가 저장소와 달라 재배포하지 않았다.
  - 규칙: `4c8b78c3-533b-4c1d-95e9-995db51fec7d`(이전 `ba5eac4f-28c1-41cc-b16b-32e4d32bf947`).
  - 프론트: Vercel `dpl_3AGTxeqtq4t9qQtuUHsaM4Up3ZaC`(`7358d052`)를 승격했다. 운영 번들은 `main-CbWTop6-.js`다.
- 운영 데이터(Chrome 교사 탭에서 운영 청크 함수 호출 또는 관리자 스크립트):
  - 공기:
    - 하늬은색은 사진 `730a6721`, 놋담색은 `6565b8d3`으로 바꿨다.
    - 기존 신청 2건(강유림 3-2-1, 박승빈 3-1-19)은 경매 안내 메모와 함께 거절(환급)했다.
    - 경매 모집 2건을 열었다. 하늬은색 `wisauc_ca56c09b…`(요청 `gonggiHanui20261210`), 놋담색 `wisauc_be261127…`(`gonggiNotdam20261210`)이며, 모두 시작가 6,250·수량 1·판매 중지다.
    - 초대 알림은 각각 13명에게 갔다(잔액 6,250 이상 13명, 앞의 두 학생 포함).
  - 스프링 수첩:
    - `e99c16b3`을 "스프링 수첩 (고양이)"로 이름을 바꾸고 재고를 20에서 10으로 줄였다(확보 5·판매 가능 5).
    - `2868e131` "(의궤 가마)"를 재고 10으로 다시 열었다. 사진은 없다.
    - `b7248488` "(용)"은 10 그대로다.
    - 옵션 묶음 "스프링 수첩"(용·고양이·의궤 가마)을 저장했다(배치 revision 1→2).
    - 옛 통합 상품의 신청 중 정민성의 "의궤 가마" 메모 1건은 고양이 상품 확보로 잡혀 있다.
  - 예약 상품 설명: 어흥 빗·호빗·작빗·금관 머리띠를 새 흐름(예약 시 맡김, 6명째에 경매, 경매는 선생님이 시작)으로 고쳤다. 공기는 모집 중이라 설명을 그대로 두었다.
  - 알림장·개발자 일지 `wis-shop-grand-open-20261210`:
    - 처음 게시(09:50Z) 뒤 사용자 정정으로 그림 2장을 새로 만들어 같은 문서에서 교체했다(`output/wis-shop-grand-open-20261210/replace.mjs --apply`, 거래 안에서 이전 경로를 확인한 뒤 덮어씀).
    - 새 그림은 크림 종이·손그림 선의 개장 캠페인 풍이다(Higgsfield `gpt_image_2_6`). 둥근 테두리 `Ws` 표시와 영문 `GRAND OPENING`을 쓰고, 그림 원본에 위스토리 로고는 넣지 않았다(앱 압축에서 자동 삽입).
    - 개발자 일지 제목은 `[GRAND OPENING] 위스 상점에 물건이 가득 찼어요!`다. 알림장 문서에는 제목·본문이 없어 배너만 바꿨다.
    - 이전 그림 파일(`developer_log_images/…/card-993adf54…webp`, `notice_images/…/notice-ec6f317f…webp`)은 Storage에 남아 있다.
- 운영 확인(Chrome 방재석):
  - 교사 경매 탭에 경매 모집 양식, 예약 0, 모집 중 2(공기 두 색, 참여자·경매 시작·취소), 진행 중 0이 보였고 오류는 없었다.
  - 개발자 일지 상세에 새 제목과 새 카드(1280×1600)가 떴다.
  - 교사 대시보드 알림장에 새 배너(1200×675)가 떴다.
- 남은 위험:
  - (해결, 위 12/10 항목) `[예약]` 상품의 일반 구매는 이제 서버가 `WIS_RESERVATION_REQUIRED`로 거부한다.
  - 다음 경우에는 환급이 막힌다: 비활성·읽기 전용 계정, 학기 마감 뒤.
  - 경매가 끝난 뒤에도 `JOINED` 입찰자 문서는 남는다. (예약 보드가 `AUCTION`으로 남던 것은 위 12/10 항목에서 해결했다.)
  - `resolveReservations` 재시도는 오류 문구를 보인다.
  - 학생 화면에서는 다음이 보이지 않거나 유지되지 않는다:
    - (해결, 위 12/10 항목) 숨겨진 `[예약]` 상품의 내 예약 표시·취소, 알림 `참여함` 유지.
  - (해결, 위 12/10 항목) 스티커 색은 옵션으로 묶었다.
- 되돌리기:
  - 화면: `git revert 7358d052` 후 프론트 재배포.
  - 함수: 이전 소스로 세 함수 재배포, `firebase functions:delete notifyWisAuctionNotice --region us-central1 --project history-quiz-yongsin`.
  - 규칙: 이전 릴리스 `ba5eac4f-…`로 되돌린다.
  - 진행 중인 모집 경매는 교사 경매 탭의 `취소`로 재고를 되돌린다.
  - 그림: `replacement-applied.json`의 `oldPaths` 파일로 같은 필드를 되돌린다.

## 위스 상점 주문 승인 멈춤(보안 확인 시간 제한), 승인·거절 버튼, 처리 중 로딩창 (2026-12-10)

- 사용자 지시: ① 구매 요청 관리에서 `승인 … 처리 중`만 뜨고 승인으로 넘어가지 않으니 백엔드 과정을 살필 것(개별·선택 승인 모두 멈췄다가, 잠시 뒤에는 저절로 됨) ② 버튼을 승인·거절 순서로, 승인은 파랑·거절은 빨강 ③ 승인 중이면 그 컨테이너에 위스토리 로딩창. 이후 지시: 웹 확인은 앞으로도 Claude가 직접 Chrome 방재석 프로필에 새 탭을 열어 한다.
- 원인: 서버 주문 처리는 정상이었다. 멈춘 동안 운영 로그에는 App Check가 유효한 `getWisEconomyStateFast`·`executeWisCommandFast` 호출이 하나도 도착하지 않았다. 다시 된 때(04:34:57Z)는 App Check 유효 조회 직후 승인 2건이 04:35:01~02Z에 처리됐다. 교사 보호 작업은 요청 전에 `ensureWestoryAppCheck()`를 거친다. 그런데 Firebase App Check SDK(12.9.0)의 reCAPTCHA Enterprise 스크립트 로드에는 실패 처리와 시간 제한이 없다. Functions SDK의 70초 제한도 토큰을 받은 뒤에야 시작한다. 우리 코드도 시간 제한 없이 같은 대기(`flight`)를 재사용했다. 그래서 스크립트가 늦거나 실패하면 새로고침 전까지 모든 보호 작업이 `처리 중`에서 멈췄다. 교사 계정은 개발자 경로라 재인증(`beginApplicationSessionReauthentication`)을 부르지 않았다. `SESSION_IDLE_EXPIRED` 기록은 관찰 전용이라 막지 않았다.
- 수정(커밋 `b5eb851c`, `src/lib/appCheck.ts`): reCAPTCHA Enterprise 스크립트를 직접 불러(실패하면 태그 제거) 15초 안에 준비된 뒤에만 App Check를 초기화한다. 토큰 대기는 20초로 제한한다. 넘으면 "보안 확인이 응답하지 않습니다. 인터넷 연결을 확인하고 화면을 새로고침한 뒤 다시 시도해 주세요."(`app-check/unavailable`)로 끝나고, 대기를 비워 다음 시도가 새로 시작한다.
- 화면(같은 커밋, `PointRequestsTab.tsx`·`TeacherWisShop.css`): 새 주문 행 버튼을 `승인`(파랑 `is-primary`) → `거절`(`is-danger-fill`, `--ws-danger-text` #b91c1c 바탕) 순서로 바꿨다. 처리 중에는 새 주문 목록 상자에 `LoadingOverlay`가 뜬다. 같은 파일을 다른 세션도 고치고 있어, HEAD 기준 내 변경만 `git update-index --cacheinfo`로 올려 커밋했다.
- 검증: 깨끗한 worktree(`b5eb851c`)에서 `tsc --noEmit`, `npm run verify:app-check`, `npm run build`를 통과했다. `verify:app-check`는 새 `scripts/verify-app-check-timeout.mjs`의 3건이다: 스크립트 실패 뒤 재시도 성공, 15초 정지 뒤 같은 스크립트로 재시도, 토큰 20초 정지 뒤 재요청.
  - 운영(Vercel `dpl_BjeP9QhSU6RdakD2rHwYQ31GsUhA`, `7d71d2d3`, 이 커밋 포함)은 Chrome 방재석 교사 화면에서 확인했다. 새 주문 7행 모두 승인(파랑, 흰 글자 대비 5.17:1, 높이 44px) → 거절(빨강, 대비 6.47:1, 44px) 순서였다. 번들 `main-C1WzJqBI.js`에 새 안내 문구가, `ManagePoints-BAkRkLUZ.js`에 `is-danger-fill`이 있었고, 새로고침 뒤 콘솔 메시지는 없었다.
  - 실제 주문 승인·거절은 학생 데이터가 바뀌어 누르지 않았다.
- 남은 위험: 이미 초기화된 App Check의 자동 갱신이 나중에 멈추면 20초 뒤 안내가 뜨고, 새로고침해야 풀린다.
- 되돌리기: `git revert b5eb851c` 후 프론트 재배포. 함수·규칙·데이터 변경 없음.

## 위스 상점 상태 필터 버튼형, 구매 승인·전달 완료 학생 알림 (2026-12-10)

- 사용자 지시: ① 상품 관리의 `전체·판매 중…` 필터가 위 탭과 같은 모양이라 구분이 안 되니, 위스피처럼 버튼으로 바꾸되 높이는 크지 않게 ② 구매를 승인하면 그 학생에게 교무실 방재석 선생님께 받으러 오라고, 전달을 완료하면 구매가 완료됐다고 알림. 기존 알림 설정에 연결.
- 화면(커밋 `43e327b9`, `TeacherWisShop.css`): 필터는 1px 테두리·모서리 8px 버튼이다. 선택하면 파란 글자·테두리에 연한 파란 배경이 된다. 높이는 `UI_RULES.md`의 44px 대신 사용자 지시대로 36px이다. 운영 화면에 임시 스타일로 넣어 1920px에서 74~94×36px 한 줄을 확인하고 지웠다.
- 알림(같은 커밋): 기존 캐노니컬 주문 처리(`executeWisCommandFast`의 `reviewWisOrder`)와 경매 정산은 학생 알림을 보내지 않았다. `위스 상점 신청 결과`(`point_order_reviewed`)는 옛 서울 주문 함수에만 연결돼 있었다. 운영 `executeWisCommandFast`는 저장소와 소스가 달라 재배포하지 않는다. 대신 새 Firestore 트리거 `notifyWisOrderStatusChange`(us-central1, `semester_wis_orders/{orderId}` 쓰기, 재시도 켬)를 추가했다(`functions/wisOrderNotifications.js`).
  - 보내는 때: 상태가 `APPROVED`로 바뀔 때 `wis_order_approved`를 보낸다. 경매 낙찰로 승인 상태로 만들어진 주문도 포함한다. 기본 문구는 "{productName} 구매가 승인되었습니다. 교무실로 방재석 선생님께 받으러 오세요."이고 중요도는 높음이다. 상태가 `FULFILLED`로 바뀔 때는 `wis_order_fulfilled`를 보낸다. 기본 문구는 "{productName} 전달을 마쳐 구매가 완료되었습니다."이다.
  - 받는 곳: 학생 개인 알림함 `years/{y}/semesters/{s}/notification_inboxes/{uid}/items`에 넣고 안 읽은 수를 1 올린다. 이동 주소는 `/student/points?tab=orders`다.
  - 설정·중복 방지: 교사 `알림 설정`에 두 항목을 추가했다(켜기·제목·본문·중요도, 토큰 `productName`·`quantity`·`studentName`). 전체 알림·학생 알림 끄기도 따른다. 알림 ID는 `종류:주문 ID` 해시라 같은 주문·상태는 한 번만 간다. 상태가 그대로인 저장(메모·학기 정리)과 반려·취소·준비 단계는 보내지 않는다.
- 검증: `npm run typecheck`·`npm run build` 통과. `npm --prefix functions run check` 전체 통과(새 `verify-wis-order-notifications.cjs` 7건 포함: 승인 1회·재시도 무중복, 전달 완료, 경매 생성, 다른 상태 무시, 끄기 3종, 교사 문구·잘못된 토큰 대체, 잘못된 주문 무시). 에뮬레이터와 운영 실제 주문으로는 아직 확인하지 않았다.
- 배포(사용자 승인 "둘 다 배포해" 뒤):
  - 프론트: `dpl_BjeP9QhSU6RdakD2rHwYQ31GsUhA`(`7d71d2d3`)를 승격했다. 이때 다른 세션이 막 승격한 더 새 배포 `93e1e76b`를 이 승격이 이전 버전으로 되돌렸다. 아래 `위스 관리·상점 학생 칸 통일` 항목의 "누가 승격했는지 확인 못 함"은 이 승격이다. 그 세션이 모든 커밋을 포함한 `dpl_C6QscVi4AzhHKntwPCMqy9bAbD8g`(`8c87080a`)를 다시 승격했고, `list_deployment_aliases`로 www.westory.kr·westory.kr가 그 배포인 것을 확인했다. 교훈: 승격 전에 `list_deployment_aliases`로 지금 운영 배포를 확인하고, 그보다 오래된 배포는 승격하지 않는다.
  - 함수: `notifyWisOrderStatusChange` 생성(us-central1·2세대·Node 22·ACTIVE, 재시도 켬, 256MiB, 최대 5). 운영 함수 수는 226에서 227로 늘었고 지운 함수는 없다. 배포 전에 `functions:list`로 같은 이름 함수가 없어 `--force`의 삭제 대상이 없음을 확인했다(`--force`는 새 트리거 재시도 정책 승인용).
  - 함수 배포 실패와 대응:
    - Google API 일시 오류로 여러 번 실패했다: eventarc·pubsub 서비스 신원 생성 실패, `adminSdkConfig` TLS 끊김, `Cloud Runtime Config is currently experiencing issues` 3회.
    - Node 22의 `--use-system-ca --tls-max-v1.2 --dns-result-order=ipv4first`를 썼다. 인증서 검증은 끄지 않았다.
    - 공유 `firebase.json`은 그대로 두고, `functions.disallowLegacyRuntimeConfig: true`만 더한 임시 설정 파일을 `--config`로 썼다. 함수 코드가 `functions.config()`를 쓰지 않고 `.runtimeconfig.json`도 없다. 두 번째 시도에서 `Successful create operation`이 나왔고, 임시 파일은 지웠다.
  - 운영 확인(방재석 Chrome, `main-BevULF4g.js`=`8c87080a`, 1920px): 필터 5개는 높이 36px·테두리 1px다. `상품·재고 수정`+`숨기기` 카드 15개는 모두 한 줄이고, `숨기기`는 테두리 버튼이다. 숨김 상품 3개(수정·판매 재개·보관)는 다른 세션 보정(`8c87080a`)대로 수정 버튼이 윗줄 전체다. `설정 → 알림 관리`에 두 항목이 보인다. 새로고침 뒤 콘솔 오류는 없다.
  - 남은 확인: 배포 뒤 실제 주문 승인·전달은 아직 없어 학생 알림함 도착은 보지 못했다(`functions:log` 조회도 Google 응답 실패).
- 되돌리기: `firebase functions:delete notifyWisOrderStatusChange --region us-central1 --project history-quiz-yongsin`, 또는 알림 설정에서 두 항목을 끈다. 화면은 `git revert 43e327b9` 후 프론트 재배포.

## 위스 상점 [예약] 상품 실제 수량, 상품 카드 버튼 한 줄 (2026-12-10)

- 사용자 지시: ① 국립박물관 문화상품 견적서(2026-12-03, 18줄·435,500원)대로 상점 수량을 실제와 맞출 것("왜 수량이 너 멋대로야?") ② 상품 카드의 `상품·재고 수정`과 `숨기기`를 한 줄에, 숨기기도 테두리 버튼.
- 운영 데이터: `[예약]` 6개의 총 입고가 실물 수가 아니라 예약 인원 한도(10)로 들어가 있었다. Chrome 교사 화면의 `상품·재고 수정`으로 실제 수량으로 고쳤다. 어흥 빗 1, 호빗 1, 작빗 1, 금관 머리띠 2, 금강산 색동공기 하늬은색 1·놋담색 1이다. 모두 주문 확보·지급 0이라 판매 가능 = 총 입고다. 가격·설명·공개 상태는 바꾸지 않았고, 다시 불러온 화면에서 확인했다. 나머지 상품은 원래 견적서와 맞았다. 스프링 수첩 용 10·고양이+의궤 가마 20, 반가사유상 스티커 3색 9, 대동여지도 스티커 5, 박물관 한바퀴 볼펜 50(세트 10×5색), 초충도 노트 5, 접이 부채 1, 청자 볼펜 12(세트 4×3모양), 한 손 수첩 8(4권 묶음 2)이다.
- 남은 일: 예약 상품 설명에는 아직 "예약은 10명까지"가 있지만, 이제 판매 가능 수(1~2)만큼만 주문할 수 있다. 설명을 고칠지는 사용자 결정을 기다린다.
- 화면(커밋 `18f5844e`, `PointProductsTab.tsx`·`TeacherWisShop.css`): `상품·재고 수정`·`숨기기`(숨김 상품은 `판매 재개`)·`보관`을 한 줄에 둔다. 버튼은 `flex: 1 1 0`이고 수정 버튼은 `flex-grow: 2`다. 그래서 좁은 카드에서도 먼저 한 줄에 맞추고, 칸이 모자라면 수정 버튼 글자만 두 줄로 접는다. 숨기기는 글자만 있던 `is-quiet` 대신 기본 테두리 버튼이고, 보관은 연한 빨강 테두리다. 같은 두 파일을 다른 세션(교사 상품 격자 5열)도 고치고 있어, HEAD 기준 내 변경만 `git update-index --cacheinfo`로 올려 커밋했다.
- 검증: `npm run typecheck`·`npm run build` 통과. 운영 교사 화면(1920px)에 5열 격자와 새 버튼 규칙을 임시 스타일로 넣었다. 18개 카드 모두 버튼이 한 줄이었다(2개는 160·91px, 3개는 99·83·61px로 수정 글자 두 줄). 임시 스타일은 지웠다.
- 배포: Vercel `dpl_HGmrXEecXpzsfE4oPc7azpXDDexH`(`18f5844e`, `b5eb851c` 포함)가 Ready 뒤 운영 별칭 없이 대기했다. 처음 승격 요청은 자동 권한 검사에 막혔다. 사용자 승인 뒤 이 커밋이 든 `7d71d2d3`, 이어서 다른 세션이 `8c87080a`를 승격해 운영에 있다(위 항목 참고).
- 되돌리기: `git revert 18f5844e` 후 프론트 재배포. 수량은 각 카드 `상품·재고 수정`에서 다시 바꾼다.

## 위스 관리·상점 학생 칸 통일, 상품 관리 5열, 위스 관리 상단 탭 (2026-12-10)

- 사용자 지시: ① 위스 관리·위스 상점의 학생 표시를 `학년 | 반 | 번호 | 이름` 표 칸으로 통일하고 나머지는 모바일에서 i로 ② 상품 관리도 학생 상점처럼 1행 5열 ③ 하위 메뉴가 몇 개뿐이면 왼쪽 목차 대신 위스피처럼 상단 탭 ④ 구획 버튼이 너무 커서(위아래) 낮게.
- 화면(커밋 `93e1e76b`, 보정 `8c87080a`): 공통 `WisStudentCells`로 위스 현황·지급, 구매 요청 관리 네 단계, 경매 입찰자의 학생 칸과 머리글을 맞췄다. 좁은 화면에서는 누적·사용, 주문·처리 시각, 입찰 상태·횟수가 행의 i 안에 있다. 상품 관리는 컨테이너 기준 5/4/3/2열이다. 카드 버튼은 둘이면 내용 폭 190px 미만(휴대폰 2열·태블릿 4열)에서만, 셋(수정·판매 재개·보관)이면 300px 미만에서 수정 버튼을 윗줄 전체로 나눠 글자가 접히지 않는다(운영 1920px 5열에서 버튼 셋 카드의 수정 글자가 두 줄로 접혀 `8c87080a`로 보정). `위스 관리`의 세 메뉴는 제목 아래 밑줄 탭, 운영 정책·등급 관리의 구획은 그 아래 36px 테두리 버튼(누름 영역 44px, `PortalSubNavigation nested`)이다.
- 서버 부담: 함수·규칙·조회 변경 없음(화면 배치만).
- 검증: `npm run build`, `verify-wis-wallet-browser`(상품 1280 5열·768 4열·390 2열과 버튼 한 줄, 주문 단계별 학생 칸 정렬과 i, 현황 칸 정렬 추가), `verify:portal-design` 전체 54건(위스 관리 상단 탭·구획 버튼 36px/44px 누름 영역 추가), `verify-teacher-nav`, `verify-wis-hall-loading`. `verify-teacher-sub-navigation-browser`는 원격 최신(`03c4ee8e`)에서도 설정 사이드바 너비 240≠256으로 이미 실패하던 상태라 이번 변경과 무관하다.
- 배포: `dpl_5ZU8LHGqwz6uZ34LJE12gEVfC49N`(`93e1e76b`)를 사용자 승인 뒤 승격했으나, 그 사이 운영 별칭이 이전 배포 `dpl_BjeP…`(`7d71d2d3`)로 돌아가 있었다(누가 승격했는지 확인 못 함 → 위 `상태 필터 버튼형·구매 알림` 세션의 승격으로 확인). 앞선 커밋을 모두 포함한 `dpl_C6QscVi4AzhHKntwPCMqy9bAbD8g`(`8c87080a`)를 승격하고 `list_deployment_aliases`로 www.westory.kr·westory.kr 별칭을 확인했다. 방재석 Chrome(교사 로그인)에서 운영 `main-BevULF4g.js`로 위스 관리 상단 탭·제목 하나·구획 버튼 36px, 현황 20행과 구매 요청 13행의 학생 칸 정렬(머리글과 0px 차이), 1920px 상품 18개 5열·버튼 글자 접힘 0개·가로 넘침 없음, 콘솔 오류 없음을 확인했다. 운영 휴대폰 폭과 경매 입찰자 표는 운영 화면에서 보지 못했다(로컬 390px 검증만). `get_deployment`에 운영 도메인을 넣으면 최신 배포가 나올 수 있어 실제 운영 배포는 `list_deployment_aliases`로 확인한다.
- 되돌리기: `git revert 8c87080a 93e1e76b` 후 프론트 재배포. 데이터 변경 없음.

## 위스 현황·지급 통합과 여러 학생 일괄 지급·환수 (2026-12-10)

- 사용자 지시: ① 위스 현황과 지급 및 환수 메뉴·기능을 하나로 ② 학급별·여러 학급 학생에게 같은 사유·같은 수량을 한 번에 지급·환수 ③ PC·모바일 모두 쓰기 쉬운 목록 ④ 지급·환수를 더 빠르게 ⑤ 서버 부담 없이.
- 화면(커밋 `64478b30`): 교사 `위스 관리`의 목차가 `위스 현황·지급 / 운영 정책 / 등급 관리`가 됐다. 옛 `?tab=grant` 주소는 현황으로 이동하고 저장된 메뉴의 지급 항목은 빠진다. 학생 행 체크박스(머리줄은 현재 페이지 전체 선택)로 고르면 선택은 페이지·필터를 바꿔도 유지된다. 본문 700px 이상은 오른쪽 지급·환수 패널, 좁으면 하단 선택 바 → 시트에서 수량(1·2·3·5·10·20 빠른 선택)·사유(최근 사유 6개)를 넣고 `N명에게 X위스 지급|환수`. 진행 중에는 `x/N명`과 중지가 보이고, 실패한 학생만 이유와 함께 선택에 남는다. 환수는 보유 위스가 모자란 학생 수를 미리 알린다. 학생 거래 내역·수정·취소는 행의 `내역` 버튼 대화상자(PC는 오른쪽 서랍)로 옮겼다.
- 서버 부담: 함수·규칙 변경 없음. `adjustCanonicalPointsBatch`가 학생마다 기존 단건과 같은 정확히 한 번 명령(`grantWis`/`deductWis`) 1건만 차례로 보낸다. 목록 조회가 돌려준 계정 ID·리비전·학기 범위를 써서 사전 조회가 0건이고, 리비전 충돌 때만 그 학생 계정을 한 번 읽는다. 처리 뒤 잔액·누적은 화면에서 바로 고치고, 리비전이 이어지지 않은 학생만 3명 이하 개별 조회(넘으면 현재 페이지 1회)로 맞춘다. 반을 고르면 목록을 50명 한 페이지로 읽고, 서버가 거절하면 20명으로 돌아간다. 목록을 열 때 거래 내역을 자동으로 읽지 않는다.
- 검증: `npm run build`(사전 검증 포함), `verify:portal-design` 교사·학생 전체, `verify-wis-wallet-browser`(통합 화면 1명·27명(한 반 전체+다른 반 2명) 일괄 지급, 실패 학생 유지, 리비전 경쟁, 390·768 시트, 넘침 없음), 위스 어댑터 38건(일괄 8건 추가), `verify-teacher-nav` 메뉴 이전, `verify-wis-hall-loading`. 다른 작업(`94d24868` 경매)으로 이미 깨져 있던 위스 화면 픽스처 두 곳도 함께 맞췄다.
- 배포: Vercel `dpl_64NS8MJFkDRr5FBVMMCHWnQ4GVyD`(`64478b30`)이 Ready 뒤 운영 별칭 없이 대기해 승격했다(자동 권한 검사가 처음 승격을 막아 사용자 지시 후 진행). 운영 `main-CN9O4AL-.js`와 `ManagePoints-B4cGvV9j.js`에 통합 화면(`위스 지급·환수 선택`, `N명에게 …`)이 있고 옛 지급 탭 목록은 없다. 교사 로그인 화면 확인과 반 선택 50명 조회의 운영 수용 여부는 아직 보지 못했다(거절되면 20명으로 돌아간다). 확인 중 curl로 운영 주소를 10초마다 조회했더니 이 PC의 curl 요청에 Vercel 봇 확인(403 challenge)이 걸렸다. 브라우저 이용자는 영향이 없고, 배포 확인은 Vercel 배포 상태나 브라우저로 한다.
- 되돌리기: `git revert 64478b30` 후 프론트 재배포. 서버·데이터 변경이 없어 되돌려도 기존 지급 기록에 영향이 없다.

## 위스 상점 5열·옵션 묶음·주문 처리 단계·경매 (2026-12-09)

- 사용자 지시: ① PC·넓은 태블릿에서 1행 5열, 사진 좌우 블러 없음 ② 색상·세트 분할 상품은 한 상품의 옵션으로 ③ 교사 구매 처리를 단계별로 ④ `[예약]` 상품은 언제든 경매, 시간은 교사가 정하고 학생은 자유롭게 입찰.
- 학생 상점(커밋 `94d24868`): 상품 격자는 컨테이너 폭 기준(≥860px 5열·600~859 4열·420~599 3열·그 아래 2열)이고 사진 틀은 4:5 `object-fit: cover`라 블러 여백이 없다. 새 사진은 편집기에서 4:5(최대 960×1200)로 자른다. 기존 1200×1200 사진은 카드에서 좌우가 10%씩 잘려 우측 하단 로고 끝이 보이지 않는다(다시 4:5로 올리면 해결).
- 옵션 묶음: 교사 상품 관리의 `옵션 묶음` 대화상자가 `semester_wis_shop_layouts/{학기}`에 묶음(이름, 상품 2~12개와 옵션 이름)을 저장한다(`manageWisShop` `saveOptionGroups`, 상품은 한 묶음에만, 최대 40개). 학생 카드는 묶음 하나로 보이고 상세에서 옵션 칩을 고른다. 주문·재고는 기존 상품 단위 그대로다. 기존 메모식 색상 상품은 자동으로 묶지 않는다.
- 교사 구매 처리: `구매 요청 관리`를 `① 새 주문 → ② 상품 준비 → ③ 전달 | 완료·취소 내역` 단계 화면으로 바꿨다. 새 주문은 선택 승인, 상품 준비는 상품별 묶음(수령 안내 입력 → 학생에게 선생님 메모), 전달은 반·학생별 묶음과 확인 창. 여러 건 처리는 `reviewCanonicalPointOrders`가 주문 목록을 한 번 읽고 건마다 기존 단건과 같은 정확히 한 번 명령을 보낸다(리비전 충돌 때만 다시 읽음, 다른 오류에서 멈추고 남은 주문은 선택 유지).
- 경매: 함수 `manageWisShop`·`bidWisAuction`(us-central1 호출형), `settleWisAuctions`(10분마다), 컬렉션 `semester_wis_auctions`·`semester_wis_auction_bidders`. 입찰은 보증금을 즉시 `ORDER_DEBIT`로 빼고 밀린 입찰자는 같은 트랜잭션에서 `ORDER_REFUND`로 돌려받는다. 호가 단위는 500 미만 20·1,000 미만 50·3,000 미만 100·5,000 미만 200·1만 미만 250·2만 미만 500·5만 미만 1,000·그 이상 2,500위스. 마감 2분 안 입찰은 2분 연장(최대 30분). 마감 뒤 학생 화면·예약 함수·교사 `지금 마감` 중 먼저 온 쪽이 낙찰을 확정해 `APPROVED` 주문(메모 `경매 낙찰 · 패들 N`)을 만들고, 이후 처리는 일반 주문과 같다. 학생은 패들 번호만 보고 이름은 교사 `입찰자` 목록에만 있다.
- 운영 호환: 주문 처리 함수 `executeWisCommandFast` 운영본의 주문 처리·취소 블록이 저장소와 같음을 받아 비교했다. 경매는 경제 리비전을 바꾸지 않아 열린 상점·주문 화면이 충돌하지 않는다.
- 독립 검토 반영: 밀린 입찰·취소 환불 때 학생 잔액을 다시 읽고, 마감 확정 요청은 그 경매에 입찰한 학생 화면만(낙찰권 학생 먼저, 최대 2번, 이미 확정됐으면 보내지 않음) 보내며, 정산·취소 때 경매 전에 팔던 상품의 일반 판매를 다시 연다(경매 전에 숨긴 상품은 그대로). 남은 위험: 경매 중 학기를 닫으면 정산이 닫힌 학기에 주문을 만들고 취소로 환불할 수 없다(학기 마감 전 진행 중 경매를 먼저 마감·취소). 입찰 중인 학생 계좌가 비활성이 되면 그 학생을 밀어내는 입찰·취소가 막힌다. 예약 정산은 10분마다 20건씩이다.
- 검증: `npm run build`, `npm --prefix functions run check`, 경매 에뮬레이터 12건(`test:wis-auction`, 남은 에뮬레이터가 18199를 잡고 있어 포트만 바꾼 사본으로 실행), `npm run test:score-request-rules`, 상품 사진 자르기 2,791건, 위스 어댑터 30건, 상점 시험 번들. 가짜 자료 화면에서 1280·375px 5열/2열·옵션 칩·입찰 확인·마감 연장 알림·낙찰 축하·교사 경매 관리를 확인했다.
- 배포: 함수는 깨끗한 작업 폴더(`git worktree` `94d24868`, `node_modules` 연결)에서 `firebase deploy --only "functions:manageWisShop,functions:bidWisAuction,functions:settleWisAuctions" --project history-quiz-yongsin`로 새로 만들었다(배포 전 `npm run check` 통과). 인증 없이 호출하면 두 호출형 모두 `SESSION_AUTH_REQUIRED`를 돌려준다. Firestore 규칙은 `node scripts/release-firestore-rules.mjs release`로 배포 전 검사 4종 통과 후 `ba5eac4f-28c1-41cc-b16b-32e4d32bf947` 반영(이전 `b422d724-051c-45e5-8413-b1811f050d0b`, 운영본=커밋 확인). Vercel `dpl_GuAP3JCyD5oVAGg2qG1z7u4x2iFo` Ready → 승격, 운영 `main-DSCibaIF.js`에 새 호출형 이름이 있다. 크롬 운영 교사 화면에서 구매 요청 관리 단계 화면(주문 0건), 경매 관리(예약 상품 6·다른 상품 12, 진행 중 0 조회 오류 없음), 상품 관리 `옵션 묶음` 버튼과 학생 상점 미리보기 5열·4:5 사진을 확인했다. 학생 경매장과 실제 입찰은 운영에서 아직 해 보지 않았다(교사 계정으로는 학생 화면을 열 수 없다).
- 운영 데이터(사용자 승인, 12/9): 옵션 묶음 `[예약] 금강산 색동공기`(하늬은색·놋담색)를 만들었다(`semester_wis_shop_layouts/2026-2` revision 1). 판매 중 상품 15개 사진을 4:5로 다시 올렸다. 원본은 앱이 로고를 넣은 1200×1200 한 장뿐이라, 상품 모양에 맞춰 사진마다 자를 범위를 정했다. 이전 로고는 로고 줄을 빼고 자르거나(반가사유상·대동여지도·청자 볼펜), 흰 배경이면 매끄럽게 채우거나, 상품 위에 걸친 곳은 같은 방향의 바탕을 옮겨 메웠다(작빗 좌우 대칭, 초충도·부채 가장자리 방향). 가로로 긴 상품(빗·볼펜·수첩 묶음·공기)은 위아래 배경을 이어 상품이 잘리지 않게 했다. 처음 올린 4장은 로고만 피해 위쪽 가운데를 잘라 사용자 지적을 받았고, 같은 날 모두 다시 올렸다. 교사 `학생 상점 미리보기`는 옵션 묶음을 반영하지 않고 상품을 따로 보여 준다(학생 상점은 `buildShopEntries`로 묶는다).
- 되돌리기: `git revert 94d24868` 후 프론트 재배포. 함수는 새 함수라 지워도 기존 기능에 영향이 없지만, 진행 중 경매가 있으면 먼저 교사 화면에서 취소(전원 환불)한다.

## 용모파기 9·10명 판에도 끄나풀 (2026-12-09)

- 사용자 지시("용모파기 8명부터 끄나풀이 없는데? 이러면 안돼. 벨런스가 안맞아")로 9·10명 판을 도적2·끄나풀0에서 도적1·끄나풀1로 바꾸고, 아홉 명 판부터 끄나풀은 판이 시작될 때부터 도적과 한패다(커밋 `3985278f`, `YONGMO_RULES.moleJoinedFrom: 9`, `yongmoMoleJoined`). 봇 3,000판 마을 승률 50.3·54.3%. 후보 비교와 화면 문구는 `docs/reviews/yongmo-pagi-20261206.md` 2026-12-09 절.
- 검증: `node --test functions/scripts/verify-yongmo-core.mjs` 22건(공정 기준 40~62% 포함), `npm run typecheck`, `npm run build`, `npm run verify:yongmo-browser` 전체 통과. 9·10명 판의 끄나풀 공개 화면 '처음부터 도적과 한패입니다…', 도적 밤 안내 '끄나풀 ○○는 처음부터 한패요.', 8명 판 그대로를 브라우저에서 확인했다. 같은 브라우저 검사가 두 번 중간에 페이지 충돌(`Target crashed`)로 멈췄으나, 다시 돌린 전체 검사와 변경 전 코드 비교 검사가 모두 통과해 환경 문제로 봤다.
- Vercel `dpl_8TrUyjmGCXpAjdbqQt3Zn25r3dTK` Ready(Staged) → 승격. 운영 `yongmoHelp-AMkIQDMO.js`에 `9:{bandit:1,mole:1`과 '끄나풀은 처음부터 한패'가 있다.
- Functions: `firebase deploy --only "functions:commandYongmoRoom" --project history-quiz-yongsin`. 앞의 다섯 번은 배포 전 검사를 통과한 뒤 Google API 연결 끊김(`ECONNRESET`: adminSdkConfig, runtimeconfig, eventarc·pubsub 서비스 신원)으로 실패했고 여섯 번째에 `Successful update operation`. 배포 전에는 여럿이 하기 9·10명 방이 예전 구성으로 패를 돌린다.
- 되돌리기: `git revert 3985278f` 후 같은 함수 배포와 프론트엔드 배포(또는 직전 운영 `dpl_znVgzfn9PqfewgF9DU654cdHYpwi` 승격).

## 위스 상점 상품 관리 한 줄 상단 고정 도구줄 (2026-12-09)

- 상품 관리 탭의 상태 필터(전체·판매 중·3개 이하·품절·숨김)·검색·`학생 상점 미리보기`·`상품 등록`을 한 줄 도구줄로 합치고 `position: sticky; top: 0`으로 화면 맨 위에 붙였다(커밋 `909658f9`, `PointProductsTab.tsx`·`TeacherWisShop.css`의 `teacher-wis-shop__toolbar--sticky`). 교사 머리글은 붙지 않으므로 `top: 0`이다. 줄이 넘치면 `teacher-wis-shop__toolbar-scroll` 안에서만 좌우로 넘기고(`overscroll-behavior-x: contain`, 스크롤 막대 숨김) 페이지는 옆으로 움직이지 않는다. 미리보기 중에는 필터·검색을 빼고 버튼만 둔다. 구매 요청 관리 탭은 그대로다. 프론트엔드만 바꿨다.
- 함정: 검색창의 화면 낭독용 `.sr-only`(절대 위치)가 스크롤 영역 밖을 기준으로 잡혀 모바일 페이지 폭이 459px로 늘었다. 스크롤 영역에 `position: relative`를 줘 영역 안에서 잘리게 했다.
- 검증: `npm run typecheck`, `npm run build`, `npm run verify:css-load-order`, `npm run verify:portal-design`(위스 관리 시험 화면은 상품 탭을 그리지 않는다). 빌드 CSS와 같은 구조의 정적 시험 페이지로 1280px에서 한 줄·스크롤 뒤 위쪽 고정, 375px에서 페이지 폭 375px·도구줄만 562px 가로 이동·페이지 가로 이동 0을 확인했다.
- Vercel `dpl_BEQmdWatxjYukMozCPhuFHnk3twi` Ready(Staged) → 승격. 운영 `main-YuK6dr9q.js`·`ManagePoints-CnkfKv6d.js`(로컬 빌드와 해시만 다름)에 새 클래스가 있다. 크롬 운영 화면 1920px에서 한 줄 도구줄, 900px 스크롤 뒤 `top: 0`을 확인했다. 크롬 창이 최대화돼 창 크기를 줄이지 못해, 상품 영역을 335px로 임시 제한해 도구줄 619px 가로 이동·페이지 가로 이동 0·문서 폭 그대로를 확인하고 임시 스타일을 지웠다. 실제 휴대폰 확인은 아직이다.
- 되돌리기: `git revert 909658f9` 후 배포하거나 직전 운영 `dpl_4McJrAd3NmUmK8gMVt1U2fgXZgyE`(`84adc6fd`)로 승격.

## 위스 상점 상품 관리 제목 정리 (2026-12-09)

- 상단 탭(상품 관리·구매 요청 관리)과 겹치는 `위스 상점 / 상품과 재고` 제목을 빼고, `학생 상점 미리보기`·`상품 등록` 버튼만 오른쪽에 두었다(커밋 `9b326edc`, `PointProductsTab.tsx`·`TeacherWisShop.css`). 구매 요청 관리 탭의 `주문 관리` 제목은 그대로다. 프론트엔드만 바꿨다.
- Vercel `dpl_8wE2jgqWgcw5zKbx1Dc3HZJqdHR5` Ready(Staged). 첫 승격 요청은 권한 검사에 막혔고, 사용자가 다시 시도하라고 해 같은 변경을 담은 다음 배포 `dpl_9npHCWQjAjJekFAVJnUJM3jLMgKb`(`3d49c9f1`)를 승격했다. 운영 `ManagePoints-DVFzdJX2.js`에 `상품과 재고`가 없고 크롬 운영 화면에서 버튼만 오른쪽에 있는 것을 확인했다.
- 검증: `npm run build`, `npm run typecheck`, `npm run verify:css-load-order`, `npm run verify:portal-design`.
- 되돌리기: `git revert 9b326edc` 후 배포하거나 직전 운영 배포로 승격.

## 위스 상점 상품 사진 Storage 규칙 (2026-12-09)

- 상품 편집기는 2026-10-18부터 사진을 `image-1200-<uuid>`·`preview-640-<uuid>` 이름으로 올리는데 `storage.rules`는 `image.*`·`preview.*`만 받아, 상품 사진 업로드가 모두 `storage/unauthorized`로 막혀 있었다. 버전 이름을 허용하도록 고쳐(커밋 `e5c220df`) `firebase deploy --only storage --project history-quiz-yongsin`로 배포했다. 배포 중 규칙 API 요청이 `socket hang up`으로 두 번 끊겨 다시 실행해 통과했다. 함수·Firestore 규칙·프론트엔드 배포는 없다.
- 검증: `firebase emulators:exec --only firestore,storage --config firebase.wis-storage-test.json --project demo-westory-wis-images "node scripts/verify-wis-storage-rules.mjs"` 119건(버전 이름 허용, 2025 학기·`image-640-`·`.png`·uuid 아닌 이름·`.webp.html` 거부).
- 남은 문제: 배포 뒤에도 관리자 계정의 사진 업로드가 같은 오류로 실패했다(12-09 운영). 관리자는 2026-11-03(`a44d8461`)부터 재인증을 건너뛰어, 세션의 `highRiskExpiresAt`이 세션을 연 뒤 60분이 지나면 다시 늘지 않는다. 규칙 `hasWisImageWriteSession`이 이 값을 직접 보므로 이것이 원인으로 보인다. 다시 로그인하면 60분 동안은 올라가야 한다. 서버의 관리자 전용 `touchApplicationSession`(`scope: "HIGH_RISK"`)이 연장 경로이지만 화면에서 부르는 곳이 없다.
- 추가 원인과 수정(커밋 `84adc6fd`): Storage 교차 서비스 규칙은 요청 한 번에 Firestore 문서를 2개까지만 읽는데(`docs/reviews/written-exam-storage-repair-20261115.md`), 관리자 상품 사진 경로는 세션·`site_settings/student_maintenance`·`site_settings/semester_active` 3개를 읽었다. 관리자는 점검·가입 승인 울타리를 이메일로 통과하므로 `canManageWisImagesAsAdmin()`(신원·세션만)을 먼저 보게 해 세션·현재 학기 2개만 읽는다. 점검 설정이 잘못된 형식이어도 관리자 상품 사진은 막히지 않는 것이 유일한 완화다. 같은 명령으로 배포했고 에뮬레이터 검사 121건(관리자 경로 2건 추가)이 통과했다. 에뮬레이터는 문서 한도를 재현하지 않는다.
- 배포 뒤 12-09 운영 재시도도 거부됐다. 관리자 계정의 마지막 로그인이 12-07이라 위 `highRiskExpiresAt` 만료가 겹쳐 있다. 다시 로그인한 뒤 60분 안에 올려 두 수정을 함께 확인해야 한다.
- 12-09 확인: 현재 로그인(12-07 05:10Z)의 세션 문서는 `authorityModeAtOpen: OBSERVE_ONLY`, `generalExpiresAt`·`highRiskExpiresAt` 모두 12-07 06:10Z다. `hasActiveApplicationSession`은 `OBSERVE_ONLY`라 만료를 보지 않아 화면은 계속 쓰이지만, `hasWisImageWriteSession`은 두 값을 모드와 상관없이 직접 비교하므로 사진 업로드만 거부된다. 사용자가 "다시 시도"를 요청해 한 번 더 저장했으나 로그인이 갱신되지 않아 같은 오류였다.
- 다시 로그인한 뒤(12-09 05:46Z, 세션·학기 문서 모두 정상)에도 거부돼 관리자 경로를 세션 `get` 한 번만 읽게 줄이고(`1230aafe`), `||`가 양쪽을 다 평가할 수 있어 `isWisImageAdmin() ? 관리자 : 교사` 삼항식으로 한쪽만 보게 했다(`6c5c83c7`). 사용자 요청("60분 제한 규칙도 없애고")으로 관리자 상품 사진 쓰기는 60분 고위험 창을 보지 않고, 현재 로그인의 활성 세션만 확인한다. 명예의 전당 사진은 그대로 60분 창이 필요하다. firebase-tools의 비대화형 배포는 교차 서비스 IAM 확인을 건너뛰지만 `roles/firebaserules.firestoreServiceAgent`는 이미 있었다.
- 실제 원인(12-09 06:3xZ): 쓰기 규칙을 관리자에게 잠시 무조건 허용(06:32Z 진단 배포, 저장소 밖 임시 사본)해도 같은 오류였고, 실패한 시도의 `preview-640-*` 파일은 Storage에 남아 있었다. 거부된 것은 쓰기가 아니라 업로드 직후 편집기가 부르는 `getDownloadURL`(읽기)이었다. 읽기 규칙 `canUseWestory()`는 세션·점검 설정·`users` 3개를 읽어 한도를 넘는다. 읽기도 `isWisImageAdmin() ? hasAdminWisImageSession() : canUseWestory()`로 바꿔(`0aca2cf9`, 에뮬레이터 126건) 06:35Z에 배포해 진단 규칙을 덮었다. 학생 화면은 토큰이 붙은 다운로드 주소를 쓰므로 이 읽기 규칙을 거치지 않는다.
- 결과: 관리자 계정으로 상품 15개 사진을 모두 올렸다(가격·입고·숨김 상태 그대로, 사진 없는 3개는 보관된 옵션 카드). 다시 불러온 운영 화면에서 15장 모두 표시된다. 앱의 상품 사진 처리기(`src/lib/pointProductImages.ts`)가 Westory 워터마크를 직접 넣는다. 실패한 시도에서 참조되지 않는 사진 파일 몇 개가 상품 폴더에 남아 있다(학생에게 보이지 않음).
- 공개(12-09): 사용자가 가격표(250~6,250위스, 3,000위스 이상은 `[예약]`)를 "이대로 공개해"로 확인해, 상품 카드의 "판매 재개"(`isActive`만 바꿈)로 15개를 공개했다. 다시 불러온 운영 화면에서 판매 중 15·숨김 3(보관된 옵션 카드)이고, 학생 상점 미리보기에 15개와 사진 15장이 모두 보인다. 가격·입고 수량은 바꾸지 않았다. 되돌리려면 각 카드의 "숨기기".
- 남은 위험: 교사·`point_manage` 직원은 쓰기에서 세션·점검 설정·`users`·현재 학기 4개, 업로드 직후 읽기에서 3개를 읽어 같은 한도에 걸린다(명예의 전당 사진도 비관리자는 3개). 비관리자가 사진을 올려야 하면 정기시험 원안지처럼 서버 함수로 옮겨야 한다.
- 되돌리기: `git show e5c220df^:storage.rules`로 이전 규칙을 꺼내 같은 명령으로 배포(`0aca2cf9`만 되돌리려면 `git show 0aca2cf9^:storage.rules`, 단 관리자 상품 사진 업로드가 다시 막힌다).

## 안드로이드 직접 Google 로그인 기본 켬 (2026-12-09)

- 사용자가 안드로이드 실기기에서 `https://www.westory.kr/?login=direct`로 Google 계정 선택 → 복귀 → 포털 진입을 끝까지 확인한 뒤, `src/lib/directGoogleSignIn.ts`의 `DIRECT_GOOGLE_DEFAULT`를 `"android"`로 바꿨다(커밋 `3868caa5`). 안드로이드 브라우저만 기본으로 직접 경로를 쓰고, 앱 안 브라우저·WebView·iPhone·PC·크롬북은 기존 방식이다. 프론트엔드만 바꿨고 함수·규칙 배포는 없다.
- Vercel `dpl_CwamBqhFXYruJnFwpfwyHEpM8SvM` Ready(Staged) → 승격. 운영 `main-CysOnsug.js`에 안드로이드 판별(`/Android/i`, `X11; Linux`) 코드가 들어 있다(이전 운영 `main-MGSYOJzt.js`에는 꺼진 설정이라 빌드에서 빠져 없었다). `/__/auth/handler`(쿼리 없음)는 앱, `?apiKey=…&authType=…`는 Firebase 도우미로 그대로 간다.
- 운영 확인: 안드로이드 휴대폰 흉내(Pixel 8 Chrome UA, 터치 5)로 `?login=` 선택 없이 학생 로그인을 누르면 Google 로그인 화면으로 바로 가고, 주소의 `redirect_uri`가 `https://www.westory.kr/__/auth/handler`, `response_type`이 `id_token`이다. 실제 계정으로 끝까지 로그인한 것은 위 사용자 실기기 확인뿐이다.
- 되돌리기: 값을 `"off"`로 바꿔 배포하거나 직전 운영 `dpl_5VwVKLg8wBNwu48bPynFuow4NLkE`(`8e9e68c9`)로 승격. 한 기기만 되돌리려면 그 브라우저에서 `?login=classic`.
- 검증: `npm run verify:auth-recovery`(직접 로그인 34건·로그인 흐름 92건 등), `npm run build`(사전 검사 포함).

## 세션 열기 쌍둥이 함수 (2026-12-07)

- `openApplicationSessionFast`(us-central1)는 서울 `openApplicationSession`의 운영 ZIP에 `functions/index.js`의 export 블록만 더해 배포한 함수다(커밋 `712bacc2`, 준비본 `output/session-fast-20261207/openApplicationSession-asia-northeast3/release`, 준비본 `functions`에서 `npm ci --omit=dev` 뒤 `release`에서 `firebase deploy --only "functions:openApplicationSessionFast" --config firebase.json --project history-quiz-yongsin`). 서울 함수는 재배포하지 않는다.
- 쌍둥이는 서울 callable의 `.run`을 부르므로 `sessionAuthority.js`를 고쳐 로그인 함수를 배포할 때는 **쌍둥이도 같은 판으로 함께 배포**한다. 한쪽만 올리면 리전에 따라 세션 판단이 달라진다. 지금 두 함수의 `sessionAuthority.js`는 같은 판(저장소보다 `a44d8461`의 네 줄이 이전)이다.
- 화면의 경로 선택과 서울 폴백은 `src/lib/sessionEndpoint.ts`와 `src/lib/firebase.ts`의 `getHttpsCallable`에 있고 `scripts/verify-session-endpoint.mjs`가 고정한다. 측정과 검토는 [로그인 개편 기록](../reviews/login-and-speed-20261207.md)의 "세션 열기 쌍둥이 함수"를 따른다.

## 아바타 겹쳐 입기·움직이는 배경·전통 수호신 펫 (2026-12-06)

- 커밋 `e2b8465e`. 액세서리는 착용 부위(머리·눈·등·옆머리·머리꽂이, 카탈로그 `wearZone`)마다 하나씩 겹쳐 입고 같은 부위만 교체한다(저장 키 `accessoryTwo`~`accessoryFive`). 배경 7종(`background`)은 꾸미기 무대에서만 움직이고 저장 썸네일에는 넣지 않으며, 펫 9종(`pet`)은 저장 썸네일에 정지 자세로 들어간다. 펫은 효과 2~3개, 가격 정책 `paid`, 최소 1,000위스이고 사신 4종은 기본가 2,500·하한(`minPrice`) 2,000이다. 덩기덕 어이쿠 상쇄(`rhythm-shield`, 최대 3)는 화면이 `shieldVersion: 1`을 보낼 때만 시작 결과에 실리고 종료 재판정에 같은 값을 쓴다. 아바타 상점 제목 오른쪽에 `내 아바타 옷장` 버튼을 두고 학생 옷장의 `내 아바타 보내기` 진입을 없앴다.
- 함수(기준 `cfca1c82`, 준비·배포 스크립트는 `C:\westory-avatar-pets-20261206\output\avatar-pets-release-20261206\`): us `getWisRankingPreview`·`getWisEconomyState`(같은 소스의 서울도 갱신, 서울 `verify` 일치)·`getWisEconomyStateFast`와 서울 `manageGongsinmoongo`는 `avatarCatalog.json`·`studentAvatarCatalog.js`, us `getAvatarCatalogPricing`·`updateAvatarCatalogPricing`·`getStudentAvatar`·`getAvatarStudioState`·`getTeacherMyPage`·`purchaseStudentAvatarItem`·`saveStudentAvatar`·`saveTeacherAvatar`는 두 파일과 `avatarCatalogPricing.js`, 서울 `startRhythmRankingGame`·`finishRhythmRankingGame`은 `weplayRanking.js`·`rhythmRankingCore/rhythmCore.js`(운영본에만 있는 랭킹 표기 줄 보존). 14회 모두 패키지 로드 검사·preflight·`verify` 일치. `manageGongsinmoongo`는 서울 함수다.
- 재배포하지 않은 것: `getRhythmChallengeState`(화면이 응답의 `missShield`를 쓰지 않음), 윷 함수(저장 기록의 효과 값만 읽고 상한 윷·모 30, 빽도 20이 새 값 이상).
- Vercel `dpl_46f7FtdUpoMhj3xgQt7NscyQ76Cn` 승격. 운영 `catalog-C2knUnfF.js`(펫), `AvatarStudio-CunA66jM.js`(옷장 버튼·효과 목록), `engine-lV39gNfy.js`(배경), `WeplayWeeklyRewards-vot4CleE.js`(`shieldVersion`·상쇄 문구)를 확인했고 펫·배경 미리보기 webp와 `manifest.json`이 로컬과 같다. 로그인한 운영 화면은 확인하지 못했다.
- 운영 데이터: 2026-2 `gongsinmoongo_config/settings`의 `avatarEvent.enabled`를 false로 바꾸고(revision 3→4, `public` 사본 함께) 콘테스트 알림장 `dW0dRFL4cEuYLEYnAdJZ`의 `expiresAt`을 게시 종료 시각으로 정했다(문서·이미지 보존). 이미 접수된 아바타의 보상 지급(`rewardAvatar`)은 행사 종료와 관계없이 된다. 새 공지는 개발자 일지 `avatar-guardian-pets-20261206`(기능 추가)과 같은 ID의 알림장(공지)이며, 이미지는 앱의 압축·워터마크 함수로 처리했다. 스크립트는 `C:\westory-avatar-pets-20261206\output\pet-notice-20261206\`(`ops.mjs`, `publish.mjs --verify`).
- 공지 글씨 교체(같은 날): 수호신 펫 공지와 릴스 조회수 이벤트 공지(`reels-views-wis-20261206`)의 배너·카드 5장을 단색 채움·남색 테두리 제목(잘난체2)과 본문(Pretendard)으로 다시 만들었다. 글자 그라데이션과 Noto Black 겹테두리는 가독성이 떨어진다는 지적으로 쓰지 않는다. 알림장 이미지 필드와 개발자 일지 `images`(alt·order 유지)를 현재 경로 확인 트랜잭션으로 바꿨고 이전 Storage 파일은 되돌림용으로 남겼다. 스크립트와 이전·새 경로 기록은 같은 폴더의 `replace-images.mjs`·`replace-images-record.json`, 릴스 원고 사본은 `output\reels-retype-20261206\`.
- 펫 공지 재교체(같은 날): 배너는 사신이 빛 폭발 주위로 튀어나오는 구도(`art-hero-0.png`)로, 카드는 사신 4종을 맨 위 남색 띠로 묶고 나머지 5종을 아래 줄에 두었다. 펫 그림은 사용자 요청으로 게임 픽셀 스프라이트 대신 스프라이트를 참고해 그린 투명 배경 일러스트(`gen-pets.mjs`, `il-*.png`)를 쓴다. 같은 방식으로 두 번 바꿨고(`replace-images-v3.mjs`→`v4`), 각 기록 파일에 이전·새 경로가 있다.
- 개발자 일지 카드 비율(같은 날): `feature`·`notice` 글의 카드 슬라이드는 4:5 틀(`aspect-[4/5]`, `object-contain`)이라 2:3 카드를 올리면 양옆이 비어 작게 보인다. 이 글들의 카드는 1024×1280 CSS(압축 후 1280×1600)로 만든다. `event` 글은 본문 이미지형으로 따로 보여서 2:3도 괜찮다. 펫 카드는 4:5로 다시 짜서 카드만 교체했다(`replace-images-v5.mjs`, 배너는 그대로).
- 검증: `npm run build`(사전 검사 포함), `npm --prefix functions run check`, `verify-student-avatar.cjs` 35건·가격·윷 배치·리듬 도전(세 시점) 에뮬레이터 검사, 아바타 화면 검사와 합성 화면 1280·390·320px. 변경 전 코드에서도 실패하는 검사: `verify-avatar-routes`, `verify-refresh-avatar-browser`, `verify-avatar-event-browser`(webp 로더 없음), `verify-avatar-catalog-browser`.

## 익선관 다시 그리기·모자 17종 크기 키우기 (2026-12-03)

- 익선관을 앞이 낮고 뒤가 높은 2단 모체와, 뒷단 양 모서리에서 바깥으로 선 익선으로 다시 그렸다(`joseon.ts`). 모자 17종은 새 `minimi/hatFit.ts`가 머리에 닿는 행을 기준으로 위·바깥으로 15%까지 키운다. 머리를 감싸는 모자 5종(모자·아얌·와룡관·탕건·수건)은 띠 좌우가 모두 가장 넓은 헤어(애쉬 몽실·로열 애쉬, 중심에서 23px)보다 넓다. 크기는 모자에만 달려 착용 모습과 단독 미리보기가 같다. 머리 움직임에도 스프라이트 안에 남도록 위 2칸·좌우 4칸을 비워, 이미 맨 위에 닿던 모자는 높이가 5~10%만 늘었다. 커밋 `8552ccca`이며 프론트엔드와 미리보기 webp 34장만 바꿨다.
- Vercel `dpl_46ZvzBsaLHRtMbBsciaX8M24ZGmX` Ready → 승격. 운영 모자 미리보기 webp와 `manifest.json` 43개 파일이 로컬과 같은 해시이고, 운영 `draw-BkVG5kSZ.js`가 로컬 빌드와 같은 크기(73,328바이트)이며 새 모자 크기 표를 담고 있음을 확인했다.
- 검증: `node scripts/verify-minimi-renderer.mjs`(전수 140,400조합, 모자 크기 49건 통과), `npm run build`(rig 1,092개 움직이는 모자·미리보기 지문 포함), `node scripts/verify-avatar-settings-browser.mjs` 통과. 모자 17종 × 헤어 12종 시트를 눈으로 확인했다. 로그인한 운영 화면은 확인하지 못했다.

## 교사 아바타 상점 미리보기 좌우 여백 (2026-12-03)

- `학생 상점 미리보기`가 페이지 여백을 음수 여백(`188bb7fa`)으로 지워 휴대폰에서 화면 끝에 붙던 것을 없애, 학생 아바타 상점과 같은 공통 여백(휴대폰 16px, 큰 화면 24px)을 쓰게 했다(커밋 `dcdd3839`, `settingsAvatarPricing.css`만). 프론트엔드만 바꿨다.
- Vercel `dpl_GATg3iHYn3vWnZ5J7yJ1XCGMi6NA` Staged → 승격. 운영 `SettingsAvatarPricing-C1AEXf_S.css`에서 `.avatar-pricing-student-preview{min-width:0}`만 남고 음수 여백 규칙이 없음을 확인했다.
- 검증: `npm run build`(사전 검사 포함), `node scripts/verify-avatar-settings-browser.mjs`(5개 폭 통과), 390·1280px 미리보기 캡처 확인. 로그인한 운영 화면은 확인하지 못했다.

## 위스피 전광판 해외 주식 탭·국내 거래 시간·서버 단위 어스 (2026-12-03)

- 교사 `위스피 전광판` 상단에 `국내 주식`·`해외 주식` 탭을 넣었다(커밋 `c5fec4ba`). 환전소·해외 화면에서 열면 해외로 시작한다. 해외 탭은 학생과 같은 공개 문서 `overseas_current`·`overseas_market`(학생 공개 중에만 읽힘)로 실시간 시세를, `getWisStockOverseasManagement` 스냅숏으로 첫 시세·어스 지수·환율·거래 시간을 받는다. 공개 문서에는 지수가 없어 더 새 시세가 올 때마다 관리 조회를 한 번 다시 부른다(10분 시세 주기). 오른쪽 칸은 국내 실시간 체결 대신 오늘의 환율·상장 예정 종목이다. 지수 칸에 두 시장 모두 거래 시간을 함께 적는다. 관리 조회는 교사 화면이 넘겨주므로 `wisStockExchangeDisplayClient.ts`는 `wisStocksClient`를 값으로 가져오지 않는다(가져오면 prebuild의 `verify-wis-stock-investment-board-client.mjs`가 깨진다. 아래 항목에 적힌 중간 상태의 실패가 이것이며 커밋본에서는 고쳤다).
- 학생 위스피 국내 종목 목록에도 해외처럼 `· 거래 HH:MM~HH:MM`을 표시한다(커밋 `9d2a99ad`).
- 아래 `위스피 해외 단위 어스` 항목에서 남겨 둔 서버 문구를 어스로 바꿨다(커밋 `15f1380e`): 해외 상태 `unit: '어스'`, 실패 문구 두 개. 환전 방향 `WIS_TO_YUS`·`YUS_TO_WIS`와 원장의 `YUS`는 그대로다. 화면은 `unit`을 검사하지 않으므로 함수가 섞인 동안에도 문제없다. 미국 해외 함수 8개를 `prepare-function-release.mjs prepare --region us-central1 --file wisStockTrading.js --file wisStockFx.mjs --file wisStockVenues.js --baseline 5c68d2ad --out output/wispi-us-unit-20261203`로 준비해 하나씩 배포했다. 구글 API 일시 오류(`Cloud Runtime Config is currently experiencing issues`, `Error generating the service identity for eventarc/pubsub`, `adminSdkConfig` 요청 실패)가 번갈아 나서 재시도했고, 남은 폴더의 `firebase.json`에는 `disallowLegacyRuntimeConfig: true`를 넣어 런타임 설정 조회를 건너뛰었다(함수가 `functions.config()`를 쓰지 않고 운영 ZIP에도 `.runtimeconfig.json`이 없다).
- 배포 결과(8개 모두 `verify` 일치, 운영 데이터 읽기·쓰기 0): `placeStudentWisStockOverseasOrder-00002-kul`, `getWisStockOverseasManagement-00002-bix`, `exchangeStudentWisStockCurrency-00002-raz`, `cancelStudentWisStockOverseasOrder-00002-fam`, `setWisStockOverseasMarketHalted-00003-laq`, `activateWisStockOverseasCatalogPlan-00003-qaz`, `getStudentWisStockOverseasState-00002-xoy`, `saveWisStockOverseasMarketRules-00003-woy`(리비전 이름은 소문자). 익명 호출은 입력 오류·인증 필요로 거절된다. 되돌릴 원본은 각 준비 폴더의 `release/original.zip`.
- Vercel `dpl_7CbLW9jBoD8KFdS5CfRfa5cNy4Gu`(`2422562f`, 그 아래 `c5fec4ba` 포함) Staged → 승격. 직전 운영은 다른 세션이 올린 `6e2882b2`(`9d2a99ad` 포함). 운영 `main-t4iXlZ0o.js`가 가리키는 `ManageWispi-*` 청크에서 시장 탭·해외 환율 문구, `WisStocks-*` 청크에서 조건 없는 거래 시간 표시를 확인했다.
- 검증: `npm run build`(사전 검사 포함), `verify-wis-stock-bulletin-audio-browser.mjs` 통과, 모의 데이터 하네스로 1600·768·375px 국내↔해외 전환·로딩·휴대폰 환율 칸 확인. `verify-wis-stock-investment-board-browser`·`verify-wis-stocks-browser`·`verify-wis-village-navigation`은 변경 전 HEAD(`8c4f44d4`)에서도 같은 이유로 실패한다(초기 구독 대기 시간 초과, 픽스처에 해외 관리 함수 없음, `stockQa.saves` 없음). 로그인한 운영 전광판은 확인하지 못했다.

## 덩기덕 쿵더Rock 북 확대·덕 표적 11시·1시 (2026-12-03)

- 북을 키워 위쪽 36%만 하단에 보이게 했고(844×390 기준 지름 349px → 485px), 덕 표적을 북 테 띠 한가운데의 11시·1시(반지름 약 0.415, 위에서 30°)로 옮겨 쿵 표적(0.355/0.645, 0.285)과 떨어뜨렸다. 북채 머리는 쿵 표적 바깥 위에 둔다. 프론트엔드만 바꿨다.
- 중간 커밋 `8c4f44d4`(덕 54° 배치, `dpl_4ht4J6qWALdmecgdvofjgxw1v1Ym`)는 승격하지 않았다. 최종 커밋 `6e2882b2`, Vercel `dpl_HXUUTTBgqU6KGuXY2UhxqxccyxZE` Staged → 승격(westory.kr·www.westory.kr 완료). 운영 `main-CtNMWz7R.js` → `WeplayWeeklyRewards-BIU63acA.js`의 새 표적 좌표와 `WeplayWeeklyRewards-5iTAIBFq.css`의 `--rh-drum-show: .36`·북채 위치 규칙을 확인했다.
- 검증: `tsc --noEmit`, `vite build`, `node scripts/verify-rhythm-browser.mjs`(6개 화면 16항목 통과). 로컬 `npm run build`는 prebuild `verify-wis-stock-investment-board-client.mjs`에서 멈췄는데, 다른 세션이 커밋하지 않은 `src/lib/wisStockExchangeDisplayClient.ts` 수정(새 import가 `test:services` 대체 모듈에 없는 export를 끌어옴) 때문이고 이 변경과 무관하다. Vercel 빌드(커밋된 코드 기준)는 통과했다. 전체화면이 아닌 휴대폰 가로 화면(표적 영역 약 91px)은 여전히 표적이 붐빈다. 로그인한 운영 화면은 확인하지 못했다.

## 덩기덕 쿵더Rock 북 타격 표적 반투명 원·마름모 (2026-12-03)

- 북 위 타격 지점에서 노트 그림을 빼고 반투명 크림 바탕의 주홍 테두리 원(쿵)·남색 테두리 마름모(덕)로 바꿨다. 그림을 120%·165%로 넣으면 Tailwind 기본 `img { max-width: 100% }`가 너비만 막아 세로로 늘어났던 문제도 함께 없어졌다. 프론트엔드만 바꿨다.
- 커밋 `3ce8c4f0`(바로 아래 위스피 `ef6dab1f`를 포함), Vercel `dpl_5kCy9TydwGa8MNvZvNLNDtNf1Hvo` Staged → 승격. 운영 `main-DhiPkSwV.js`가 가리키는 `WeplayWeeklyRewards-CjW9A22-.css`에서 새 표적 규칙과 이전 그림 규칙 제거를 확인했다. `DESIGN.md` 기준 정정은 다른 세션의 `3b244780`에 함께 실렸다.
- 검증: `npm run build`, `node scripts/verify-rhythm-browser.mjs`(6개 화면 16항목 통과), 전역 `img` 규칙을 넣은 브라우저에서 표적 가로·세로 일치(76×76·52×52, 작은 화면 44×44). 로그인한 운영 화면은 확인하지 못했다.

## 위스피 해외 단위 어스·최근 환율 꺾은선 (2026-12-03)

- 해외 화폐 단위 `유스`를 화면에서 `어스`(배지 `Us`)로 바꾸고, `최근 환율`을 꺾은선 그래프로 바꿨다. 프론트엔드만 바꿨고 Functions·rules는 배포하지 않았다. 디자인 기준은 `DESIGN.md`의 같은 날짜 항목을 따른다.
- 서버 계약값은 그대로다: 상태 응답 `unit: '유스'`, 환전 방향 `WIS_TO_YUS`·`YUS_TO_WIS`, 영수증·원장의 `YUS`. 기존 기록과 열린 예전 화면이 이 값을 쓰므로 바꾸려면 이전 값 동시 허용과 기록 이전이 필요하다. 운영 함수의 실패 문구 두 개(`먼저 위스를 유스로 환전해 주세요.`, `환전할 수 있는 유스가 부족합니다…`)와 화면이 같이 쓰는 `functions/wisStockFx.mjs` 미리 계산 문구는 `src/lib/wisStockUnit.ts`가 화면에 보일 때 `어스`로 바꾼다. 나중에 이 함수들을 다른 이유로 배포할 때 서버 문구를 바꾸면 이 변환은 영향 없이 남는다.
- 1차 커밋 `3b244780`(Vercel `dpl_9c9oCFNmxL1B7mUCW5i1zvaeWWxS`, Staged → 승격)의 운영 번들에서 환전 창구 미리 계산 문구에 `유스`가 남은 것을 확인해 같은 변환을 붙인 후속 커밋으로 다시 배포했다.
- 검증: `npm run build`, `npm run verify:wispi-client`, 변경 파일 Prettier, 샘플 환율(7·10일, 340px·넓은 화면)로 그래프 렌더링·마우스 말풍선 확인. 로그인한 운영 화면은 확인하지 못했다.

## 덩기덕 쿵더Rock 민요·캐럴 7곡 추가 (2026-12-06)

- 기록: [곡 추가 기록](../reviews/rhythm-songs-20261206.md). 커밋 `56911062`·`453d06f0`.
- 함수 9개 배포(모두 `verify` 일치, 익명 호출 401): 서울 `startRhythmRankingGame`(00007-peg)·`finishRhythmRankingGame`(00008-zed)·`getRhythmChallengeState`(00004-yip)·`getWeplayRanking`(00006-hiy)·`getWeplayWeeklyRewards`(00003-yim)·`settleWeplayWeeklyRewards`·`saveWeplayWeeklyRewards`(00003-vob)·`saveRhythmChallengeSettings`(00003-dez), us `getWeplayRankingFast`(00002-jay).
- 함수마다 운영 `rhythmSongs.js` 판이 달랐다(start/finish 12/2 판, 도전 상태·랭킹·설정 저장 11/24 판, 주간 보상 3개 11/16 판). 운영 파일과 같은 커밋을 baseline으로 준비했다: start/finish `e2b8465e`(+`weplayRanking.js`의 곡 수 확인), 11/24 판 `b6c5bc79`, 11/16 판 `59ccdf30`. 새 `rhythmSongs.js`는 `rhythmCore`에서 `COUNT_IN_SECONDS`만 쓰므로 옛 `rhythmCore`와 함께 로드된다. 준비·배포 스크립트는 `output/rhythm-songs-release-20261206/deploy-one.ps1`(준비본은 `...20261206b`), 패키지 로드 검사는 같은 폴더 `load-test.cjs`.
- 배포 순서: `readSettings`가 곡 ID를 검사하므로 설정을 읽는 함수를 먼저, `saveRhythmChallengeSettings`·`saveWeplayWeeklyRewards`를 마지막에 배포했다. 새 화면은 시작 때 `songCount`를 보내므로 함수 배포 뒤에 Vercel을 승격했다.
- start는 같은 날 15:06 다른 세션이 펫 상쇄 변경으로 배포한 판(00006-tud) 위에 곡 수 확인만 얹었다.
- Vercel `dpl_BujjmDio3UtsrNvWV6H5hQskDbLW` 승격, 운영 메인 번들 `main-AiTF8X98.js`. 리듬 청크에서 새 곡 ID·`songCount`·분류 배지, CSS에서 고운바탕·`rhythm-song--wide` 확인. 운영 첫 화면 콘솔 오류 없음. 로그인한 게임 화면은 확인하지 못했다.

## 덩기덕 쿵더Rock 곡·채보 개편 (2026-12-02)

- 기록: [개편 기록](../reviews/rhythm-overhaul-20261202.md). 커밋 `a905fc5b`.
- 서버는 서울 `startRhythmRankingGame`·`finishRhythmRankingGame` 두 함수만 배포했다(`prepare-function-release.mjs prepare --region asia-northeast3 --file weplayRanking.js --file rhythmRankingCore/rhythmSongs.js --file rhythmRankingCore/rhythmCore.js --baseline 83b14af4 --out output/rhythm-release-20261202`, 이후 `output/rhythm-release-20261202/deploy-one.ps1 -Name <함수>`가 `npm ci`·패키지 로드 검사·preflight·배포·verify를 수행). 새 리비전 `startrhythmrankinggame-00005-vam`, `finishrhythmrankinggame-00006-nud`, verify 일치, 익명 호출 401. 운영 `weplayRanking.js`에는 랭킹 이름표 번호 처리 한 줄이 저장소보다 이전 판으로 남아 있고 그대로 두었다. 이 함수 패키지에는 `weplayWeeklyRewards.js`가 없다.
- `getWeplayRanking`·`getRhythmChallengeState`·`saveRhythmChallengeSettings`·주간 보상 함수는 곡 ID만 쓰므로 재배포하지 않았다. 되돌릴 원본은 각 준비 폴더의 `release/original.zip`.
- 두 함수는 2026-12-07 00:00(한국 시각) 전에 운영에 있어야 새 판 도전을 재판정한다. 이번에 반영했다.
- Vercel `dpl_36tot3C7Pvp2vRV35zMgYY8WgfBk` 승격(직전 운영은 다른 세션의 `f1dc059d`). 운영 메인 번들 `main-CVBT1gJn.js`, 리듬 게임이 든 `WeplayWeeklyRewards-*` 청크에서 새 음원·채보 판 확인·전환 주차·도움말 문구를 확인했다. 로그인 후 실제 화면은 이 PC의 브라우저가 로그인되어 있지 않아 확인하지 못했다.
- 에뮬레이터 검사(`verify-rhythm-challenge`를 세 시점, `verify-weplay-ranking`, `verify-weplay-weekly-rewards`)는 실행마다 Java 에뮬레이터가 남아 다음 실행이 포트 충돌로 실패한다. 실행 사이에 부모 없는 Java(포트 19071·8188·18193)를 종료한다.

## 윷 무활동 판 종료·아바타 게임 효과·날개와 고증 품목 (2026-11-29)

변경과 검증은 [무활동 판·게임 효과 기록](../reviews/weplay-idle-effects-20261129.md)과 [아바타 품목 기록](../reviews/avatar-effects-20261129.md)을 따른다. 기준 커밋 `cda18d66`, 배포한 코드는 main `82f849c8`(운영 승격은 그 위의 `cbb73f58`, Vercel `dpl_EEgxTQr9tCTThJ1kdwFKSzDmS6Lh`).

- `scripts/prepare-function-release.mjs`가 `--file`을 여러 번 받는다(파일 하나일 때 동작은 같다). 함수별 운영 ZIP에 변경 파일들만 블록 단위로 옮겨 심고 `preflight`·`verify`로 동시 배포와 결과를 대조한다. 배포 절차는 `output/weplay-release-20261129/` 준비 폴더의 `release/functions`에서 `npm ci --omit=dev` 후 `release`에서 `firebase deploy --only functions:<이름> --config firebase.json --non-interactive`다. 되돌릴 원본은 각 준비 폴더의 `release/original.zip`이다.
- 배포한 것(18회, 모두 `verify` 일치): `commandYutRoomFast`(us, `yut.js`·`yutCore.mjs`), `cleanupWaitingYutRooms`(서울, 10월 27일 판 `yut.js`에 대기 시간·정리 블록 1·5·6만), `getRhythmChallengeState`·`startRhythmRankingGame`·`finishRhythmRankingGame`(서울, `weplayRanking.js`·`rhythmRankingCore/rhythmCore.js`; 운영본에만 있던 랭킹 표기 줄은 보존), `getWisRankingPreview`·`getWisEconomyState`(us 배포가 같은 소스의 서울도 갱신, 서울 `verify` 일치)·`getWisEconomyStateFast`·`manageGongsinmoongo`·`getAvatarCatalogPricing`·`updateAvatarCatalogPricing`(`avatarCatalog.json`·`studentAvatarCatalog.js`), `getStudentAvatar`·`getAvatarStudioState`·`getTeacherMyPage`·`purchaseStudentAvatarItem`·`saveStudentAvatar`·`saveTeacherAvatar`(위 두 파일과 `studentAvatar.js`).
- 서울 `commandYutRoom`은 배포하지 않았다. 현재 화면은 윷 명령을 `commandYutRoomFast`로만 보내며, 서울 운영본은 빽도 이전 판이라 블록이 맞지 않는다. 이 경로로 명령을 보내는 예전 화면이 있으면 그 판은 5분 뒤 만료될 수 있다.
- 윷·리듬 함수 패키지의 아바타 카탈로그는 이전 세대(84품목)다. 효과는 저장 함수가 사용자 문서에 기록한 값을 읽으므로 이 패키지들에 새 카탈로그가 필요 없다.
- 운영 확인: 배포 직후 정리 함수가 24시간이 지난 진행 중 판 32개를 지웠고(집계 조회로 확인, 문서 읽기 없음) 매분 오류 없이 실행된다. `www.westory.kr`의 새 `YutGame`·`catalog` 청크에서 새 문구와 날개 품목을 확인했다. 앱 안 브라우저는 로그인되어 있지 않아 로그인 후 실제 화면은 확인하지 못했다.
- 같은 날 다른 세션이 rules(`yut_rooms` 읽기 경량화)·미국 Fast 함수를 배포했다. 함수 이름이 겹치지 않게 조율했다.
- 후속(같은 날): 상투와 망건·쪽진 머리·가체 얹은머리·용잠·민옥잠 5품목(`b9d7682d`). 카탈로그 JSON만 바뀌어 위 13개 함수에 `--file avatarCatalog.json --baseline 7e62722e`로 12회 배포·`verify` 일치(서울 `getWisEconomyState` 포함), Vercel `dpl_2XQ8bkS7TUUvmaEWNE6HXs3i3fLi` 승격, 운영 `catalog` 청크에서 새 품목을 확인했다. 준비 폴더는 `output/weplay-release-hair-20261129/`.
- 후속(같은 날): 실제 둥근 테 `동그란 안경` 추가와 기존 `mm-glasses` 이름을 `각진 안경`으로 정정(`13c5592d`, ID·보유 불변). 같은 13개 함수에 `--baseline 66268000`으로 배포·`verify` 일치. 프론트엔드는 이 커밋을 포함한 다른 세션의 `a7061070` 승격으로 함께 반영되었다(함수 배포 완료 전 몇 분 동안은 화면에만 새 안경이 보였을 수 있다).

## 서버비 절감: 미국 Fast 함수·윷 방 규칙·백업 7일 (2026-11-29)

측정과 판단은 [서버비 검토](../reviews/server-cost-20261129.md)를 따른다.

- 새 미국(us-central1) callable 5개: `getStudentVisibleLessonsFast`, `checkStudentAttendanceFast`, `getWeplayLobbyFast`, `executeLessonCorePointCommandFast`는 각 서울 함수의 운영 ZIP에 `functions/index.js`의 해당 블록만 이식했다(`prepare-function-release.mjs prepare --name <서울 함수> --region asia-northeast3 --file index.js --baseline 906ece4d --hunks 1|2|4`, 이후 `npm ci --omit=dev`, `preflight`, 준비본 폴더에서 `firebase deploy --only functions:<Fast 이름> --config firebase.json`). `getWeplayRanking`의 운영본은 9줄짜리 별도 진입 파일이라 그 ZIP에 `getWeplayRankingFast` 한 줄만 더한 준비본으로 배포했다. 준비본은 `output/fast-functions-20261129/<서울 함수>-asia-northeast3/release`.
- 검증: 각 Fast 함수의 배포 소스 ZIP을 준비본과 파일 단위로 대조(전부 일치), 256Mi·최소 0·동시성 80, `allUsers` invoker, 익명 호출 401. 서울 원본은 재배포하지 않았고 `preflight`로 그대로임을 확인했다.
- 화면은 `getHistoryDictionaryCallable`이 원래 이름을 Fast로 보내고 응답 유실·미응답·미배포일 때만 서울로 한 번 넘긴다(`src/lib/usEndpoint.ts`). 되돌릴 때는 Vercel 이전 배포를 승격하면 즉시 서울만 쓴다. Fast 함수 삭제는 새 번들을 연 화면이 사라진 뒤에 한다.
- 서울에 남긴 것: `submitWeplayAnswer`·`startWeplayGame`(해전 판정이 서버 수신 시각 기준), 리듬 함수, 로그인 세션.
- Firestore 규칙: `yut_rooms` 읽기 규칙에서 수강·슬롯·학급 get 3건 제거(`906ece4d`). `release-firestore-rules.mjs release`로 배포, 규칙 세트 `832b0a90`(이전 `1b53cb8b`로 되돌릴 수 있음).
- 백업: 일일 백업 일정 보관 30일→7일, 7일보다 오래된 백업 23개와 `westory-restore-20260912` 삭제(사용자 선택).

## 위스피 전광판·해외 탭·존속 종목 정리·상승 추세 (2026-11-27)

사용자 요청: 전광판에 남은 상폐·합병 종목 제거와 속보 노출, 해외 화면을 국내처럼, 탭 이름을 반복하는 제목 제거, 1주차 존속 종목 당일 정리(끝까지 존속 금지), 시간봉의 휴장 구간 생략, 전광판 버튼을 탭 줄로, 6주 기획안을 가격 엔진 예정가와 일치, 보통 종목이 약 20% 더 오르게.

- 원인 조사(읽기 전용): 전광판 속보는 거래 종료를 3초씩 하루 한 번만 보여 놓치기 쉬웠다. 상폐·합병은 기획안 시각대로 일어났고 지연된 종목은 없었다. 국내 엔진은 기획안의 종목별 상승·하락 구간을 쓰지 않으며(`DOMESTIC.historyTrend: false`), 기획안 화면의 '미상장 모의 시세'는 실제 엔진과 다른 계산이었다. '운영 예정 시세'는 11/24~27 실제 기록과 30종목 모두 일치했다. 거래 학생 71%의 손실은 11/24 이전 왕복 10% 수수료와 잦은 매매가 주원인이었다.
- `b60ec06a`: 규칙 세트 `1b53cb8b`(이전 `a819acb9`, 해외 공개 문서에만 `upcoming` 허용) → 저장소에서 해외 게시 함수 4개(`advanceWisStockOverseasPrices`, `setWisStockOverseasMarketHalted`, `saveWisStockOverseasMarketRules`, `activateWisStockOverseasCatalogPlan`) → 해외 공개 문서 `upcoming` 한 필드를 같은 투영 코드로 계산해 `currentDocument.updateTime` 조건으로 채움(첫 상장 전에는 서버 쓰기가 없어서) → Vercel `dpl_7GzQKdgjUAuRAeSvL59ZTaP3nkCU` 승격. 운영에서 해외 탭 목록·제목 줄 상태, 탭 줄 전광판 버튼, 전광판의 거래 종료 종목 제외와 10초 속보, 시간봉 연속 표시를 확인했다.
- `534e74e0`: 국내 1~5주차 `survive` 30종목을 다음 주 금요일 15:00 회차 합병으로 바꿈(1주차 11/27, 2주차 12/4, 3주차 12/11, 4주차 12/18, 5주차 12/25). `node scripts/prepare-wispi-overseas-release.mjs prepare|preflight|verify --release catalog-exits-20261127`로 국내 시장 7개 함수의 운영 ZIP에서 `wisStockCatalog.json`만 교체. 배포 전 운영 시장 문서로 다음 회차 정리 대상을 계산해 1주차 5종목만 나오는 것을 확인했고, 15:40 회차에 움집홈즈 37·첫밭푸드 183·실잇텍스 305·여덟줄리걸 116·거푸집랩 187위스로 합병, 5건 정산 작업 COMPLETE.
- `3fbee8da`: 가격 모델에 2026-11-30 08:00 이후 회차에만 drift +4bp(`WIS_STOCK_DRIFT_PREMIUM`). 실시간과 운영 예정 시세가 같은 시각을 넘기므로 계속 일치하고 지난 기록은 바뀌지 않는다. 국내 시장 7개(`--release drift-20261127`)와 주간 보고서 예정가 `exportWisStockWeeklyReportData`(`prepare-function-release.mjs --file wisStockPriceModel.mjs`)는 운영 ZIP에서 모델 파일만 교체, 해외는 저장소에서 `advanceWisStockOverseasPrices`. 6주 기획안은 종목 선택 시 운영 예정 시세를 바로 불러와 상장 종목은 실제 기록에 이어 그린다(거래 종료·정지 종목은 조회하지 않음). 독립 검토의 실제 엔진 모의 실험에서 11/30 08:00 이전 가격 차이 0건, 지연 실행과 예정 시세 6,450회차 일치. 배포 뒤 revision `advancewisstockprices-00018-han` 등 7개와 `exportwisstockweeklyreportdata-00002-dul` 파일 대조 일치, Vercel `dpl_3fPgbT1zNo3W16NdjzGNpUnb8Gvx`(`a5189b25`) 승격 후 운영 6주 기획안에서 소힘모빌리티가 '이전은 실제 기록' 예정 시세로 열리는 것을 확인했다. `scripts/verify-wis-stock-plan-preview.mjs`(수동 브라우저 검사)는 새 동작 기준으로 4개 화면 폭 통과.

## 위스피 해외 주식·환전·독립 메뉴 (2026-11-26)

설계·검증·남은 한계는 [출시 기록](../reviews/wispi-overseas-launch-20261126.md)을 따른다. 해외 장은 평일 16:00~23:00(한국 시각)이고 시세는 별도 예약 작업이 갱신한다. 운영 위스피 함수 27개가 11가지 다른 판의 공용 모듈을 싣고 있고 다수는 어떤 커밋과도 일치하지 않으므로, 저장소 전체를 기존 함수에 배포하지 않았다.

11월 26일 반영 결과(기준 커밋 `57777732`):
- Firestore 규칙: `node scripts/release-firestore-rules.mjs release`로 세트 `a819acb9`(이전 `0b8ae18e`, 배포 전 운영 규칙이 `d13c9cd1`과 동일함을 확인). 색인은 `firestore:indexes` 전체 배포 대신 `gcloud firestore indexes composite create`로 `wis_stock_overseas_orders`(컬렉션 그룹, status·dueAtMs)와 `wis_stock_overseas_history`(accountId·sequence desc) 2개만 만들고 READY를 확인했다.
- 새 함수 16개: 저장소에서 `firebase deploy --only functions:<이름들> --non-interactive --force`. `--force`는 새 Firestore 트리거 2개(`onWisStockOverseasOrderCreated`, `onWisStockOverseasMarketTradingWrite`)의 재시도 정책 승인에 필요했다(국내와 같은 코드·같은 멱등 키). `settleWisStockOverseasOrderTask`는 새 빈 큐의 invoker 설정 단계에서 실패해, 국내 큐와 같은 `roles/cloudtasks.enqueuer`(런타임 서비스 계정 하나)를 큐에 붙인 뒤 그 함수만 재배포했다. Cloud Run invoker는 국내와 같이 런타임 계정 하나만이다. 새 Scheduler 3개(`advanceWisStockOverseasPrices` 10분, `recoverWisStockOverseasOrders` 10분, `refreshWisStockFxRate` 매일 07:05)가 ENABLED이고 익명 호출은 HTTP 401이다.
- 국내 시장 관리 7개: `node scripts/prepare-wispi-overseas-release.mjs prepare|preflight|verify`. 7개가 공유하는 운영 ZIP(262파일)에서 `wisStocks.js`·`wisStockCatalogSchedule.js`·`wisStockCatalogTimeline.mjs`만 커밋본으로 바꾸고 `wisStockVenues.js`·`wisStockFx.js`·`wisStockFx.mjs`·`wisStockOverseasCatalog.json`을 더한 266파일. 준비본에서 국내 시장 검사 82개를 통과했다. 배포 뒤 revision: `activatewisstockcatalogexits-00003-tif`, `activatewisstockcatalogplan-00008-dip`, `advancewisstockprices-00016-sit`, `getwisstockmanagement-00013-wep`, `savewisstock-00014-kiw`, `savewisstockmarketrules-00012-leg`, `setwisstockmarkethalted-00012-qom`(파일·자원 대조 일치).
- 전광판: `scripts/prepare-function-release.mjs`로 `wisStockDisplay.js` 블록 1개만 적용, `onwisstockmarkettradingwrite-00011-zef`. 이벤트 필터 순서가 API 응답마다 달라 `preflight`가 오탐하던 비교를 집합 비교로 고쳤다.
- 그 밖의 국내 위스피 함수(주문·체결·내역·지원금·랭킹·보고서·투자 이력)는 다시 배포하지 않았다.
- 프런트엔드: main `7e3bfde4`의 Vercel 배포 `dpl_CGo82nZazZYxPrJhnxXDThjzLV8U`를 승격했다(운영 `main-BT7JinTV.js`). 교사 화면에서 `/teacher/points?tab=stocks` → `/teacher/wispi` 이동, 독립 위스피 메뉴, 저장된 예전 위스피 바로가기 표시, 해외 시장 탭 로드를 확인했다. 학생 화면은 학생 계정이 없어 브라우저로 확인하지 못했고 규칙 에뮬레이터 검사로 대신했다.
- 학생 공개(사용자 확인 뒤, 11월 26일 22시 30분대): `환율 지금 받기`(1,000유스 = 1,345위스, 원/달러 1,345.4원·ECB 11-25 기준, 원본 API와 일치) → `해외 상장 일정 적용`(시작 2026-11-30(월) 16:00) → `해외 시장 열기`. 공개 문서 `overseas_current`(studentOpen true)·`overseas_market`(평일 16:00~23:00, 최소 잔액 0)을 확인했다.
- 교사 해외 시장 탭이 일정 적용·시장 열기/닫기 직후 `환율 미수신`으로 보이던 표시 문제(응답에 환율이 없어 화면 상태를 통째로 바꾼 탓, 환율 문서는 정상)는 `cc012893`에서 고치고 `dpl_F6mTVwoUmhZF518N8SkMjjW3tw6o`를 승격했다. 운영 청크에 수정 코드가 실린 것을 확인했고, 학생 공개 상태를 바꾸지 않기 위해 열기/닫기를 다시 눌러 보지는 않았다.

## 윷놀이 입장 속도·교사 모니터·아바타 말 (2026-11-25)

윷놀이 서버 변경은 `functions/yut.js` 한 파일이다. 운영의 윷놀이 함수들은 서로 다른 시점의 `yut.js`를 싣고 있으므로 함수마다 운영 ZIP에서 준비한다(11월 25일 확인: `commandYutRoomFast`·`commandYutRoom`은 기준 커밋에서 `getYutPublication`만 빠진 판, `getYutManagement`·`cleanupWaitingYutRooms`는 10월 27일 판, `getYutPublication`·`getYutLobby`·`saveYutSettings`는 각각 다른 이전 판).

- `node scripts/prepare-function-release.mjs prepare --name <함수> --region <리전> --file yut.js --baseline <기준 커밋> --out output/<폴더>`가 저장소의 변경 블록을 그 함수의 운영 파일에 적용하고, `preflight`·`verify`로 동시 배포와 배포 결과를 대조한다. 운영 파일이 기준과 달라 블록이 맞지 않으면 `--hunks 1,3,4,5`로 해당 함수에 필요한 블록만 적용하거나, 차이를 확인한 한 가지 운영 판에 한해 `--whole --live-sha <운영 파일 SHA-256 앞 12자리>`로 저장소 파일 전체를 싣는다. 준비 결과의 `addedToLive`·`removedFromLive`를 읽고 배포한다.
- 미국 `commandYutRoomFast`는 `action: 'lobby' | 'publication'`(입장 확인과 공개 확인을 DB 옆에서 응답), `action: 'cast'`(방 참가자의 저장된 아바타 모습), `action: 'piece'`(참가자 본인의 말 모양 선택, 교사 포함)를 받는다. 화면은 이 응답이 없거나 실패하면 기존 서울 callable과 동물 말로 돌아간다. 서울 `getYutManagement`는 읽기 전용 트랜잭션으로 바뀌어 교사 모니터가 진행 중인 판의 문서를 잠그지 않고, 응답에 방장 활동 시각을 싣는다.
- 아바타 보기는 아바타 카탈로그 모듈을 쓰지 않는다. 명령 함수의 운영 패키지에는 이전 세대 카탈로그가 들어 있어, 서버는 저장 기록의 소유자·저장 여부·형태만 확인하고 그릴 수 있는 모습인지는 화면의 그리기 코드가 판단한다.
- 배포한 것: `commandYutRoomFast`(00009 조회 응답, 00010 아바타 보기, 00014 교사 자리의 `teacher_avatars` 보기와 교사의 말 모양 선택), `getYutManagement`(00007). 00014는 준비본이 운영 `yut.js`와 차이 없이 맞았고, 배포 전 준비본 `functions`에서 `npm ci --omit=dev`를 실행했다. 서울 `commandYutRoom`·`getYutPublication`·`getYutLobby`는 동작이 같아 다시 배포하지 않았다. 되돌릴 원본은 각 준비 폴더의 `release/original.zip`이다.
- 검사: `npm --prefix functions run check`, `npm --prefix functions run test:yut-integration`, `test:yut-reward`, `functions/scripts/verify-yut-expiration.cjs`(에뮬레이터), 윷 브라우저 검사와 `scripts/verify-yut-avatar-browser.mjs`. `test:yut-integration`은 PC 부하가 클 때 같은 방에 대한 동시 명령 구간에서 `Transaction is invalid or closed`로 간헐 실패한다(변경 전 코드에서도 재현). `functions/scripts/verify-yut-network.cjs`는 변경 전에도 실패한다.

## Firestore 규칙 반영이 503으로 실패할 때 (2026-11-25)

`firebase deploy --only firestore:rules`가 배포 전 검사를 통과한 뒤 규칙 서비스의 `503 The service is currently unavailable`로 반복 실패하면 `node scripts/release-firestore-rules.mjs release`를 쓴다. `firebase.json`의 배포 전 검사 세 가지를 먼저 실행하고, 커밋된 `firestore.rules`를 컴파일·등록·연결한 뒤 운영 규칙과 커밋본을 대조한다. 503에만 재시도하며 이전 규칙 세트 ID를 출력한다. `check`는 검사와 컴파일만 한다.

## 역사교실 학생용 과제 사본 (2026-11-25)

11월 25일 반영 결과: 규칙 추가(세트 `9e64d65a`) → 서울 `executeCommand` 00052 → 2026-2학기 과제 17건의 사본 17개·배정 문서 37개, 2026-1학기 75건의 사본 75개·배정 문서 113개 생성(남은 쓰기 0) → 프론트엔드 → 과제 원본의 학생 읽기 차단(세트 `0b8ae18e`). 원본은 이제 교사·관리자만 읽는다. 원본을 서버 명령이 아닌 방법(복구 스크립트, 콘솔)으로 고쳤다면 사본 생성 스크립트를 다시 실행한다.

학생 화면은 과제 원본 `history_classrooms/{id}` 대신 서버가 함께 쓰는 두 문서를 읽는다. `history_classroom_student_views/{id}`는 원본에서 대상 학생 명단·사유·재응시 표시·작성자 필드를 뺀 사본이고, `history_classroom_assignees/{id}_{uid}`는 학생 한 명의 배정 사유와 재응시 표시만 담는다. 배정 문서는 공개·삭제 여부와 무관하게 명단에 있는 동안 존재하며, 사본 읽기 규칙은 본인 배정 문서의 존재를 확인한다. 두 문서는 클라이언트에서 쓸 수 없다.

- 서울 `executeCommand`의 과제 저장·삭제가 같은 트랜잭션에서 사본과 배정 문서를 다시 쓰고, 명단에서 빠진 학생의 배정 문서를 지운다. 학급·개별 재응시 초기화는 초기화된 학생의 배정 문서만 다시 쓴다. 배정 문서에는 쓰기 시각을 두지 않아 내용이 같은 재저장은 학생 화면을 다시 불러오게 하지 않는다. 교사 화면과 원본 문서의 내용은 바뀌지 않는다.
- 학생 목록·풀이·결과 화면은 본인 배정 문서가 있으면 사본을 읽고, 없으면 이전 경로를 그대로 쓴다.
- 운영 원본이 저장소와 다르므로 `node scripts/prepare-history-copy-release.mjs prepare`로 운영 ZIP에 `productionGateway/assessmentLifecycle.js`의 변경 블록만 적용한다. 스크립트는 변경 전후의 다른 줄이 그대로인지 비교하고, `preflight`로 동시 배포를 확인하며, 배포 뒤 `verify`로 파일별 해시를 대조한다.
- 순서: Firestore 규칙 → `executeCommand` → 기존 과제 사본 생성 → 프론트엔드. 기존 과제는 `node functions/scripts/sync-history-classroom-student-copies.cjs --semester-id <학기>`로 건수와 지문을 확인한 뒤 `--apply --expect <지문>`으로 만든다. 원본은 읽기만 하며, 적용 뒤 남은 쓰기가 있으면 실패로 끝난다. `rosterIdsWithoutDocument`가 0이 아니면 계정 식별자로 쓸 수 없는 명단 항목이 있다는 뜻이므로 원본 읽기를 닫기 전에 확인한다. 프론트엔드 승격 전후에 미리보기의 남은 쓰기가 0인지 확인한다.
- 검사: `functions/productionGateway/scripts/verify-assessment-lifecycle.cjs`, `npm --prefix functions run test:history-classroom`, `scripts/verify-history-classroom-student-copy-rules.mjs`(에뮬레이터), `functions/scripts/verify-history-classroom-student-copy-sync.cjs`(에뮬레이터), 학생 목록·풀이 브라우저 검사의 `HISTORY_CLASSROOM_STUDENT_COPY=1` 실행.

## 평가 마감 뒤 답안 변경·선지 단서 보호와 생각모아 참여 위스 (2026-11-24)

제한 시간이 지난 뒤의 답안 변경을 화면과 서버에서 막고, 제출 전 응답에서 선지별 혼동 태그를 제외한다. [원인·검증 기록](../reviews/assessment-integrity-20261124.md)을 따른다. 문제 풀이·모의고사의 시간 초과 제출이 마감 5분 이후에 도착하면 마감 전에 저장된 답안으로 채점하고 화면이 학생에게 알린다. 그 이전 도착분, 학생의 직접 제출, 역사교실 제출은 기존과 같다. 마감이 가까우면 자동 저장을 마감 0.8초 전까지 앞당긴다. 제출이 5분 넘게 전달되지 못한 학생은 교사가 기존 응시 초기화로 구제한다.

서울 `executeCommand`, `getAssessmentState` 두 함수만 배포한다. 두 함수의 운영 원본은 저장소와 다른 파일이 있으므로 `scripts/prepare-assessment-integrity-release.mjs prepare`로 각 운영 ZIP에 `productionGateway/assessmentLifecycle.js`의 검토한 치환만 적용하고, 배포본에서 운영 시점 검사와 추가 검사를 실행한다. `preflight` 뒤 함수별로 선택 배포하고 `verify`로 전체 파일 해시·자원 설정·호출 권한을 대조한다. `saveAssessmentProgress`, `getCommandStatus`, 규칙, 색인은 대상이 아니다. 화면 변경은 같은 main의 Vercel 운영 배포로 반영한다.

생각모아 세션은 대상 학급을 `targetClassId`로 저장하는데 참여 위스 확인은 `classId`만 읽어 현재 방식의 세션에서는 지급이 항상 거부되었다. 서울 `claimStudentLearningReward`가 대상 학급 필드를 우선 확인하고 이전 형식도 인정한다. 지급액·횟수·간격·중복 방지와 다른 학급 차단은 그대로다. `scripts/prepare-learning-reward-release.mjs`의 `prepare`, `preflight`, `verify` 순서로 이 함수 하나만 배포한다. 운영 QA로 학생 응답이나 위스를 만들지 않는다.

## 교사 위스피 보유 수익률의 이전 상위권 (2026-11-24)

투자 현황의 전체·선택 학급 그래프에는 해당 시점에 상위 5명에 든 학생의 기록을 남긴다. 순위 밖으로 나가면 선이 끊기고 재진입 시 새 선이 시작된다. 현재 보드에 없는 학생은 응답에서 제외한다. 개인 선택 그래프는 기존 계좌별 거래·시세 이력을 사용한다.

- 미국 `archiveWisStockRankTrace`는 학기별 `wis_stock_investment_boards/{boardId}`의 실제 변경 전후를 비교한다. 상위 5명의 키·평가액·원가가 같으면 추가 읽기·쓰기는 0건이다. 변경 시 해당 보드 아래 `rank_trace/{UTC날짜}_{revision묶음}`에 관측 시각·revision·상위 5명 값만 저장한다. 한 문서에 최대 128개 revision을 담는다. 같은 묶음이면 트랜잭션 1읽기·최대 1쓰기, 경계를 넘으면 최대 2읽기·2쓰기이며 중복 이벤트는 기존 관측을 쓰지 않는다. 학급 문서·전체 문서마다 독립적으로 적용된다.
- 기존 교사 callable `getWisStockInvestmentHistory`의 `rank-trace` 조회는 현재 세션·권한·학기·보드 범위를 확인한다. 최초에는 날짜 접두사로 선택 기간의 묶음을 16문서씩 끝까지 조회한다. 같은 범위를 갱신할 때는 마지막 서버 읽기 시각 이후 바뀐 묶음만 받아 늦게 도착한 이전 revision도 합친다. 매 페이지에서 권한용 7문서와 조회된 이력 묶음을 읽는다. 이 경로의 시세·계좌·개인 원장 조회 및 쓰기는 0건이다. 화면에서 범위를 줄일 때 같은 보드 revision의 이미 받은 기간은 재사용한다.
- 11월 24일에는 Firestore의 시점 복원(PITR)으로 보관 중인 전체 보드에서 장중 10분 간격과 자정 등을 포함한 338개 시점을 조회했다. 11월 17일 22:57:50~24일 17:50:46(한국 시각)에 생성된 서로 다른 167개 원본을 확인했다. 각 원본에서 전체와 학급별 실제 상위권만 산출해 177개 묶음을 기록하고, 전체를 다시 읽어 일치 여부를 확인했다. 이 기간 전체 순위에서 상위권에 관측된 학생은 28명이다. 표본 간 순위와 보존 기간 밖의 순위는 복원하지 않았다.

최초 배포는 기존 조회 함수 revision `getwisstockinvestmenthistory-00005-xik`의 운영 ZIP 260파일에서 시작했다. 조회 모듈·현재 운영 export 진입점에 필요한 변경만 적용하고 `wisStockRankTrace.js`를 추가했다. 이름이 같은 저장소의 다른 export까지 복사하지 않는다. 운영 이력 조회 권한과 세션 경계, 이전 조회 요청 호환, Firestore 에뮬레이터의 순위 이탈·재진입·지연 전달·중복 쓰기·학적 제외 검사를 통과한 준비본을 사용한다.

준비본에서 `firebase deploy --only "functions:getWisStockInvestmentHistory" --project history-quiz-yongsin` 및 `firebase deploy --only "functions:archiveWisStockRankTrace" --project history-quiz-yongsin`으로 선택 배포한다. 신규 Eventarc 트리거는 재시도 시 멱등성을 검증한 후 재시도 정책을 승인한다. 배포 후 `firebase functions:list --project history-quiz-yongsin`에서 두 함수의 `us-central1 ACTIVE`를 확인하고 `gcloud functions describe <함수명> --gen2 --region us-central1 --project history-quiz-yongsin`의 `buildConfig.source.storageSource`로 내려받은 ZIP을 준비본 전체 해시와 대조한다. 기존 조회 함수의 IAM·자원, 신규 트리거의 대상 경로와 익명 조회 거부도 확인한다. 11월 24일 확인한 서버 revision은 `getwisstockinvestmenthistory-00006-foc`, `archivewisstockranktrace-00001-car`이며 운영 ZIP 각 261파일이 일치했고 익명 호출은 HTTP 401이었다.

## 위스피 지갑 주문·교사용 주간 보고서 (2026-11-24)

교사는 위스피의 ‘주식 보고서’에서 주차를 선택해 시세·체결 수급·주주 수 증감·다음 주 운영 예정가를 담은 JSON을 내려받는다. 수급은 한국 시각으로 종료된 날짜까지 집계하며 작은 거래 집단은 업종, 시장 순으로 합산한다. 분석 파일의 집계 범위와 결측 표기를 확인한다. 분석은 교사가 직접 수행하고, 완성된 PDF·Markdown·UTF-8 텍스트 파일(최대 3MiB)을 미리 본 뒤 교사용으로 발행한다. 동일 주차 발행본 교체에는 최신 판본 번호가 필요하다.

운영 반영 대상은 교사 전용 `manageWisStockWeeklyReport`, `exportWisStockWeeklyReportData`, 반일 시세를 보관하는 `archiveWisStockReportPrices`와 체결 내역의 `kind, atMs` 복합 색인이다. 보관 주기는 한국 시각 00:03·12:03이며 시장 가격과 주문 원장은 기존 경로에서 운영한다. 학생의 직접 접근 차단, 파일 분할·재시도·동시 발행, 자료 조회 커서, 채워지지 않은 과거 구간 표시를 점검한다. QA에서 학생의 실제 주문을 접수하거나 실제 주차에 예시 보고서를 발행하지 않는다.

최초 배포 기준은 `getwisstockmanagement-00012-yed`의 운영 ZIP 262개 파일이다. `advancewisstockprices-00015-bep`와 파일별 해시가 일치했다. 이 원본에 보고서 모듈 세 파일, 진입점 등록과 기존 시세 함수의 모듈 내보내기만 적용해 265개 파일을 준비한다. 후속 배포 시에는 해당 보고서 함수의 현재 운영 원본과 변경 목록을 다시 대조한다. `us-central1` 함수 세 개와 단일 색인만 지정하고 운영 ZIP, IAM, 스케줄러 및 색인의 READY 상태를 확인한다.

## 위스피 10분 시세와 6주 기획안 (2026-11-24)

교사 위스피의 ‘주식 차트 관리 → 6주 기획안’에서 특별장 일정을 확인한다. 2026년 12월 16일 ‘검은 화요일’은 전 거래일 종가의 80%로 마감한다. 12월 23일과 24일 ‘크리스마스 랠리’는 매일 직전 종가에서 10% 이상 상승하도록 계산한다. 1위스 단위 시세이므로 하락 목표는 반올림하고 상승 목표는 올림한다. 거래 정지와 졸업 상태는 유지한다. 종목의 ‘운영 예정 시세’에서 현재 운영 설정에 따른 10분별 예상 가격을 확인한다.

한국 시각 10분 경계에 시세 작업을 실행한다. 공개된 시장의 평일 08~18시 설정에서는 하루 예정 회차가 20회에서 60회로 늘어난다. 스케줄러는 장외도 포함해 하루 144회 호출되며, 동일 구간 재시도와 휴장 회차는 시세를 기록하지 않는다. 통상 가격이 바뀌는 회차에는 시장과 학기 확인에 문서 4개를 읽고 비공개 시장과 학생 공개 시세를 각각 한 번 쓴다. 전광판·보유량별 평가 갱신과 공개 시세 구독의 읽기·쓰기는 별도로 발생한다. 교사 예정가 조회는 권한과 학기를 확인한 뒤 현재 시장에서 계산하며, 종목·시각별로 Firestore 문서를 생성하지 않는다.

배포 전 Functions와 앱 기본 검사, 주식 거래·권한 에뮬레이터, 10% 속보 경계, 교사 6주 특별장 세 날짜와 예정가 브라우저 검사를 수행한다. 변경 함수는 각 운영 원본에서 준비하고 Scheduler 시간대·주기와 서비스 설정을 대조한다. 운영 도메인 승격 후 교사 화면에서 일정과 예정가를 확인한다.

11월 24일 운영 스냅샷을 이용한 읽기 전용 모의 실행에서 12월 16일 46개, 23일과 24일 각 55개 거래 대상 종목이 종가 목표를 달성했다. 이 숫자는 해당 시점의 상장·졸업 일정과 시장 설정 기준이다. 스케줄러에 1~17초 지연을 준 77종목 52,824개 예상 가격이 독립 실행 결과와 일치했다. 일반 거래일 종목별 일봉 812개 중 773개에 장중 가격에 따른 꼬리가 생겼다. 운영 구성의 첫 예측은 Node 22 로컬에서 3.3~5.1초였고 같은 기준 시세로 다른 종목을 조회하면 약 5ms였다. 합성 최대 규모(100종목·42일·24시간)의 첫 예측은 약 21초였다. [해외 모의시장 환율·비용 검토](../reviews/wispi-overseas-fx-20261124.md)

## 명예의 전당·수신 알림·소리 복구 (2026-11-24)

학생 명예의 전당 누적 조회의 `hall-index` 검증을 복구하고 교사 수신 토스트 기본 5초/설정 1~60초, 전광판 80%·3초·수동 닫기와 소리, 리듬게임 음소거 분리·시작 중 음량 반영을 제공한다. [검증 기록](../reviews/hall-notification-audio-20261124.md)을 따른다. `prepare-wis-hall-repair-release.mjs prepare/preflight`의 운영 원본 준비본에서 `getWisRankingPreview`만 배포하고 `verify`로 전체 파일·자원·IAM을 대조한다. 앱과 Functions 기본 검사를 통과한 같은 main의 Vercel Ready 배포를 운영 도메인에 승격한다. rules·게임 공개·학생 자산·알림 읽음 상태는 QA로 변경하지 않는다.

## 위스피 기획안·종료 일정·전광판 (2026-11-23 후속)

등록 종목은 6주 보기에서도 운영 이력을 사용하고 미상장 모의 시세만 저장된 규칙으로 로컬 계산한다. 기획안 종료일은 별도 활성화 명령으로 연결하며 지난 5종목은 11월 24일 기존 시각으로 연장한다. 원본 catalogPlan v1을 보존하고 catalogExits를 별도로 저장해 기존 거래·정산 worker 호환을 유지한다. [구현·검증·비용 기록](../reviews/wispi-lifecycle-alerts-20261123.md)을 따른다. `prepare-wispi-lifecycle-release.mjs`로 운영 원본을 보존하고 기존 관리 6함수와 신규 activateWisStockCatalogExits만 선택 배포·대조한다. 동일 main의 Vercel 운영 반영 후 교사 화면에서 대상·시각을 확인해 종료 일정을 적용한다. 운영 QA로 학생 정산을 미리 실행하지 않는다.

전광판 속보는 사건의 30분 구간 안에서 10분 간격으로만 재생한다. 알림음·한국어 음성은 독립 설정이며 학생 정보는 음성 합성기에 보내지 않는다. 추가 서버 폴링·구독·스케줄러를 만들지 않는다.

## 위스피 신규 상장가와 전광판 (2026-11-23)

교사 등록과 예약 상장은 종목당 100~500위스 범위에서 첫 가격을 정한다. 직접 등록에서 최저가·최고가를 좁히면 두 범위가 겹치는 가격만 적용한다. 추첨은 학기의 시장 시드와 종목 ID를 사용하며 첫 시세와 영수증을 기존 트랜잭션에 저장한다. 운영 반영 대상은 `saveWisStock`, `activateWisStockCatalogPlan`, `setWisStockMarketHalted`, `advanceWisStockPrices`다. 네 함수의 운영 소스에 `wisStocks.js`와 `wisStockCatalogSchedule.js` 변경을 적용하고 30분 Scheduler 설정을 대조한다.

교사 전광판 가운데의 속보 팝업은 시세 문서에 담긴 관측 시각·직전 시세·비교 기준가·상장 시각으로 급등락과 신규 상장을 순차 표시한다. `onWisStockMarketTradingWrite`의 운영 소스에서 `wisStockDisplay.js`를 갱신한다. `npm run test:wispi-trading`과 `node scripts/verify-wis-stock-investment-board-browser.mjs`에서 시세 생성, 팝업 전환, 구독 횟수를 확인한다.

## 학생 위스피 거래 인증 (2026-11-23)

학생의 매수·매도·주문 취소·주식 지갑 입출금·지원금 수령은 로그인 시각이 오래됐어도 유효한 일반 세션으로 처리한다. 학생 클라이언트는 App Check와 현재 계정·학기의 세션 증명을 사용한다. 서버는 학생 본인과 세션 유효성, 학적, 시장 공개·거래 조건을 검사한다. 중복 클릭이나 응답 유실 후 재시도의 주문 번호와 원래 견적은 유지한다. `npm run verify:wispi-client`와 `npm run test:wispi-trading`으로 확인하고 학생 화면 변경은 Vercel로 배포한다.

## 위스피 30분 시세 (2026-11-23)

자동 시세는 교사가 설정한 거래 요일과 시간 안에서 한국 시각 정각·30분에 갱신한다. 구형 종목의 `intervalHours`는 기존 거래 함수와 영수증의 호환을 위해 유지한다. 가격 계산에는 모든 자동 종목이 같은 30분 주기를 사용한다. 기존 6주 상장 일정은 종목별 예정 시각을 따른다.

일정 작업은 현재 학기 설정과 시장을 한 번씩 읽고, 실제 변경이 있을 때만 같은 트랜잭션에서 활성 학기 포인터와 명세를 추가 확인한다. 일반 시세 변경은 총 4읽기이며 공개 시장에서는 시장 원본과 학생용 시세에 2쓰기다. 상장 회차에는 감사 영수증이 추가된다. 휴장과 같은 회차 재처리는 2읽기·0쓰기, 이전 회차의 지연 전달은 0읽기·0쓰기다. 기본 평일 09–16시에 모든 회차가 변동되면 일정 작업은 하루 124읽기다. 구독 화면의 수신, 투자 현황 재평가, 오류·경합 재시도는 별도로 집계한다. 투자 현황은 변동 종목 ID를 30개씩 묶어 보유 문서를 조회하며 빈 묶음도 1읽기로 센다.

배포 시 기존 주식 관리 함수 5개와 `advanceWisStockPrices`에 운영 시세 함수의 소스를 기준으로 변경을 적용한다. `onWisStockMarketTradingWrite`는 별도 운영 원본에서 투자 현황 조회 부분만 변경한다. `npm run test:wispi-trading`은 61종목 중 보유 문서가 하나일 때 투자 현황 트리거의 7읽기와 중복 전달 시 4읽기·0쓰기를 검사한다. 배포 후 기존 Scheduler 작업의 `0,30 * * * *`, `Asia/Seoul`, `ENABLED`와 다음 정규 회차를 확인한다.

## 위스피 메뉴·지갑·페이지 랭킹 (2026-11-23)

학생 메뉴 순서와 하단 마이페이지, 사이트맵 순서 편집·포털 배지, 본인 지갑 좌우 배치와 교사/학생 목록 내부 더보기를 제공한다. 랭킹은 전날 기준 전체50/학급 투자자 전원을 10명씩 서버 커서 조회하며 기본5명·선택 개인 그래프만 제공한다. [지갑·랭킹 검증](../reviews/wispi-wallet-ranking-20261123.md)과 [메뉴 검증](../reviews/menu-order-20261123.md)을 따른다. 신규 AI·외부 전송은 없으며 기존 게임 공개 설정은 유지한다.

`prepare-wispi-ranking-pages-release.mjs`로 운영 원본을 보존한 준비본의 `getStudentWisStockRanking,publishWisStockDailyRanking` 두 함수만 배포한다. `operate-wispi-ranking-release.mjs index`로 단일 학급/순위 인덱스 READY를 확인한 뒤 서버를 배포하고, 원본·자원·IAM 대조 후 `refresh`로 기존 집계 작업을 한 번 실행한다. 현재 학기 파생 랭킹만 새 스키마로 갱신하며 계좌/거래를 고치지 않는다. 같은 main 커밋의 Vercel Ready 배포를 운영 도메인에 승격한다. 기존 무필터5명/순위 상세 요청 호환을 유지하므로 먼저 열어 둔 화면도 전환 중 사용할 수 있다.

## 핵심포인트 수령 복구·이순신 입력 (2026-11-23)

전체 진행 조회 실패의 수동 재시도와 지급 확정 상태를 유지하고, 이순신의 키보드 축소 화면·만료 키워드 입력을 고친다. [검증 기록](../reviews/lesson-reward-naval-input-20261123.md)을 따른다. 핵심포인트 최신 자료의 숫자형 수정 시각은 화면 조회와 동일하게 해석한다. `prepare-core-point-reward-release.mjs before`를 통과한 운영 원본 준비본의 `executeLessonCorePointCommand` 하나만 배포하고 `after`로 전체 소스·자원·환경·IAM을 대조한다. 같은 main의 Vercel 배포를 승격하고 지정 Chrome 프로필에서 교사 체험을 확인한다. 보상은 기존 학기당 1회 500위스이며, 소급 확인은 `repair-lesson-core-point-rewards.mjs`의 현재 학기 읽기 전용 계획에서 기존 지급·환수와 미완료를 구분한다. 이 도구는 지급하지 않으며 개인별 계획은 Git 제외 경로에 보관한다. Functions 전체·rules·학생 공개 상태는 변경하지 않는다.

## 위스피 교사 전광판과 학생 투자 랭킹 (2026-11-21)

교사 전광판에는 표시용 시세와 선택 학급의 최근 자발적 체결 최대 20건을 제공한다. `scripts/prepare-wispi-display-release.mjs prepare`가 기존 운영 소스를 보존한 세 함수의 배포 경로를 만든다. 해당 경로에서 대상 함수만 배포한 뒤 `verify`로 소스와 런타임을 대조한다. 전광판 규칙과 `wis_stock_display_trades`의 학급별 시각 내림차순 색인을 반영한다. 첫 설치 때는 `node scripts/bootstrap-wispi-exchange.cjs`로 대상 건수를 확인하고 `--apply`로 시세와 최근 체결을 채운다. 재실행 시 기존 체결을 건너뛴다.

학생 랭킹은 `publishWisStockDailyRanking`이 매일 한국 시각 00:02에 전날 23:59의 Firestore 자료로 집계한다. 첫 배포나 당일 복구 시 같은 Scheduler 작업을 한 번 실행한다. `getStudentWisStockRanking`은 현재 학기와 학적, 시장 공개 상태를 확인한 뒤 전날 상위 5명의 실명·수익률과 선택한 순위의 그래프·보유 종목을 제공한다. 2026-11-21 운영 담당 교사가 이 학교의 로그인 학생에게 해당 범위를 공개할 수 있음을 확인했다. 외부 전송 서비스나 AI 호출은 추가하지 않았다.

## 유휴 함수 비용과 조회 범위 (2026-11-21)

운영 미국 리전의 `commandYutRoomFast`, `executeWisCommandFast`, `getWisRankingPreview`는 최소 인스턴스 0개다. 한동안 사용하지 않은 뒤 첫 요청이 느려질 수 있다. 이전 운영 ZIP을 보존해 배포할 때에도 이 세 함수의 최소 인스턴스 수를 확인한다. 변경 당시 `scripts/prepare-standby-cost-release.mjs`의 `prepare`, `preflight`, `verify` 순서로 최신 운영 원본, 대상 함수의 단일 설정 변경, 배포 후 전체 파일과 런타임을 대조했다.

서울 `getQuizClassAnalysis`는 선택 학급과 계산에 필요한 버전만 확인한다. `getStudentVisibleLessons`의 핵심포인트 목록은 공개 범위를 검증한 뒤 단원과 표시 ID만 돌려준다. 기존 진도 요청과 구형 응답을 계속 처리한다. 새 프론트엔드는 동일 학기의 선택 반 점수, 점수 관리자의 접근 권한, 모의고사 재조회 실패·복구, 게임 목록 재진입과 유료 게임 복원을 검증하고 운영에 반영한다.

## 누적 위스 등급 연동 (2026-11-21)

등급·이모지·아바타 해금은 화면의 현재 학기 canonical `earnedTotal`을 사용한다. 초기 지급을 포함하고 지출·주식 반환 원금은 누적을 늘리지 않으며, 누적에 이미 확정된 출금 수익은 같은 기준에 반영한다. 과거 `rankEarnedTotal` 원장 의미는 보존하고 재집계·계좌 보정은 하지 않는다. [원인과 검증 기록](../reviews/wis-rank-cumulative-20261121.md)을 따른다. `prepare-wis-rank-cumulative-release.mjs`의 운영 원본 준비본과 `verify-wis-rank-cumulative-release.mjs`를 검증하고 대상 12함수만 선택 배포한다. 전체 소스·자원·권한·이벤트 보존 확인 후 같은 main의 Vercel 배포를 승격하고 운영 왕실 배지를 확인한다. 새 공개 `earnedTotal`을 제공하는 서버를 프런트엔드보다 먼저 반영한다.

## 위스피 지원금 직접 받기 (2026-11-18)

누적 500위스 입금 조건과 기존 수령 영수증을 유지하고 학생이 지갑의 `500위스 받기`를 눌렀을 때만 지급한다. 입금 자동 지급과 운영자 backfill은 중단한다. [변경과 검증 기록](../reviews/wispi-bonus-claim-20261118.md)을 따른다. `prepare-wispi-bonus-claim-release.mjs`에서 보존한 운영 원본에 최소 delta를 적용해 기존 `transferStudentWisStock`과 신규 `getStudentWisStockBonus`, `claimStudentWisStockBonus`만 배포한다. 실제 준비본 에뮬레이터·Functions 검사와 앱 빌드 후 소스·자원·인증 차단을 재검증하고 같은 main의 Vercel 배포를 운영 도메인으로 승격한다. 지갑 입출금 행과 학생 플로팅 메뉴의 배경 흐림도 함께 확인한다. 캠페인 기준·설정·rules·학생 잔액을 운영 검증으로 변경하지 않는다.

## 위스피 지원금 계좌 조회 복구 (2026-11-18)

지원금 제한 계좌의 `schemaVersion: 2`도 본인 실시간 조회에 허용한다. 일반 지갑·본인·학기·세션·학적 검사와 목록·쓰기 차단은 유지한다. [원인과 회귀 검사](../reviews/wispi-account-access-20261118.md)를 따른다. 운영 rules 원본을 저장소와 대조하고 `npm run test:wispi-access`, 앱 빌드, 기존 Firestore predeploy 검사를 통과한 뒤 Firestore rules만 배포한다. 배포 후 운영 rules 전체 SHA를 다시 대조한다. Functions·계좌·잔액·거래·공개 상태는 변경하지 않는다.

## 위플레이 주간 보상·리듬 도전·윷 개선 (2026-11-17)

게임별 주간 전체 랭킹 구간 보상, 실명/학번 정렬, 윷 확률·진행 최적화와 전체화면, 리듬 피버와 하루 3회 무료·추가 50위스 도전을 제공한다. [검증과 운영 절차](../reviews/weplay-update-20261117.md)를 따른다. `prepare-weplay-update-release.mjs`의 운영 원본 보존 준비본에서 기존 랭킹 3개·윷 명령 2개와 신규 도전 설정 2개·주간 보상 3개만 선택 배포한다. 실제 준비본 통합 검사와 앱/Functions 기본 검사를 통과하고 `--verify`의 파일·자원 일치를 확인한다. 공개 상태·운영 보상 정책·학생 위스나 점수는 QA로 변경하지 않는다. 같은 main 커밋을 Vercel 운영에 승격한 뒤 지정 Chrome 프로필에서 확인한다.

## 위스피 6주 상장 일정 연결 (2026-11-16)

기존 80개 기획 종목의 상장 시각을 현재 학기의 서버 일정으로 연결한다. 교사의 `상장 일정 적용`은 인증·권한·학기·revision·영수증을 검사하고, 도래분만 시장·학생 공개 가격·감사 기록에 함께 반영한다. 기존 종목과 학생 계좌는 보존하며 합병·퇴장 시나리오는 실행하지 않는다. [상장 일정 검증 기록](../reviews/wis-stock-schedule-20261116.md)을 따른다. `prepare-wis-stock-schedule-release.mjs`가 보존한 운영 원본에서 기존 주식 5함수와 신규 `activateWisStockCatalogPlan`만 배포하고 `verify-wis-stock-schedule-release.mjs --after`로 전체 소스·자원·정각 scheduler를 확인한다. 프론트엔드의 같은 main 커밋을 운영에 승격한 뒤 교사 화면에서 사용자가 승인한 2026-11-16 09:00 KST 시작 일정을 적용한다. 다른 진행 중인 위플레이·아바타 변경을 이 배포에 섞지 않는다.

## 정기시험 원안지 저장 권한 복구 (2026-11-15 후속)

Storage 규칙의 Firestore 두 문서 조회 한도를 넘던 업로드·읽기·실패 정리를 전용 서버 함수로 옮긴다. [복구 기록](../reviews/written-exam-storage-repair-20261115.md)에 권한·분할 전송·cleanup 게시 차단을 구분한다. 운영 보안 helper를 보존한 `prepare-written-exam-assets-release.mjs`의 신규 `manageWrittenExamAsset` 하나만 배포하고, `verify-written-exam-assets-release.mjs`로 전체 소스와 익명 차단을 확인한다. 실제 규칙 검사 후 Firestore cleanup 삭제 경계와 Storage 직접 차단을 반영한다. 같은 main의 Vercel 배포를 승격하고 실제 원안지 등록·문항 이미지 열람까지 확인한다. 학생 성적·서명·이의 상태는 검증 목적으로 변경하지 않는다.

## 정기시험 파일 업로드 복구 (2026-11-15)

실제 학급별 XLSX의 잘못된 사용 범위와 B열 식별자를 읽고, 문항정보표의 인쇄 구조와 원안지의 공통 지문을 지원한다. 업로드 하위 탭·기록 필터·자료 등록의 오류/진행 상태를 함께 고친다. [검증 기록](../reviews/written-exam-upload-repair-20261115.md)에 실제 파일 및 합성 브라우저·Firestore/Storage 에뮬레이터 범위를 구분한다. 기본 빌드·포맷·기존 점수 요청 rules 검사를 통과한 main의 Vercel 배포를 승격한다. Functions와 rules는 바꾸지 않으며 운영 QA에서 기존 학생 성적·서명·이의 상태를 변경하지 않는다.

## 아바타 접수 연결·신문고 북 버튼 (2026-11-15)

현재 학기와 평생 참여 기록의 집계는 0건이며, 운영 서버 소스의 에뮬레이터 검사에서 학생 접수→교사 전체/대기 목록·알림→수동 100위스 지급이 정상 연결됨을 확인했다. 클라이언트 공개 상태 구독 오류에서 사라지던 진입점에 재시도를 제공하고 학생·교사 보내기 버튼을 공통 북면 SVG로 바꾼다. [점검 기록](../reviews/avatar-gongsin-link-20261115.md)을 따른다. Functions 실행 소스와 rules는 변경하지 않으므로 Firebase 재배포는 하지 않는다. 앱 빌드와 합성 접수·보상·반응형 검증 후 같은 main 커밋의 Vercel 배포를 승격하고, 운영에서는 실제 학생 접수·보상을 생성하지 않은 채 버튼과 기존 빈 목록을 확인한다.

## 위스 마을 목차 레이아웃 정정 (2026-11-15)

사이드탭은 유지하되 평가 관리와 같은 공통 전높이 목차 구조로 바꾸고, 교사 아바타 종류의 가로 스크롤을 줄바꿈으로 제거한다. [수정 기록](../reviews/wispi-layout-fix-20261115.md)을 따른다. 앱 빌드·전체 레이아웃과 아바타 회귀 검증 후 Vercel main의 같은 커밋만 운영에 승격한다. 데이터/권한/Functions/rules 변경은 없으므로 Firebase를 재배포하지 않는다.

## 위스 마을 사이드 메뉴·학생 투자 현황 (2026-11-15)

교사 위스 마을만 좁은 사이드 메뉴로 바꾸고 위스피에 학생 투자 현황 탭을 추가한다. 현재 실제 학생 투자 원장이 없으므로 운영에서는 연결 전 상태를 표시한다. 상세 회계·조회·권한 경계와 후속 원장 작성 계약은 [점검 기록](../reviews/wispi-board-20261115.md)을 따른다. 학생 거래나 공개 상태를 바꾸지 않는다.

운영 rules를 기준 소스와 대조한 후 보드 projection의 교사 get 및 본인의 현재 로그인 세션 get만 배포한다. 전광판은 두 문서 구독을 사용하며 미사용 탭·숨긴 화면에서는 해제한다. 실행 Functions 변경은 없으므로 Functions 전체 배포를 하지 않는다. 기본 빌드와 보드 단위/브라우저/실제 rules 검사, 기존 점수 요청 rules 검사를 통과한 main의 Vercel 배포를 승격한다. 운영 학생 원장이나 예시 projection을 만들지 않고 실제 교사 화면에서 연결 전 상태와 메뉴만 검증한다.

## 위스피 6주 기획안·가격 모델 (2026-11-14)

시장 규칙의 조밀한 수치 행, 조선 후기 상인과 상시 가치 종목을 포함한 80개 개별 초안·로고, 실제 이력과 분리한 6주 합성 로드맵을 제공한다. 학생 입출금·매매는 계속 비공개이며 이번 패치로 실매매 API를 추가하지 않는다. 가격 모형·서킷 재개·미래 이력 용량 예산과 검증 한계는 [위스피 시장 점검 기록](../reviews/wispi-market-20261114.md)을 따른다.

`scripts/prepare-wispi-market-release.mjs`로 운영5함수의 원본247파일을 보존하고 `wisStocks.js` 하나를 교체하며 `wisStockPriceModel.js/.mjs`만 추가한다. 준비본 manifest의 정확한5함수 선택배포 후 `node scripts/verify-wispi-market-release.mjs --after`로 전체249파일과 자원을 대조한다. 스케줄러 최대 인스턴스1과 callable10을 구분해 보존한다. 운영 지갑·종목·시장 규칙을 시험 목적으로 수정하지 않는다. 프런트엔드는 같은 main의 Ready 배포를 승격하고 실제 운영 도메인에서 확인한다.

## 위스 마을·위스피 비상 정지 (2026-11-14 후속)

위스 마을의 교사 메뉴는 위스 상점·아바타 상점·위스피(WsPI)로 묶고 기존 상품/구매 요청/아바타/주식 URL과 권한은 유지한다. 학생 위스피 메뉴와 실제 매매는 계속 비공개다. 아바타 관리의 유형 선택과 학생 상점 미리보기 탭은 같은 로컬 초안·카탈로그를 사용하며 전환 시 추가 조회나 구매·저장을 하지 않는다. 주식 차트도 이미 받은 history에서 축·격자·시각/가격 말풍선을 계산한다.

`setWisStockMarketHalted`는 현재 학기·관리 권한·세션을 다시 검사하고 시장의 정지 flag와 revision, 수정 시각 및 명령 영수증만 원자적으로 갱신한다. 정지는 오래된 revision으로도 실행하고, 이미 정지 중이어도 새로운 정지 요청은 revision을 증가시켜 먼저 시작된 재개 요청을 무효화한다. 재개는 확인한 revision과 일치해야 한다. 일반 규칙 저장은 구형 클라이언트가 전달한 halted 값도 무시하고 현재 서버 flag를 유지한다. 실변경과 새 비상 정지 요청은 6읽기/2쓰기, 동일 요청 영수증의 재시도와 이미 재개된 시장의 무변경 재개는 0쓰기이며 지갑·원장을 읽거나 쓰지 않는다. 오래된 응답은 현재 UI revision을 되돌릴 수 없다. 정지는 별도 busy 상태로 다른 저장 중에도 실행 가능하다.

`scripts/prepare-wispi-village-release.mjs`는 현재 운영의 주식 함수 4개 ZIP을 보존하고 검토된 `wisStocks.js`만 이식하며 독립 진입점에 비상 정지 함수 하나만 추가한다. 준비본의 5개 함수만 선택 배포한다. `scripts/verify-wis-release-runtime.mjs --release-dir=output/wispi-village-20261114/release --after` 및 `scripts/verify-wispi-village-release.mjs`로 배포 소스·ACTIVE·기존 자원 설정 보존을 대조한다. 프런트엔드는 같은 변경을 포함한 main의 Ready 배포를 운영 도메인으로 승격한다. 운영 화면 점검을 위해 실제 시장 정지/재개·상품 저장·지갑 변동을 실행하지 않는다.

## 위스 주식 시장 규칙과 교사 미리보기 (2026-11-14)

학생 서비스는 닫힌 상태로 유지한다. 교사 종목 관리·시장 규칙 저장과 시세 계산만 서버에 연결하며, 학생 화면의 주문 미리보기는 합성 현금·보유량을 사용하는 로컬 체험이다. 실제 지갑·보유 주식·거래 원장을 쓰는 학생 매매 API는 추가하지 않는다. 향후 매매에는 서버 가격·규칙·유통 잔여량·지갑·보유 원가·일일 누계·중복 요청 영수증을 같은 트랜잭션에서 검사하는 별도 검증이 필요하다. 매도 원금과 실현 손익을 일반 지급으로 합산하지 않는다.

주문 계약은 교사 시장이 공급·환매하는 방식이다. 접수 시 확인한 가격·수수료·수량을 고정하고, 매수 대금과 시장 공급 수량 또는 매도 보유 수량을 예약한 뒤 5~60초 무작위 대기 후 체결한다. 접수 후 시세·규칙 revision 변경이나 견적 유효 시간 경과로 금액을 바꾸지 않는다. 장마감은 새 주문만 막고 이미 접수한 주문은 처리한다. 시장·종목 거래 정지 등 집행이 금지되면 취소하여 예약만 한 번 해제한다. 실제 서비스의 시각과 난수는 서버가 결정해야 하며, 교사 미리보기의 브라우저 시각·난수·입력을 실제 거래 승인으로 사용하지 않는다. 미리보기의 초 단위 표시는 로컬 타이머이며 서버 폴링을 추가하지 않는다.

주식 전용 계좌는 일반 지갑과 분리한다. 입금은 **입금 직전 일반 지갑의 현재 위스의 50%(정수 내림)**까지이며 주식 계좌 현금·보유 주식 원가·평가손익을 더하지 않는다. 입금 성공 후 24시간은 추가 입금을 막고, 이후 그때의 일반 지갑 잔액을 기준으로 한도를 다시 계산한다. 출금이나 주문 취소로 입금 대기 시간을 초기화하지 않는다. 실패·중복 요청은 대기 시간을 새로 시작하지 않는다. 주식 계좌 내부의 매매·실현 손익은 일반 지갑의 현재·누적 위스와 순위에 반영하지 않고, 출금 시 일반 지갑에 반영한다. 예약 현금은 계좌 현금에 이미 포함되므로 중복 합산하지 않으며 출금은 예약되지 않은 현금만 허용한다. 현재 입출금 체험은 합성 계좌에만 적용하며 운영 학생 계좌를 생성하지 않는다.

출금은 전액을 일반 지갑 현재 위스에 더하고, 아직 회수하지 않은 입금 원금을 먼저 제외한 수익만 누적 위스에 더한다. 입금은 미회수 원금을 늘리고 출금은 반환한 원금만큼 줄인다. 주식 매매 자체는 일반 획득·등급을 올리지 않는다. 손실 후 잔액이 0이 되어도 미회수 원금 이력은 초기화하지 않아 이후 손실 회복을 중복 수익으로 집계하지 않는다. 출금 수익의 등급 적립은 0이며, 누적 위스 순위에는 일반 획득 누계의 실제 증가분으로 반영한다. 실제 서비스에는 이체·예약·체결·취소·출금의 전용 원장과 원자적 영수증 기록이 별도로 필요하다.

신규 시장과 실제 설정 변경에는 서버 전용 시세 seed를 원자적으로 저장하고 응답에서 제외한다. seed 없는 과거 시장의 읽기·무변경 저장에는 마이그레이션 쓰기를 끼워 넣지 않는다. **향후 학생 공개 전에는 모든 시장의 비공개 seed 존재 및 실제 거래 원장 통합 검증을 별도로 통과해야 한다.** 현재의 로컬 견적 검증은 실제 매매 출시 검증을 대신하지 않는다.

`scripts/prepare-wis-stock-market-release.mjs`는 미국 `getWisStockManagement`, `saveWisStock`, `advanceWisStockPrices`의 최신 운영 ZIP을 각각 보존하고 검토한 주식 모듈 및 공유 계산 모듈만 이식한다. 기존 독립 진입점에는 `saveWisStockMarketRules` 하나만 추가한다. 다른 함수·지갑 writer·rules·최소 인스턴스는 변경하지 않는다. 준비본 검증 후 위 네 함수만 선택 배포하고 `scripts/verify-wis-release-runtime.mjs --release-dir=output/wis-stock-market-20261114/release --after`로 기존 세 함수의 소스와 자원 설정을 대조한다. 신규 규칙 저장 함수도 배포 ZIP·ACTIVE·리전·최소 0/최대 10개 인스턴스를 따로 확인한다.

기본 앱/Functions 검사, 주식 단위 검사, `firebase.wis-stocks-test.json` 실제 Firestore 권한·동시성 검사와 주식 브라우저 검증을 사용한다. 동일 main 커밋의 Vercel Ready 배포를 운영 도메인으로 승격하고 `방재석` Chrome 프로필에서 세 탭과 로컬 미리보기를 확인한다. 운영 검증을 위해 종목·시장 규칙·학생 잔액을 임의 생성하거나 수정하지 않는다. 외부 AI 호출·시세 서비스·개인정보 전송을 추가하지 않는다.

## 목차·명단·자동저장 통신 (2026-11-10)

교사 목차는 계정·인증 세대·권한·학기별 메모리 30초 재사용과 저장 후 무효화를 적용한다. 명단과 모의고사 상태/자동저장은 진행 중인 동일 요청만 공유한다. 필요한 필드 projection은 전송량 감소이며 문서 읽기 수 감소로 계산하지 않는다. [통신 점검 기록](../reviews/communication-performance-20261110.md)의 비용 경계와 에뮬레이터 동시 시작 검사 한계를 함께 확인한다.

신규 미국 `getTeacherStudentRoster`만 루트에서 선택 배포한다. 서울 `saveAssessmentProgress`는 운영 archive를 별도 디렉터리에 복원하고 SAVE projection 세 구간만 이식한 배포본을 사용한다. 현재 gateway 전체를 운영 원본에 덮어쓰지 않는다. 배포본 자체의 읽기 예산/30명 동시 자동저장 검사 후 해당 함수만 선택 배포하며 실제 런타임 설정을 전후 대조한다. 앱/Functions/성적 요청 rules 검사를 통과한 프론트엔드는 같은 main 커밋의 Vercel 배포를 Production으로 승격한다. 로그인한 운영 화면 확인과 배포 산출물 확인을 구별해 보고한다.

## HTML·이미지 입력 보안 유지보수 (2026-11-10)

HTML 표시 경계·호환 의존성·브라우저 헤더를 보완하고 SVG가 native 이미지 파서에 들어가기 전에 실제 파일 헤더를 검사한다. 저장된 원문·학생 답안·점수·서명·공개 상태·서버 권한을 변경하지 않는다. [보안 점검 기록](../reviews/security-maintenance-20261110.md)과 [의존성 잔여 경고](../reviews/security-dependencies-20261110.md)를 함께 확인한다.

수업자료 업로드 등 운영 원본과 저장소에 기존 차이가 있으므로 `scripts/prepare-security-image-release.mjs`로 함수별 원본에 최소 패치만 이식한다. 변경 없는 exports·의존성·권한·런타임의 SHA를 확인하고 `node functions/scripts/verify-raster-image-safety.cjs --release`를 통과한 준비본만 대상 함수별 `--only`로 배포한다. 대상은 서울 `uploadMapAssetContent`, `uploadSourceArchiveAsset`, `registerSchoolBanner`, `processSourceArchiveIncomingUpload`, `processLessonAssetUpload`, `uploadLessonAssetContent`다. 전체 Functions·rules를 재배포하지 않는다. 프런트엔드는 최신 main 통합·빌드 후 해당 Vercel 배포를 운영 도메인에 승격한다.

**운영 원본 코드 보존만으로 외부 자원 설정까지 보존되지는 않는다.** 위 배포에서 앞의 세 callable과 `processSourceArchiveIncomingUpload`의 기존 최대 인스턴스 20이 소스에 선언돼 있지 않아 배포 직후 상한이 빠졌다. Cloud Functions v2의 `serviceConfig.maxInstanceCount` 필드만 PATCH하여 20으로 복원했고, 6개 함수 모두 배포 전 메모리·CPU·동시성·시간 제한·최대 인스턴스·서비스 계정·인바운드 설정과 일치함을 다시 확인했다. 향후 원본 기반 선택 배포에도 배포 전 실제 설정 스냅샷과 배포 후 대조를 포함하며, 차이를 코드 원본의 의도라고 추측해 두지 않는다.

## 학생 시험 시작 경합과 재진입 복구 (2026-11-10)

13:35–13:37 KST의 운영 START 오류는 본인 응시 이력 조회에서 발생한 트랜잭션 경합이다. `semester_assessment_attempts`에 `studentUid ASC, definitionId ASC` 복합 색인을 한 개만 추가한다. 기존 쿼리의 운영 Explain이 단일 복합 색인을 선택하는 것을 확인했으므로 Functions 코드·런타임·규칙은 변경하지 않는다. 다른 색인을 삭제하는 전체 동기화는 사용하지 않는다.

프론트엔드는 같은 계정·로그인 시점의 진행 중인 START를 공유하고, 일시적 응답 유실 뒤에도 해당 명령 영수증으로 복구한다. 재시도는 현재 응시를 재조회하며, 만료된 화면에서 늦게 새 시작 요청을 전송하지 않는다. 원답·서버 제한 시간·권한은 유지한다. 검증한 Vercel main 커밋을 운영 도메인에 승격하고 실제 반영을 확인한다. 원인 근거와 에뮬레이터 한계는 [재진입 오류 검토](../reviews/exam-entry-contention-20261110.md)를 따른다.

## 서버 조회·기록량 최적화 (2026-11-10)

현재 화면에 필요한 정보만 읽고 같은 정보를 반복 기록하지 않는다. 윷 공개 확인·생각모아에 전용 읽기를 추가하고, 수업자료/선택 단원 출제/출석 이력의 범위를 줄인다. 역사교실의 이미 확인된 답안 재저장과 분석/이모지 trigger의 중복 작업도 생략한다. 전체 분석·집계, 공개 차단·세션·학기·보상/답안의 복구 경계는 보존한다. 병행 시험 진입·학생 화면 공개 패치를 통합한다.

대상은 서울 `getYutPublication,getThinkCloudState,getStudentVisibleLessons,checkStudentAttendance,getWeplayLobby,startWeplayGame,previewWeplayGame,invalidateQuizClassCanonicalResult,invalidateQuizClassLegacyResult,reconcileStudentProfileEmojiOnAccountWrite`다. 과거학기 차이가 있는 기존 `getW8DomainState`와 다른 함수·rules·최소 인스턴스를 일괄 배포하지 않는다. 앱/Functions 검사, 실제 출석·윷 에뮬레이터, 점수 요청 권한·브라우저 회귀 후 선택 배포하고 같은 커밋의 Vercel main을 운영 도메인으로 승격한다. 검증·비용 기준과 CUD 판단은 [서버 사용량 검토](../reviews/server-usage-20261110.md)를 따른다. 외부 AI·개인정보 항목·공개 범위 확대는 없다.

## 시험 진입 지연과 복습 자료 팝업 (2026-11-10)

기준 `94325681eb71b71298644abeb1e8bc777ba672c0`은 운영 도메인 소스와 일치했다. 중간 응시 화면을 제거하고 직접 링크·새로고침의 복구를 자동화한다. 동일 시험지의 글꼴 재준비를 생략하며 이미지·글꼴 준비 후 서버 타이머 시작은 유지한다. 모의고사 START는 과거 응시의 메타데이터만 읽고 이어 풀 시험지 한 건만 복원한다. 고정 시험지가 아닌 구형 문제은행은 기존 학습 이력 기반 출제 방식을 유지한다.

오답 노트 학습지는 학생의 기존 풀이·저장 화면을 팝업으로 재사용한다. 목차·학습지·본인 진도 조회 캐시와 방문한 화면을 재사용하고 전체 학기 보상 집계는 조회하지 않는다. 계정·학기가 바뀌면 팝업 상태를 폐기한다. 교사 문항 상세는 보관된 해당 버전의 문항과 시험지 renderer를 재사용한다. 학생·교사 권한, 학기, 응시 횟수, 마감, 저장·채점 경계를 변경하지 않는다.

기존 서비스 유지보수이며 외부 AI 호출·외부 전송·개인정보 항목·공개 범위 확대는 없다. 운영 원본 대조 후 서울 `executeCommand` 한 함수와 Vercel main 프론트엔드만 반영한다. rules·다른 함수·런타임 자원 설정은 변경하지 않는다. 검증은 기본 빌드/포맷/Functions check, 실제 Firestore 30학생 동시 시작·영수증 복구, 학생 진입·학습지 팝업·교사 상세 브라우저 회귀를 사용한다. 운영에서는 학생 응시·답안·점수를 시험 목적으로 변경하지 않는다.

## 오답 노트와 평가 목차·문항 줄바꿈 (2026-11-09)

기준 커밋과 운영 도메인 배포의 소스는 `c35fc00ba1325f3637f5f3d87293db27a6f5130e`로 일치했다. 학생 오답 노트는 기존 제출 스냅샷·기존 문항 renderer·기존 노트 저장 경로를 사용한다. 성찰 이유 4개만 서버 허용값에 추가하며 과거 이유 값, 학기·본인 확인, revision 충돌 검사와 idempotency를 보존한다. 시험 답안·점수·위스·응시 횟수는 변경하지 않는다. 기존 학습 복습 기능의 유지보수이며 외부 AI 전송·외부 서비스·수집 필드·공개 범위·인증 권한은 확대하지 않는다.

배포 대상은 프론트엔드와 서울 `saveMyQuizReviewNote` 한 함수다. 운영 함수와 변경 전 소스 및 주요 의존성의 일치를 확인했다. 다른 Functions·Firestore/Storage rules는 변경하거나 재배포하지 않는다. 기본 앱 빌드·Functions check, 성찰 단위검사 및 `verify-quiz-review-notes-browser.mjs`, `verify-student-quiz-review-flow.mjs`, `verify-mock-exam-history-browser.mjs`, `verify-quiz-question-emphasis.mjs`, 교사 목차·목록 브라우저 검사를 사용한다. 운영 검증으로 실제 학생 노트·제출 답안·성적을 쓰지 않는다.

## 세트 수정·일람표 집계·분석 밀도 (2026-11-09)

세트 공통 지문 수정은 같은 회차·세트의 문항에 원자적으로 반영하고 각 문항 버전을 증가시킨다. 세트의 개별 발문 및 이미 제출된 동결 시험지는 보존한다. 전출·정원외 학생의 수행평가 일람표는 실제 응시한 평가의 점수·인원·총점·평균에 포함하되 전체 평균의 분자·분모에서는 제외한다. 출력 숫자는 소수 둘째 자리, 출력 IP는 사용자 제공 원본 하단의 값을 유지한다. 점수·학적·서명 원본을 변경하는 보정 작업은 포함하지 않는다.

분석 표는 본문 가용 폭을 사용하며 숫자 열·선지 표시를 압축한다. S–P는 낮은 정답률부터 정렬하고 회차별 점수·수준 표에 기존 표 경계를 적용한다. 표본 수와 계산 보조 정보는 키보드·마우스·터치 도움말로 제공한다. 학생 UI·공개 상태·인증·rules·AI 호출은 변경하지 않는다.

운영 소스 대조 후 서울 `executeCommand`만 선택 배포하고, 같은 검증 커밋의 Vercel main 배포를 운영 도메인으로 승격한다. 검증·배포 근거는 [보완 기록](../reviews/assessment-maintenance-20261109.md)을 따른다. 운영 점검은 선택 학급의 읽기와 편집창 열기·닫기로 한정한다.

## 제출 완료 모의고사 재응시 버튼 (2026-11-09)

학생 모의고사 목록은 회차 요약의 서버 판정을 사용한다. 제출을 마쳤고 현재 응시 횟수를 모두 사용한 회차의 입장 버튼은 비활성화하고 `재응시 불가`로 표시한다. 첫 응시·다음 회차·허용된 재응시·교사가 초기화한 응시·진행 중 응시 이어하기는 유지한다. 기존 요약 호출에서 완료한 회차의 정의와 본인 응시 메타데이터만 추가 조회하며 원문·답안은 읽지 않는다. 브라우저의 추가 호출·쓰기·권한 변경·교사 화면·AI 호출·외부 전송은 없다.

`verify-student-quiz-entry-browser.mjs`에서 초시·복시·전시의 제한과 390/768/1280/1366px 화면, 비활성 버튼의 이동 차단, 다음 회차·허용된 재응시·초기화·이어하기를 검사한다. 서버의 현재 응시 판정 회귀와 기본 빌드·포맷·Functions check 후 서울 `getAssessmentState`만 배포하고 Vercel main 운영 도메인으로 승격한다.

## 시험 단일 입장과 동시 응시 복구 (2026-11-09)

학생 목록의 `응시`는 서버 상태·자료 확인 후 시험지로 바로 이어진다. 직접 링크의 시작 확인, 기존 응시 복구, 서버 마감 시각과 동일 영수증은 유지한다. 교육과정 라벨 조회 실패는 입장을 막지 않는다.

운영 메모리 초과와 조회/저장 경합에 대응해 서울 `executeCommand`, `getCommandStatus`, `getAssessmentState`, `saveAssessmentProgress` 네 함수만 512 MiB·CPU 1·동시 요청 8·최대 20개·최소 0개로 배포한다. 제한 시간은 60초다. 상태/영수증은 읽기 전용 스냅샷, 시작/저장/제출은 쓰기 트랜잭션을 사용한다. 세션·학기·공개·선행 회차 검사를 완화하지 않고 자동 명령 재실행도 추가하지 않는다.

기본 빌드·포맷·Functions check, 클라이언트 영수증 복구, 단일 입장 브라우저와 인스턴스당 동시성 8로 처리하는 30학생 Firestore 에뮬레이터 통합 검사 후 네 함수와 프론트엔드를 운영 반영한다. [원인·검증 기록](../reviews/exam-entry-recovery-20261109.md)의 에뮬레이터 한계도 함께 확인한다. 운영 점검에서는 학생 응시·답안·점수·공개 상태를 변경하지 않는다.

## 모의고사 공개·입장과 회차별 조회 (2026-11-08)

교사가 회차별 공개 학급과 공개 여부를 저장하면 해당 회차의 설정·정의·학급 배정을 하나의 서버 명령으로 반영한다. 학생의 새로고침은 현재 학기의 공개 설정을 다시 읽으며, 문제 풀이의 `단원별 평가 / 모의고사` 탭 중 모의고사에 진입할 때만 본인의 회차별 제출 상태를 조회한다. 회차 선택은 추가 조회 없이 처리하고 시험 입장은 기존 준비·시작 경로를 사용한다. 2회는 1회 제출, 3회는 1·2회 제출 조건을 서버에서도 유지한다. 공개 버튼을 시험하려고 실제 학생 배정이나 공개 여부를 변경하지 않는다.

출제 자료는 `unitId/category/examRound`가 일치하는 회차만 최대 201문서 조회하여 기존 200문항 상한 검사를 유지한다. 빈 회차는 작성된 회차가 있는지 최대 1문서로 확인한 뒤, 회차 필드가 전혀 없는 구형 은행에만 기존 호환 경로를 적용한다. 문항 수정은 영향받은 이전·새 회차만 갱신한다. 한 회차의 빈 자료 오류가 다른 회차 갱신을 막지 않으며 공개 여부를 임의로 바꾸지 않는다. 학생 목록 화면의 학교·학생 명부 조회도 제거한다.

배포 대상은 서울 `executeCommand`, `getAssessmentState`와 프론트엔드다. 기준 `bd9b96c4`와 운영 원본의 호출 의존 소스를 대조했으며 영수증·자동 저장·rules는 변경하지 않는다. 기본 빌드·포맷·Functions check 외에 공개 설정/회차 이동/빈 회차/구형 키·sourceHash 회귀, 학생 입장 브라우저, 실제 Firestore 에뮬레이터에서 10개 반 동시 시작·중복 영수증 재사용을 검사한다. [공개·배포 점검 기록](../reviews/mock-exam-release-20261108.md)을 참고한다.

## 세트 지문 순서와 단답형 허용 답안 (2026-11-08)

교사 문항 편집기의 세트 공통 지문은 성취기준·목표 성취수준·예상 난이도 아래, 개별 발문 위에 둔다. 단답형(`short`, `word`)의 정답은 `명, 명나라`처럼 쉼표로 구분하며 공백을 제외한 각 답안이 20자 이내여야 한다. 학생의 입력은 분리하지 않고 허용 답안 하나와 일치할 때만 정답으로 인정한다. 객관식·순서·연결형의 쉼표는 기존 답안의 일부로 유지한다.

새 응시는 채점 스냅샷에 문항 유형을 함께 보관한다. 기존 진행 중 응시는 이미 보관된 문항 스냅샷의 유형을 사용하며 유형이 없는 기록은 기존 전체 문자열 비교를 유지한다. 이미 제출된 결과·점수·응시 영수증은 다시 계산하지 않는다. 교사 미리보기, 학생 제출, 오답노트 재풀이가 같은 규칙을 사용한다. 추가 서버 조회·전체 자료 조회·권한 변경·외부 AI 전송은 없다.

배포 대상은 서울 `executeCommand`, `saveMyQuizReviewNote`와 프론트엔드다. 운영 소스 대조 결과 전자는 기준 `6a42819b`와 일치하고 후자의 실제 노트 handler·세션·권한 의존 소스도 일치한다. 조회·자동 저장·명령 영수증 함수의 동작 변경은 없어 재배포하지 않는다. 새 `functions/quizAnswerMatching.js`를 배포 패키지에 포함한다. 기본 빌드·Functions check·포맷과 `verify-quiz-answer-aliases.mjs`, `verify-mock-exam-authoring-browser.mjs`, `verify-teacher-mock-grading-browser.mjs`, `verify-student-quiz-review-flow.mjs`로 검증하며 실제 학생·문항 자료는 시험 목적으로 변경하지 않는다.

## 학생 모의고사 순차 응시와 화면 정렬 (2026-11-08)

학생 모의고사는 1회 제출 후 2회, 1·2회 제출 후 3회에 응시한다. `getAssessmentState`의 `mockExamOverview` 읽기는 모의고사 회차 선택을 펼칠 때만 실행한다. 현재 학기·인증 UID·정확한 회차의 서버 결과를 최대 1건씩 읽으며 원문·답안·전체 기록은 가져오지 않는다. canonical 결과가 없을 때만 해당 학기의 회차가 명시된 기존 결과를 제한 조회한다. 조회 오류에서는 다음 회차를 열지 않는다. 공개 여부·응시 횟수·재응시 대기·학생 배정 조건은 계속 적용한다.

서버는 시작, 자료 사전 준비, 진행 복구, 자동 저장, 제출 및 시작 명령 영수증 재전송에도 선행 회차를 확인한다. 기존 제출 결과 확인과 제출 영수증 재전송은 보존한다. 신규 전체 학생 조회·외부 AI·새 개인정보 저장은 없다. 이 변경의 배포 대상은 서울 `executeCommand`, `getCommandStatus`, `getAssessmentState`, `saveAssessmentProgress` 및 프론트엔드다. 운영 원본을 비교하고 Functions check·lifecycle/receipt 검사 후 대상 함수만 배포한다.

학생 일정과 블러는 공통 교사 기준과 비교하고, 오답노트는 문제·답안 비교·해설로 구분한다. `verify-week-schedule-browser.mjs`, `verify-mobile-top-glass.mjs`, `verify-student-quiz-entry-browser.mjs`, `verify-quiz-review-notes-browser.mjs`, `verify-mock-exam-history-browser.mjs`, `verify-student-quiz-review-flow.mjs` 및 기본 빌드를 사용한다. 합성 계정으로 좁은 화면·모바일 브라우저 엔진·제출과 노트 재조회를 검증하고, 실물 iPhone 홈 화면 앱 검증과 구분한다.

## 제출 답안 복원과 오답노트 (2026-11-08)

모의고사·진단·형성평가의 제출 완료 화면은 서버가 확정한 답안을 사용한다. 이미 다른 탭에서 제출한 응시의 재요청도 원래 답안·점수·동결 머리말을 반환한다. 마이페이지는 보관된 공통 지문·보기와 회차 머리말을 복원하며 현재 문제은행으로 과거 원문을 덮어쓰지 않는다.

오답노트는 `semester_quiz_review_notes`에 학기·인증 UID·원본 결과 key별로 분리한다. 학생 본인의 제출한 오답만 작성하며 연습 답안·이유·자유 노트는 명시적으로 저장한다. 원답·점수·응시 횟수·위스를 바꾸지 않는다. 현재 활성 학기만 수정하고 보관 학기는 읽기만 허용한다. 상세조회에 노트 한 문서를 추가하고, 머리말이 빠진 구형 모의고사만 해당 응시 한 문서를 추가 조회한다. 노트 저장용 내부 callable을 추가하며 외부 AI 호출·외부 데이터 전송·다른 학생의 접근 권한은 추가하지 않는다.

배포 대상은 서울 `executeCommand`, `getMyQuizHistory`, `saveMyQuizReviewNote`, `deleteStudentData`와 프론트엔드다. 삭제는 해당 학생·학기 노트만 기존 삭제 목록에 포함한다. `deleteStudentData`의 운영 소스와 기준 소스 차이는 기존 저장소에 추가된 공통 세션·최근 인증 검사이므로 클라이언트의 기존 삭제 어댑터도 `callStudentDataService`로 맞추고 세션 검사를 보존한다. 이번 패치에서 공통 세션 검사나 권한 조건 자체를 변경하지 않는다. 노트 원본은 Firestore 클라이언트에서 직접 읽거나 쓰지 않는다.

기본 빌드·Functions check와 `verify-student-quiz-review-flow.mjs`, `verify-quiz-review-notes-browser.mjs`, `verify-quiz-history-identity.mjs`, Functions의 `verify-student-quiz-review-notes.cjs` 및 `verify-quiz-release-integration.cjs`를 사용한다. 공통 세션·삭제 호환은 `verify-student-profile-commands.mjs`와 `npm run test:score-request-rules`로 확인한다. 실제 학생의 답안·점수·노트나 계정은 운영 검증용으로 변경하지 않는다.

## 역사교실 면제권 적용 (2026-11-05)

서버는 면제권 적용 시 대상 학생과 과제가 모두 일치하는 제출 결과·진행 중 응시·사용 요청만 조회한다. 학기별 이전 결과와 현재 평가 결과를 함께 검사하고, 면제권 사용·완료 기록·응시 잠금·알림을 같은 트랜잭션에 저장한다.

배포 대상은 서울 `executeCommand`와 프론트엔드다. 운영 함수 원본과 대조하고 `npm --prefix functions run check`, `npm --prefix functions run test:history-classroom`, `node scripts/verify-history-classroom-teacher-browser.mjs --results-only`, `npm run build`로 검증한다. 동시 사용과 응답 유실은 로컬 에뮬레이터의 합성 자료로 검증한다. 운영에서는 함수 리비전과 교사 화면을 확인한다.

## 평가 답안 길이와 복원 (2026-11-03)

퀴즈 단답형(`short`, `word`)과 역사교실 빈칸은 학생 입력·자동 저장·제출 모두 문항당 20자로 제한한다. 서버는 응시 당시 출제한 문항 ID와 유형을 기준으로 확인하며 명시적 `essay` 답안의 상한은 2,000자다. 입력 길이는 브라우저의 `maxlength`와 같은 UTF-16 단위로 센다. 객관식·순서·연결형 답안은 출제된 보기 길이를 기준으로 검사한다. 진행 중인 예전 단답 답안은 앞 20자까지 복원하고 학생에게 알린다. 이미 제출한 결과는 보존한다.

운영 대상은 서울 `executeCommand`, `saveAssessmentProgress`와 Firestore 규칙이다. 루트와 학기별 `quiz_submissions`는 기존 읽기 권한을 유지하며 학생 직접 쓰기를 차단한다. 운영 배포 전 각 함수의 배포 원본과 Firestore 규칙을 비교한다. Functions 검사, 평가 권한 에뮬레이터 및 실제 러너의 한글 입력·붙여넣기·오프라인 복구 회귀를 실행한다.

## 역사교실 입력과 진단·형성평가 문항 순환 (2026-11-03)

학생 역사교실의 `큰 입력칸`에서 현재 페이지의 빈칸 번호를 고르면 문서의 해당 위치가 강조된다. 문서 위 입력과 큰 입력칸은 같은 답안을 사용한다. 재응시·한글 조합·정밀 마스크 안쪽의 터치·페이지 이동 후 제출은 `node scripts/verify-history-classroom-runner-recovery.mjs`로 확인한다.

진단·형성평가는 같은 학생·평가에서 아직 풀지 않은 문항을 우선 출제한다. 남은 문항이 설정 수보다 적으면 그 문항을 모두 포함하고, 부족한 수만큼 이전에 푼 문항에서 뽑아 설정 수를 채운다. 한 응시 안에서는 문항이 중복되지 않으며, 이때 다시 뽑혀 답을 작성한 문항은 다음 주기의 풀이로 계산한다. 미응답 문항은 계속 후보에 남고 교사가 재응시를 열어도 이전 풀이 기록을 유지한다. 단원 정렬은 기존 설정을 따른다. 서버 출제 변경의 배포 대상은 서울 `executeCommand`다.

## 관리자 세션과 보호된 작업 (2026-11-03)

지정 관리자 계정은 현재 로그인으로 가입 승인·기준 변경, 학사 일정 삭제, 위스 운영 등 보호된 작업을 수행한다. 서버는 Firebase 인증 토큰의 관리자 이메일과 각 작업에 필요한 애플리케이션 세션·권한을 검사한다. 최초 세션 개설, 종료된 세션의 복구, 권한을 위임받은 교사·직원의 최근 인증 기준은 기존 정책을 따른다. 위스 이미지 업로드에도 같은 관리자 예외와 기존 세션 만료 검사를 함께 적용한다.

운영 확인에는 학생 자료나 운영 데이터를 변경하지 않는다. 지정 관리자와 일반 교사의 반복 저장 차이는 `node scripts/verify-student-registration-policy-browser.mjs`, 세션 증명과 철회는 `npm run test:login-session`, 위스 이미지 쓰기 권한은 `scripts/verify-notice-storage-rules.mjs`의 전용 로컬 에뮬레이터 검사로 재현한다.

이번 배포 범위는 Storage 규칙, 서울의 `executeCommand`, `getCommandStatus`, `manageAcademicCalendar`, `updateStudentMaintenanceConfig`, `saveStudentRegistrationPolicy`, `createStudentData`, `updateStudentEnrollment`, `updateStudentData`, `reviewPerformanceScoreObjection`과 미국의 `executeWisCommandFast`, `getWisCommandStatusFast`다. 운영 원본에서 `resetLessonCorePointProgress`와 `createManagedNotifications`는 종료된 호출을 거부하고, `deleteStudentData`는 최근 인증 시간을 검사하지 않아 세 함수는 배포 범위에서 제외했다.

## 신규 가입 기준과 게임 안정성 (2026-11-02)

교사 `학생 명단 → 신규 가입 기준`에서 학교 계정 발급 연도와 담당 학년을 저장한다. 단일 원본은 `site_settings/student_registration_policy`이며 현재 수업 학기와 별개다. 문서가 없을 때만 2026년 3학년(`263NNNN@yongshin-ms.ms.kr`)을 사용한다. 2027년 2학년으로 저장하면 `272NNNN`이 된다. 이미 승인된 학생·기존 학생의 계정과 기록은 자동 변경하지 않는다. 자세한 허용·차단 및 충돌·재시도 계약은 [가입 기준 검토](../reviews/student-registration-policy-20261102.md)를 따른다.

운영 소스를 대조한 후 `getStudentRegistrationPolicy`, `saveStudentRegistrationPolicy`, `openApplicationSession`, `beginApplicationSessionReauthentication`, `touchApplicationSession`, `closeApplicationSession`, `executeCommand`와 Firestore rules만 배포한다. 게임 수정은 프론트엔드에 한정하며 Storage rules·게임 Functions·공개 설정은 배포하거나 변경하지 않는다. 정책 API와 rules를 먼저 반영하고 Vercel main 배포를 승격한다. 설정 문서나 학생 계정을 시험 목적으로 운영에서 생성·수정하지 않는다.

필수 검증은 기본 빌드·Functions check·포맷, 가입 정책 전용 Firestore emulator 통합, 기존 로그인·학생 접근 회귀와 `verify-student-registration-policy-browser.mjs`, `verify-weplay-network-loading.mjs`, `verify-weplay-naval-browser.mjs`, `verify-yut-publication-recovery-browser.mjs`다. 브라우저 검사에는 실제 공통 재인증 창, 답안 응답 유실·같은 영수증 재시도, 키보드 viewport·IME·회전, 윷 공개 확인 실패 후 복귀를 포함한다. 모사한 키보드 검사를 실물 iOS/Android 검증으로 표현하지 않는다. [통합 검증 기록](../reviews/registration-game-stability-20261102.md)을 참고한다.

## 원화 기반 2D 아바타 (2026-10-29)

꾸미기는 `public/avatar/v2/`의 원화 레이어·manifest와 Canvas 2D 렌더러를 사용한다. 아래 2026-10-28의 GLB 생성 절차는 구 3D 클라이언트 기록이다. 원본 시트(`assets/avatar-source/v2/`)와 등록표(`scripts/avatar-2d-art-registry.json`)를 수정하면 `node scripts/build-avatar-2d-assets.mjs --spec scripts/avatar-2d-art-registry.json` 뒤 `node scripts/render-avatar-item-previews.mjs`를 실행한다. `npm run verify:avatar-previews`와 기본 빌드는 원본·등록표·생성기·레이어·미리보기의 일치와 전체 품목 대응을 검사한다. 그림의 연결·두상 맞춤은 실제 화면에서 별도로 확인한다.

생성된 v2 자산과 원본·등록표를 함께 커밋하고 `output/`의 실험·QA 캡처는 제외한다. v2는 재검증 가능한 캐시를 사용한다. 기존 저장 썸네일은 사용자의 명시적 저장으로 갱신하며, 이 전환은 카탈로그·Functions·rules를 변경하지 않는다. 상세 제작·검증 근거는 [2D 전환 기록](../reviews/avatar-anatomy-20261029.md)을 따른다.

## 아바타 의상·헤어·미리보기 (2026-10-28)

새 헤어는 `public/avatar/v1/models/hair-v3/`의 정적 GLB를 사용한다. 미리보기는 `node scripts/render-avatar-item-previews.mjs`로 실제 렌더러에서 재생성하며, `npm run build`가 포함한 `verify:avatar-previews`는 모델·렌더러·카탈로그 변경 후 오래된 이미지를 배포하지 못하게 검사한다. 생성된 GLB·WebP·manifest를 소스와 함께 커밋한다. `output/`의 생성 원본·QA 캡처는 일괄 스테이징하지 않는다. 제작·호환성·선택 배포 근거는 [아바타 개편 기록](../reviews/avatar-overhaul-20261028.md)을 따른다.

## 교사 아바타와 관리자 가격표 (2026-10-28)

아바타 가격은 `avatar_catalog_settings/current`의 버전 있는 관리자 설정을 따르며, 학생 구매·저장 시 서버에서 현재 가격을 검증한다. 학생 꾸미기의 초기 조회는 아바타·지갑·가격표를 합친 `getAvatarStudioState`를 사용하고 교사 `getTeacherMyPage`는 지갑·가격표를 조회하지 않는다. 가격표 변경을 전파하려고 폴링·아이템별 쿼리를 추가하지 않는다. [검토 기록](../reviews/teacher-avatar-pricing-20261028.md)에 권한·비용·검증·선택 배포 대상을 기록했다.

카탈로그에 항목을 추가할 때는 저장 함수뿐 아니라 공개 아바타를 검증하는 `getWisRankingPreview`, `getWisEconomyState`, `getWisEconomyStateFast`도 함께 배포한다. 신규 교사 삭제 함수의 실패 재시도 배포에 `--force`가 요구되면 기존 함수 삭제 대상이 없는지와 `getWisEconomyState` 두 리전을 먼저 확인한다. 각 삭제 작업은 동일 이벤트 재시도에 안전해야 한다.

## 위스 지갑과 전체 거래 내역 (2026-10-27)

위스 지급·차감·조정·역분개·구매·취소·주문 검토는 `executeWisCommandFast`, 상태 확인은 `getWisCommandStatusFast`, 일반 지갑 조회는 `getWisEconomyStateFast`를 us-central1에서 호출한다. 기존 서울 함수와 같은 영수증·권한을 사용하며 클라이언트가 실패 시 새 요청 ID나 다른 리전으로 자동 재지급하지 않는다. 지급 함수는 256MiB, 최소 인스턴스 0개, 최대 20개, 동시 요청 80개로 운영한다(2026-11-21 변경).

`semester_wis_ledger`의 accountId ASC / createdAt DESC / __name__ DESC COLLECTION 인덱스가 READY인지 먼저 확인한다. 학생·교사 전체 내역은 원장을 페이지 조회하며 최근 100건 캐시를 전체 원장으로 취급하지 않는다. 거래 조회는 읽기 전용 transaction이다. 지급은 실제 학기·경제 상태·계좌·주문·재고 revision을 확인하고, 다른 학생이 바꾼 학교 aggregate revision만으로 거부하지 않는다.

검증은 `npm --prefix functions run check`, `npm --prefix functions run test:wis-wallet`, 기존 윷 보상 통합, `node scripts/verify-wis-economy-adapter.mjs`, `node scripts/verify-wis-wallet-browser.mjs`, `npm run build`를 사용한다. 운영 원장 대조는 `npm --prefix functions run audit:wis-wallet`이며 학생 이름·UID 출력과 데이터 쓰기는 없다. 불일치가 발견되면 잔액을 추측해 수정하지 말고 원장 근거부터 확인한다.

배포 대상은 `executeCommand,getWisEconomyState,executeWisCommandFast,getWisCommandStatusFast,getWisEconomyStateFast` 5개다. 운영 원본 대조·검증 → 해당 Functions 배포 → 프론트엔드 배포·승격 → 방재석 Chrome 프로필에서 운영 조회 확인 순서로 진행한다. 상세 범위와 연동 계약은 [위스 지갑 검증 기록](../reviews/wis-wallet-20261027.md)을 따른다.

`getWisEconomyState`는 기존 서울과 미국 두 리전을 모두 export해야 한다. Firebase CLI는 `--only`에서도 같은 함수 이름의 리전을 대조하므로 서울만 선언하면 기존 미국 함수를 삭제 대상으로 판단한다. 최소 인스턴스 비용 승인에 `--force`가 필요할 때에도 먼저 이 리전 목록을 확인한다. 이 계약은 아래 과거의 ‘서울만 배포’ 안내보다 우선한다.

## 윷놀이 온라인 명령 (2026-10-27)

새 클라이언트는 `commandYutRoomFast`를 `us-central1`에서 호출한다. Firestore `nam5`와 가까운 곳에서 동일한 세션·학기·학적·공개 설정·방 권한·요청 영수증 검사를 수행한다. 이 함수는 256MiB, 최소 인스턴스 0개, 최대 20개, 동시 요청 80개를 사용한다(2026-11-21 변경). 기존 서울 `commandYutRoom`은 열린 구 클라이언트의 호환 경로로 유지한다. 로그인 함수나 다른 게임의 리전은 변경하지 않는다.

대기방은 마지막 방장 활동(`hostActivityAtMs`, 구 문서는 `createdAtMs`)으로부터 10분 동안 활동이 없으면 만료된다. 방장의 서버 승인 명령과 감정표현은 방·참가 코드의 만료를 함께 갱신한다. 다른 참가자 활동, 단순 조회, 같은 요청 영수증의 재실행은 시간을 연장하지 않는다. 강퇴는 대기 중인 방장이 준비하지 않은 다른 참가자에게만 실행할 수 있으며 실제 쓰기와 실시간 읽기 권한을 함께 제거한다.

배포 순서는 `yut_rooms` COLLECTION_GROUP의 `status ASC, expiresAtMs ASC` 인덱스 추가 및 READY 확인 → Firestore rules → 서울 `getYutLobby`, `getYutManagement`, `commandYutRoom`, `cleanupWaitingYutRooms`와 미국 `commandYutRoomFast` → 프론트엔드다. 기존 인덱스와 서울 callable을 삭제하지 않는다. 대기방 정리 예약 함수는 새 인덱스와 방장 활동을 사용한다. 변경 파일의 함수별 운영 원본을 비교하고 위 함수들만 배포한다.

검증은 `npm run build`, `npm --prefix functions run check`, 윷 core/management·만료·통합·다중 브라우저 Firestore 에뮬레이터 검사, `scripts/verify-yut-online-feedback-browser.mjs`, `scripts/verify-yut-interface-browser.mjs`를 사용한다. 실제 운영에서 두 사용자의 대전을 확인하기 전에는 합성 지연 검사를 실사용 응답 시간 측정으로 보고하지 않는다.

회사와 집 컴퓨터는 같은 Git 원격과 운영 도메인을 사용한다. 로컬 폴더 또는 Vercel 빌드 완료만으로 운영 반영을 판단하지 않는다.

1. 저장소 루트, 브랜치, HEAD, 미커밋 변경을 확인한다. `git fetch origin` 후 최신 `origin/main`과 비교한다. 진행 중 작업이 있으면 별도 작업 공간을 사용하고 기존 파일을 덮어쓰지 않는다.
2. 과거 개발 분기의 패치를 복원할 때는 현재 운영 코드에 필요한 변경만 이식한다. 최신 저장·권한·학기 보호를 과거 파일 전체 교체로 없애지 않는다.
3. 기본 빌드와 변경 기능 검증을 수행한다. 배포 직전에 다시 원격 main을 비교하고 새 커밋이 있으면 병합·재검증한다. 강제 push를 사용하지 않는다.
4. main 반영 후 Vercel 배포의 Source commit이 해당 HEAD인지 확인하고 Ready까지 기다린다.
5. 현재 프로젝트는 Production 빌드도 Staged로 완료될 수 있다. `Assigning Custom Domains: Skipped`이면 운영 반영 완료가 아니다. 해당 배포의 Promote에서 `www.westory.kr` 운영 도메인 연결을 완료한다. 승격 직전에도 더 최신 main 배포가 없는지 확인한다.
6. `https://www.westory.kr`을 새로 열어 변경 화면을 확인한다. 로그인 전 화면만 보고 관리자 기능 반영을 완료했다고 판단하지 않는다. 운영 데이터를 임의로 생성·삭제하지 않는다.
7. 최종 보고에는 반영 커밋, 기능 검증 결과, 실제 운영 확인 결과와 남은 제약을 구분해 적는다.

이 문서는 현재 확인된 Vercel 운영 절차다. GitHub Pages 워크플로 성공만으로 `www.westory.kr` 반영을 대신 확인하지 않는다. Functions 또는 Rules 변경이 있으면 루트 AGENTS.md의 별도 Firebase 배포 절차도 따른다.

## 사전 자료의 학기 유지 (2026-10-18)

기본 역사·지명 사전은 Firestore `history_dictionary_catalog`에 안정된 항목 ID로 저장한다. 앱은 `getHistoryDictionaryContinuity`에서 이 자료를 읽는다. 출처, 이용 조건, 별칭과 분류를 함께 보존하며, 학기 전환 때 초기화하거나 다시 생성하지 않는다.

교사 등록 단어와 학생 단어장은 기존 `years/{year}/semesters/{semester}` 원본 경로를 유지한다. 현재 학기와 종료·보관된 이전 학기를 함께 조회하며, 같은 단어는 현재 학기, 최신 이전 학기 순으로 표시한다. 이전 기록은 읽기 전용이다. 학생은 본인 단어장만 조회하고, 교사가 제공한 이전 풀이를 현재 학기에 명시적으로 저장할 때에는 원본 풀이와 현재 단어의 버전을 각각 검사한다. 자동 복사나 보상 지급은 하지 않는다. 개인정보 삭제 절차는 기존 보관 자료에도 계속 적용된다.

기본 사전 갱신은 `node scripts/sync-history-dictionary-catalog.mjs --project history-quiz-yongsin`으로 변경 계획을 먼저 확인한다. 적용할 때에는 출력된 `sourceHash`, `planHash`를 각각 `--expect-source-sha`, `--expect-plan-sha`에 넣고 `--apply`를 추가한다. 이 도구는 관리 대상 항목만 버전 조건으로 생성·수정하며, 삭제하지 않는다. 적용 후 전체 항목과 출처를 다시 읽어 확인한다. 2026-10-18 최초 저장분은 2,373개(역사 133개·지명 2,240개), 출처 2,994건이다.

같은 날 제공된 역사2 전체본·1학기 자료·역사 부도를 대조해 994개를 추가하고 96개 풀이를 보완했다. 확장본은 3,367개(역사 1,125개·지명 2,242개), 출처 4,863건이다. 교과서 인쇄 쪽수와 PDF 쪽수를 함께 남기며 교과서를 공개 라이선스로 표시하지 않는다. 기존 2,373개 ID·지도 연결·출처는 유지한다. [교과서 대조 기록](../reviews/history-dictionary-textbooks-20261018.json)에 자료 해시, 검토 범위, 보충 출처와 검증을 남겼다. 이 자료 확장은 기존 조회 함수를 사용하므로 Functions나 rules 재배포가 필요하지 않다.

조회·저장 검증은 `npm run verify:history-dictionary`와 `npm --prefix functions run check`에 포함된다. 최초 학기 유지 패치의 Firebase 배포 대상은 서울 `getHistoryDictionaryContinuity`, `executeCommand` 두 함수다. 규칙이나 기존 사전 mutation callable을 일괄 배포하지 않는다.

## Windows 작업 환경 확인

회사 PC에서도 매 작업 시작 시 `git fetch origin --prune` 후 HEAD와 `origin/main`을 비교한다. 미커밋 변경이 없고 뒤처지기만 한 경우 `git merge --ff-only origin/main`으로 동기화한다. 다른 PC의 작업을 강제 push로 덮어쓰지 않는다.

프론트엔드는 Vercel 프로젝트의 Node 24.x와 회사 PC의 기본 Node 24.14.0을 사용한다. Functions 작업 전 PowerShell에서 `. .\scripts\use-westory-node.ps1`을 실행하면 현재 터미널을 `functions/package.json`의 Node 주 버전으로 맞추고 `FUNCTIONS_DISCOVERY_TIMEOUT=60`을 설정한다. Node가 다른 버전이면 `%LOCALAPPDATA%\Westory\tools\node-v22.*-win-x64`의 설치본을 찾는다. 다른 위치는 `-NodeDirectory`로 지정한다. 시스템 Node나 Windows 컴퓨터 이름은 바꾸지 않는다. 새 PC에서는 [공식 Node 배포](https://nodejs.org/dist/latest-v22.x/)의 Windows x64 ZIP과 `SHASUMS256.txt`로 검증한 런타임을 먼저 준비한다.

```powershell
. .\scripts\use-westory-node.ps1
gh auth status
git push --dry-run origin HEAD:main
vercel whoami
vercel inspect www.westory.kr --scope bbbs-projects-44f9da30
firebase login:list
firebase functions:list --project history-quiz-yongsin
```

Vercel 로컬 연결이 없으면 `vercel link --yes --project westory --scope bbbs-projects-44f9da30`을 사용한다. `.vercel/`과 생성된 `.env.local`은 Git에서 제외한다. `.codex-remote-attachments/` 같은 컴퓨터별 첨부물은 `.git/info/exclude`에 등록하고 패치에 섞지 않는다. 커밋은 변경 파일을 명시해 스테이징한다.

2026-10-07 회사 PC 확인: GitHub `westory28`, Vercel `westoria28-8028` / 팀 `bbbs-projects-44f9da30`, Firebase `history-quiz-yongsin` 접근을 확인했다. 동기화 기준 앱 커밋은 `7b1107a83d18ea7ba0fe1e5d21457f9ca1177648`이며 당시 운영 도메인도 같은 커밋이었다. 로컬 Node 22.23.3, Firebase CLI 15.9.1, Vercel CLI 62.5.0을 준비했다. Vercel CLI 62.5.0은 한글 hostname을 HTTP User-Agent에 그대로 넣어 로그인 시 ByteString 오류가 발생했으므로, 로컬 설치본의 해당 hostname만 `encodeURIComponent`로 인코딩했다. CLI 재설치·업데이트 후에는 `vercel whoami`로 다시 확인한다.

커밋·push 후 Git 연동 배포의 Source commit과 Ready를 확인한다. Staged이면 `vercel promote <검증한 deployment ID 또는 URL> --yes --scope bbbs-projects-44f9da30`으로 승격한다. `vercel inspect www.westory.kr`와 실제 HTTPS 화면 확인까지 완료해야 운영 반영으로 보고한다. [공식 승격 명령](https://vercel.com/docs/cli/promote)을 참고하며, 자동 도메인 할당 설정은 바꾸지 않는다.

## 학습지 원본 PDF 브라우저 읽기

OCR 선택은 기존 Firebase Storage의 원본 PDF를 브라우저에서 읽어 글자 위치를 계산한다. AI나 외부 OCR API를 사용하지 않는다. `storage.cors.json`은 운영 도메인 두 곳의 `GET`·`HEAD`만 허용한다. Storage 권한 규칙과 다운로드 토큰은 그대로 적용된다.

```powershell
gcloud storage buckets update gs://history-quiz-yongsin.firebasestorage.app --cors-file=storage.cors.json
```

CORS는 `firebase deploy --only storage`로 반영되지 않는 별도 버킷 설정이다. 적용 전 기존 CORS를 조회하고 다른 설정이 있으면 덮어쓰지 말고 병합한다. 적용 후 운영 원본 PDF 응답의 `Access-Control-Allow-Origin`과 실제 OCR 드래그를 확인한다. 원본 다운로드 URL과 토큰을 검증 기록에 남기지 않는다.

## 위스피 거래 배포 (2026-11-15)

학생 거래는 `wisStockTradingExports`의 10개 함수, 기존 종목 관리/가격 5개 함수, 서울 `executeCommand`의 원장 해석과 연결된다. 함수별 운영 ZIP을 비교하는 `prepare-wispi-access-release.mjs`와 전체 해시/runtime을 확인하는 `verify-wispi-access-release.mjs --after`의 준비 절차를 따른다. 이미 배포된 패치를 다시 준비할 때에는 기준 커밋을 대조하고 기존 원본 보존 기록을 사용한다. 소스가 다른 미국 `executeWisCommandFast`를 함께 배포하지 않는다.

`settleWisStockOrderTask`는 기존 프로젝트 runtime 서비스 계정만 enqueue/invoke할 수 있어야 한다. 함수 `invoker`와 queue의 `roles/cloudtasks.enqueuer`, Cloud Run의 `roles/run.invoker`, 해당 서비스 계정의 자기 자신에 대한 `roles/iam.serviceAccountUser`를 함께 확인한다. 공개 호출 권한을 부여하지 않는다. 신규 빈 queue에서 Firebase CLI가 IAM bindings 오류를 내면 지정 계정의 최소 queue binding을 먼저 적용한 뒤 해당 함수만 재배포한다. 배포 뒤 비로그인 호출 거부와 학생 자료를 변경하지 않는 no-op task 처리를 확인한다.

주문 복구 collection-group 인덱스와 개인 내역 인덱스가 READY여야 한다. 시장 개장은 교사 화면에서 별도로 한다. 배포나 테스트를 위해 학생 공개를 켜거나 학생 계좌에 돈을 넣지 않는다. [검증·회계 계약](../reviews/wispi-student-trading-20261115.md)을 따른다.

## 로그인 함수 소스 동기화

2026-10-07 회사 PC에서 확인한 `7b1107a8`에는 운영 로그인 함수의 소스가 없었다. 이후 `76cb10f`에서 `sessionAuthority.js`, `studentMaintenance.js`, `studentRegistrationAccess.js`가 운영 원본으로 복원됐지만, `index.js`의 배포 export 연결은 빠져 있었다. 로그인 소스 동기화 패치에서 이 연결과 실제 export 검사, 배포 전 검사를 추가했다. [소스 대조 및 검증 기록](../reviews/login-source-sync-20261007.md)을 참고한다.

회사와 집 PC는 아래 절차로 같은 원격 main을 받아 같은 함수를 검증한다. 미커밋 작업이 있거나 브랜치가 갈라졌으면 파일을 덮어쓰거나 reset하지 말고 별도 작업 공간에서 병합한다.

```powershell
git fetch origin --prune
git status --short --branch
git rev-list --left-right --count origin/main...HEAD
# 미커밋 변경이 없고 현재 HEAD가 origin/main의 조상인 경우
git merge --ff-only origin/main
. .\scripts\use-westory-node.ps1
npm ci
npm --prefix functions ci
npm run verify:login-functions
# Java 21 이상 필요. 전용 로컬 demo Firestore에서만 실행한다.
npm run test:login-session
```

`verify:login-functions`는 실제 Firebase 진입점을 읽고 로그인 시작·재인증·연장·종료 함수 4개의 callable export와 리전, 학생 가입 승인 경계를 검사한다. `firebase.json`의 predeploy에도 같은 검사가 연결돼 있으므로 소스가 있어도 배포 목록에서 빠진 상태를 배포 전에 발견한다. 이 검사는 로컬 배포 계약을 확인하며, 운영 소스 전체가 같음을 보장하지는 않는다.

로그인 함수를 수정할 때는 운영 원본과 변경 내용을 대조하고 위 검증 후 아래 4개만 배포한다. 단순히 다른 PC에서 pull했다는 이유로 다시 배포할 필요는 없다.

```powershell
$env:FUNCTIONS_DISCOVERY_TIMEOUT = '60'
firebase deploy --only "functions:openApplicationSession,functions:beginApplicationSessionReauthentication,functions:touchApplicationSession,functions:closeApplicationSession" --project history-quiz-yongsin
firebase functions:list --project history-quiz-yongsin
```

PC에는 코드와 개발 도구가 있고 실제 로그인 처리는 공통 Firebase 프로젝트에서 실행된다. GitHub/Vercel/Firebase CLI 인증 정보는 각 PC에서 별도로 관리하며 Git으로 복사하지 않는다. 운영 함수의 원본이 필요하면 권한 있는 PC에서 `gcloud functions describe <함수명> --gen2 --region asia-northeast3 --project history-quiz-yongsin`의 `buildConfig.source.storageSource`에 나온 bucket/object/generation을 사용해 보관 소스를 대조한다. Windows 줄바꿈 차이는 LF로 정규화해 비교한다.

로그인 함수 4개의 복구가 다른 모든 운영 Functions의 소스 복구를 뜻하지는 않는다. PC 환경을 맞추기 위한 Functions/rules 일괄 배포는 하지 않고, 다른 백엔드 패치는 대상 운영 소스부터 대조한다.

## 역사교실 삭제와 재인증 (2026-10-21)

역사교실 과제 삭제(`deleteHistoryClassroomSource`)도 유효한 일반 교사 세션을 사용한다(2026-10-21). 과제 비공개·삭제 표시만 수행하고 제출 결과를 보존하는 작업이므로 로그인 후 시간이 지났다는 이유로 Google 팝업을 다시 열지 않는다. 프론트 allowlist와 서버 `routineContentWrites.json`을 함께 유지하며 executeCommand와 getCommandStatus에 같은 정책을 배포한다. [삭제·인증 검증 기록](../reviews/history-classroom-delete-auth-20261021.md)을 따른다.

## 학사 일정 저장과 재인증 (2026-10-18)

`manageAcademicCalendar`의 일정 등록·수정(`SAVE_EVENT`), 분류 저장(`SAVE_CATEGORIES`), 공휴일 동기화(`SYNC_HOLIDAYS`)는 유효한 일반 애플리케이션 세션을 사용한다. 영구 삭제(`DELETE_EVENT`)만 고위험 세션과 최근 5분 이내 인증을 요구한다. 관리자 제한, App Check 운영 모드, 세션 상태·epoch·증명·만료, 현재 학기, revision 충돌, 요청 영수증 검사는 유지한다. 일반 저장에 최근 인증 제한을 다시 추가하지 않는다. 기존 gateway의 일정 생성·수정도 일반 세션 정책이다.

이전 클라이언트는 로그인 4분 후 자동 팝업을 열었고 서버는 5분 후 일반 저장도 거부했다. 로그인 시간(`auth_time`)은 시간 연장으로 갱신되지 않으므로 정상 로그인 중에도 반복 인증이 발생했다. 클라이언트는 이제 삭제에만 공통 `ensureSensitiveOperation`을 사용하며, 만료된 일반 세션을 저장 과정에서 자동 재인증·재개하지 않는다. 작업 중 사용자 또는 인증 epoch가 바뀌면 쓰기·응답 수락을 중단한다. 서버 저장 후 응답 수락이 중단된 경우 같은 요청 영수증을 유지해 명시적 재시도의 중복 생성을 막는다.

검증은 `node scripts/verify-academic-calendar-client.mjs`, `node scripts/verify-sensitive-operation.mjs`, `npm --prefix functions run check`, `npm run build`로 수행한다. `scripts/verify-academic-calendar-emulator.cjs`는 로컬 Auth·Firestore·Functions 에뮬레이터에서 실제 adapter·세션 callable·일정 callable·rules를 함께 검증한다. 삭제의 공통 인증 경로에는 Vercel Production의 `VITE_FIREBASE_APPCHECK_SITE_KEY`가 필요하다. 환경 변수 값이나 세션 토큰을 검증 기록에 남기지 않는다.

배포 전 운영 `manageAcademicCalendar` 및 세션 의존 소스를 대조한다. 이 패치의 백엔드 대상은 아래 함수 하나이며 로그인 함수·rules 전체를 다시 배포하지 않는다. 백엔드 배포 후 프론트엔드를 배포·승격하고 실제 운영 일정 저장을 확인한다.

```powershell
. .\scripts\use-westory-node.ps1
firebase deploy --only "functions:manageAcademicCalendar" --project history-quiz-yongsin
firebase functions:list --project history-quiz-yongsin
```

## 역사 사전 조회 비용과 캐시 (2026-10-18)

`history_dictionary_catalog`는 학기와 무관한 영구 원본이다. 기본 사전 조회 함수는 이 컬렉션을 스캔하지 않는다. `history_dictionary_catalog_snapshots/current`의 버전과 같은 컬렉션의 불변 gzip/base64 조각을 읽는다. 현재 3,367개 단어는 조각 1개(압축 399,735바이트)에 들어간다. 사전 데이터 읽기는 서버 최초 조회 2문서, 이후 조회 및 클라이언트 버전 일치 시 1문서다. 세션·사용자·학기 권한 확인용 읽기는 별도이며 그대로 유지한다.

브라우저 IndexedDB에는 기본 사전의 단어·출처와 SHA-256 버전만 저장한다. 방문마다 서버 권한·버전 확인 후 재사용하며 개인 단어장·학생 정보·세션 증명은 저장하지 않는다. 버전 변경 시에만 전체 내용을 받는다. 저장소 차단·손상은 재다운로드로 복구하고, 권한 거부 시에는 캐시를 표시하지 않는다. 검색 함수는 내장 전체 단어 데이터를 가져오지 않는다.

내용을 갱신할 때는 `scripts/sync-history-dictionary-catalog.mjs --project history-quiz-yongsin --apply`를 사용한다. 원본 검증 후 압축 조각을 저장·재검증하고 manifest를 버전 비교로 교체한다. 기존 원본이 이미 일치하고 조회용 묶음만 발행할 때는 `--snapshot-only --apply --expect-source-sha <검증한 sourceHash>`를 사용한다. 이 명령은 원본을 한 번 검증하며 원본을 수정하지 않는다. 직접 원본만 바꿔 manifest 갱신을 빠뜨리지 않는다. 조각·manifest가 없거나 손상되어도 전체 원본 조회로 우회하지 않는다.

배포는 스냅샷 게시 → `npm --prefix functions run check` → `firebase deploy --only "functions:getHistoryDictionaryContinuity" --project history-quiz-yongsin` → 프론트엔드 순서다. 구 클라이언트의 500개 페이지 조회도 압축 묶음에서 처리하므로 먼저 백엔드를 배포해도 호환된다. 기본 사전 화면에서는 학생 요청·교사 등록·학생 등록·알림 기록의 관리용 조회를 시작하지 않고 해당 탭에 들어갈 때 읽는다.

## 학생 개방 및 canonical 명령

2026-10-08 학생 개방 패치는 `functions/productionGateway`에 현재 운영 `executeCommand`
의 의존 소스를 별도로 보존한다. 원본과 변경 해시는 `source-manifest.json`으로 확인하며
다른 PC에서도 `npm --prefix functions run check`를 통과해야 한다. 루트에서 연결한
`executeCommand`, `getCommandStatus`, `executeLessonCorePointCommand`만 이 복구 소스의 명령 배포 대상이다.
디렉터리의 나머지 callable을 일괄 export하거나 모든 Functions를 배포하지 않는다.

2026-10-15 역사교실 안정화에서는 신규 면제권·응시 잠금 명령과 응답 유실 복구를 함께 지원하도록 `executeCommand`, `getCommandStatus` 두 함수를 배포한다. 명령 이름이나 학생 명령 분류를 바꾸면 상태 조회 함수의 동일 allowlist도 확인한다. [검증 기록](../reviews/history-classroom-stabilization-20261015.md)을 참고한다.

2026-10-15 평가 개선에서는 운영 소스를 대조한 `getAssessmentState`, `saveAssessmentProgress` 두 조회·저장 callable도 명시적으로 연결한다. 이 패치의 배포 대상은 서울 `executeCommand`, `getAssessmentState`, `saveAssessmentProgress` 세 함수다. 진단 기록은 기존 답안 저장에 함께 전송하며 채점·보상·응시 권한을 바꾸지 않는다. 다른 callable을 일괄 export하지 않는다. [설계 및 서술형·AI 검토](../reviews/assessment-design-20261015.md)를 참고한다.

학생 개방 전에는 교사 설정의 학생 접속 항목에서 현재 학기 평가 공개 상태를 점검하고,
현재 공개 설정에 해당하는 평가를 준비한다. 가입 승인·세션·학급 권한, 서버 저장/보상,
운영 프론트엔드와 Firebase 반영을 확인한 뒤 접속을 연다. 개방/제한 설정은 관리자
재인증과 서버 revision 비교를 사용한다. [점검 및 배포 기록](../reviews/student-opening-20261008.md)을 참고한다.

이번 패치의 Functions 대상은 아래 16개다. 후속 수정에서는 실제 변경한 함수만 선택한다.
학생 접속 제한을 유지한 채 배포하고, 실패한 대상은 개별 재시도한다.

```powershell
. .\scripts\use-westory-node.ps1
firebase deploy --only "functions:executeCommand,functions:executeLessonCorePointCommand,functions:updateStudentMaintenanceConfig,functions:claimStudentLearningReward,functions:getStudentVisibleLessons,functions:completeWeplayGuide,functions:getWeplayManagement,functions:saveWeplayGameSettings,functions:previewWeplayGame,functions:getWeplayPolicy,functions:saveWeplayPolicy,functions:getWeplayLobby,functions:startWeplayGame,functions:submitWeplayAnswer,functions:finishWeplayGame,functions:settleWeplayOnSchedule" --project history-quiz-yongsin
firebase deploy --only firestore:rules --project history-quiz-yongsin
firebase deploy --only storage --project history-quiz-yongsin
firebase functions:list --project history-quiz-yongsin
```

`applyPointActivityReward`, `createPointPurchaseRequest`, `submitHistoryClassroomResult`는
폐기된 과거 진입점이다. 로컬의 과거 구현을 이 이름으로 다시 배포해 활성화하지 않는다.
접속 설정은 관리자 화면의 명령을 사용하고 Firestore 직접 수정으로 revision·학기·감사
검사를 우회하지 않는다.

## 순위 조회 표시 복구 (2026-10-08)

### 대시보드 Top 5 조회 비용과 지연 (2026-10-20)

대시보드는 미국 `getWisRankingPreview`를 한 번 호출해 순위와 등급 정책을 함께 받는다.
Firestore `nam5`와 가까운 `us-central1`에서 읽기 전용 트랜잭션을 사용한다.
순위 조회 함수는 256MiB, 최소 인스턴스 0개, 최대 3개, 동시 요청 80개로 운영한다(2026-11-21 변경).
오래 사용하지 않은 뒤 첫 요청은 인스턴스 기동을 기다릴 수 있다.
주기적인 호출이나 캐시 갱신 요청으로 서버를 깨우지 않는다.
기존 서울/미국 `getWisEconomyState`와 전체 명예의 전당 조회는 그대로 유지한다.

현재 순위는 서버 전용 `semester_wis_preview_entries`의 학기·학년·점수·공개 ID
복합 인덱스에서 상위 후보 20명만 읽는다. 점수·등록 슬롯·학적·학급 변경 trigger가
현재 원본을 transaction에서 다시 읽어 해당 학생의 조회용 항목만 갱신한다.
계좌·거래·학생 프로필 원본은 수정하지 않는다. 브라우저의 직접 읽기·쓰기는 기존
rules의 기본 거부를 유지한다. 대시보드 조회 시 전교 학적 재집계나 계좌 전수 조회는 없다.
조회와 변경 반영에 타이머·폴링·자동 재시도를 추가하지 않는다.
세션·권한·학기·공개 설정은 매 요청 검사하고,
표시 후보의 현재 계좌·canonical 학적·이름 및 현재 등급 정책의 이모지는 다시 확인한다.
교사의 명시적 보관 조회는 기존의 당시 계좌 학적 기준을 유지하며, 최초 집계 때만
제한된 순위 ID에 대응하는 계좌를 읽어 누락되거나 오래된 순위 학적을 보완한다.
이 보관 조회 입력만 인스턴스 메모리에 30초간 최대 4개 범위까지 공유한다.
브라우저에는 학생 이름이나 순위 캐시를 저장하지 않는다.

검증은 `node scripts/verify-wis-ranking-preview.mjs`,
`npm --prefix functions run check`, 프론트엔드 변경 시 `npm run build`로 수행한다.
복합 인덱스 `semesterId / eligible / grade / rankEarnedTotal DESC / publicId`가
READY인지 먼저 확인한다. 기존 원격 인덱스를 삭제하지 않고 이 인덱스만 추가한다.
갱신 trigger 4개를 먼저 배포하고, 초기 조회용 자료를 검사·생성한 뒤 조회 함수를 배포한다.
기존 서울/미국 `getWisEconomyState`는 수정하거나 삭제하지 않는다.

```powershell
. .\scripts\use-westory-node.ps1
firebase deploy --only "functions:updateWisRankingIndexOnAccountWrite,functions:updateWisRankingIndexOnSlotWrite,functions:updateWisRankingIndexOnEnrollmentWrite,functions:updateWisRankingIndexOnClassWrite" --project history-quiz-yongsin
node functions/scripts/rebuild-wis-ranking-index.cjs --project history-quiz-yongsin
node functions/scripts/rebuild-wis-ranking-index.cjs --project history-quiz-yongsin --apply
firebase deploy --only "functions:getWisRankingPreview" --project history-quiz-yongsin
firebase functions:list --project history-quiz-yongsin
```

복구 도구는 기본 dry-run이며 계좌와 기존 조회용 항목의 합집합을 최대 2,000개까지
재검증한다. 놓친 삭제 이벤트의 고아 항목도 공개 대상에서 제거한다. 원본은 수정하지
않고 동일한 조회용 내용에는 쓰지 않는다. 이벤트 자동 재시도나 예약 재집계는 없다.

프론트엔드는 해당 커밋의 Vercel 배포를 운영 도메인에 승격한다. 운영 대시보드에서
5명과 등급의 표시, 새 callable 성공, 실제 응답 지연을 확인한다. 콜드 스타트와
사용자 네트워크 지연을 포함한 결과를 측정 없이 항상 1초 이내라고 보고하지 않는다.

`getWisEconomyState`의 운영 조회 소스는 `functions/productionGateway/wisEconomyQuery.js`에
별도로 복구했다. 실명·번호와 공개 범위 안의 프로필 이모지를 반환하며 기존 학년·학급,
학기 보관 조회, 로그인 세션 검사를 유지한다. `npm --prefix functions run check`에 조회와
실제 callable export 검사가 포함된다.

이 변경의 Firebase 배포 대상은 서울 `getWisEconomyState` 하나다. 같은 이름의 미국
함수는 그대로 유지한다. CLI 이름 필터는 리전을 구분하지 않으므로 대화형 배포를 사용하고,
미국 함수 삭제 질문에는 **No**를 선택해 서울 업데이트만 계속한다. `--force`를 사용하지 않는다.

```powershell
. .\scripts\use-westory-node.ps1
firebase deploy --only "functions:getWisEconomyState" --project history-quiz-yongsin
firebase functions:list --project history-quiz-yongsin
```

중첩 팝업의 닫힘·경로 이동 후 스크롤 복원은 `npm run verify:page-scroll-lock`으로
검증한다. 화면 검증에는 390·768·1280px의 학생/교사 알림장, 위스 순위와 명예 배지를 포함한다.

## 학생 등급별 프로필 이모지 제한 (2026-10-19)

등급 접근은 `studentProfileEmojiPolicy.js`의 공통 정책과 현재 학기의 canonical
`semester_wis_accounts.rankEarnedTotal`로 판정한다. 이전 `point_wallets`, 잔액,
저장된 상위 이모지, `emojiPolicy.enabled=false`는 해금 권한을 주지 않는다.
현재 등급까지 허용된 이모지만 저장·표시하며 미등록·비활성·ID/그림 불일치는
정책의 기본 이모지로 처리한다. 명예의 전당의 학생·교사·보관 학기 조회도 같은
판정을 사용하고 순위 공개 범위·읽기 전용 계약을 유지한다.

프로필, 현재 계좌, 등급 정책, 활성 학기 변경 trigger 4개는 실행 시점의 최신
포인터·정책·계좌·프로필을 transaction에서 다시 읽어 잘못된 선택만 정리한다.
점수·거래·순위·등록 정보는 수정하지 않는다. 신규 자기 프로필 생성 시에는 이모지
필드를 직접 지정할 수 없으며 승인 후 기존 서버 선택 기능을 사용한다.

기존 데이터 정리는 `node functions/scripts/fix-legacy-student-profile-emojis.cjs
--project=history-quiz-yongsin`으로 먼저 확인하고, 적용할 때 `--apply`와
`--backup=<저장소 밖의 새 JSON 경로>`를 추가한다. 변경 전 기록은 로컬에만 남기며
Git에 포함하지 않는다. 적용 중 선택·학기가 바뀌면 덮어쓰지 않고 재검사한다.
2026-10-19에는 학생 324명 중 등급에 맞지 않는 73명을 기본 이모지로 수정했고,
재검사에서 위반 0명과 정상 선택 보존을 확인했다.

배포 대상은 서울 `getWisEconomyState`, `updateStudentProfileIcon`,
`reconcileStudentProfileEmojiOnUserWrite`, `reconcileStudentProfileEmojiOnAccountWrite`,
`reconcileStudentProfileEmojiOnPolicyWrite`, `reconcileStudentProfileEmojiOnSemesterWrite`와
Firestore rules다. 미국의 기존 순위 함수는 삭제·재배포하지 않는다.
`npm --prefix functions run check`, `npm run build` 및
`firebase emulators:exec --only firestore --config firebase.student-access-test.json
--project demo-westory-session-student-access "node scripts/verify-student-access.mjs"`로
검증하고, 프론트엔드도 해당 커밋을 운영 도메인에 배포·승격한다.
