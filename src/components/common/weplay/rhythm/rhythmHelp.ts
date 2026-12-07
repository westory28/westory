/** Practice may rest this long before the song resumes on its own. */
export const RHYTHM_PAUSE_LIMIT_SECONDS = 10;

// Optional how-to, shown only behind the (i) button beside the game title.
export const RHYTHM_HELP = [
  {
    title: "쿵 · 덕",
    text: "주홍 동그라미는 북 가운데, 남색 마름모는 북 가장자리입니다. 오른쪽에서 오는 노트가 왼쪽 장단꽃에 닿을 때 치세요.",
  },
  {
    title: "키보드",
    text: "노트의 왼·오에 맞춰 치세요. ← / Z는 왼손, → / X는 오른손입니다. 방향키는 가운데, Z / X는 가장자리입니다. 모바일은 북 위의 동그라미와 마름모를 누르세요. Enter와 Space는 선택한 북 버튼입니다.",
  },
  {
    title: "일시정지",
    text: `연습은 일시정지 버튼이나 Escape로 ${RHYTHM_PAUSE_LIMIT_SECONDS}초까지 쉴 수 있고, 시간이 지나면 자동으로 이어집니다. 도전은 멈출 수 없으며 화면을 가려도 곡이 계속됩니다.`,
  },
  {
    title: "소리와 판정",
    text: "소리가 늦게 들리면 시작 전에 판정 시차를 조절하세요. 연습은 횟수 제한 없이 즐기고, 도전 기록은 이번 주 랭킹에 반영됩니다.",
  },
  {
    title: "판정과 점수",
    text: "지화자 좋다! 1,000점 · 얼씨구 650점 · 좋다 300점. 잘못 치거나 놓치면 어이쿠, 콤보가 끊깁니다. 연타를 멈추고 다음 박자에 맞춰 치세요.",
  },
  {
    title: "피버",
    text: "10·20·50·100콤보부터 각각 5%·10%·25%·50%의 추가 점수를 얻습니다. 어이쿠가 나오면 피버가 끝납니다.",
  },
] as const;
