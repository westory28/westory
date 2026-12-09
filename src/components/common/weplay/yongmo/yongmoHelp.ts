import {
  YONGMO_ROLE_SETS,
  YONGMO_ROLES,
  yongmoMoleJoined,
} from "../../../../../functions/yongmoCore.mjs";
import { YONGMO_ROLE_TEXT, YONGMO_RULE_TEXT } from "../../../../lib/yongmoText";

// Optional how-to, shown only behind the (i) button beside the game title.
// A table's roles follow from its size alone, so every size is listed.
export const YONGMO_HELP = [
  {
    title: "역할",
    rows: YONGMO_ROLES.map((role) => ({
      label: YONGMO_ROLE_TEXT[role].name,
      content: YONGMO_ROLE_TEXT[role].does,
    })),
  },
  {
    title: "인원별 패",
    rows: Object.entries(YONGMO_ROLE_SETS).map(([size, set]) => ({
      label: `${size}명`,
      content: [
        ...YONGMO_ROLES.filter((role) => set[role]).map(
          (role) => `${YONGMO_ROLE_TEXT[role].name} ${set[role]}`,
        ),
        ...(set.mole && yongmoMoleJoined(Number(size))
          ? ["끄나풀은 처음부터 한패"]
          : []),
      ].join(" · "),
    })),
  },
  { title: "이기는 길", items: YONGMO_RULE_TEXT },
];
