import { useStudentWisStockAccount } from "../../../../hooks/useStudentWisStocks";
import {
  DOMESTIC_STOCK_VENUE,
  OVERSEAS_STOCK_VENUE,
} from "../../../../lib/studentWisStockVenue";
import type { StudentWisStockState } from "../../../../lib/studentWisStockTypes";
import { yusToWis } from "../../../../../functions/wisStockFx.mjs";
import InfoHelp from "../../../../components/common/InfoHelp";
import {
  GlobeIcon,
  PeninsulaIcon,
  type WisStockMarketVenue,
} from "../../../../components/common/WisStockMarketSwitch";

const money = (n: number) => n.toLocaleString("ko-KR");
/** Cash plus holdings at the received quotes; null while any quote is missing. */
function accountValue(state: StudentWisStockState | null) {
  if (!state) return null;
  const prices = new Map(state.stocks.map((stock) => [stock.id, stock.price]));
  let total = state.account.stockCash;
  for (const position of state.account.positions) {
    if (!position.quantity) continue;
    const price = prices.get(position.stockId);
    if (price === undefined) return null;
    total += price * position.quantity;
  }
  return total;
}

/** 총자산 over one tile per account. The chosen tile is joined to the account
 * panel below it, so the tile is both the balance and the 국내/해외 choice. */
export default function StudentWisStockAccountSwitch({
  value,
  onChange,
  overseasOpened,
  rate,
}: {
  value: WisStockMarketVenue;
  onChange: (value: WisStockMarketVenue) => void;
  overseasOpened: boolean;
  rate: number | null;
}) {
  const home = useStudentWisStockAccount(true);
  const abroad = useStudentWisStockAccount(
    overseasOpened,
    OVERSEAS_STOCK_VENUE,
  );
  const homeValue = accountValue(home.status === "ready" ? home.data : null);
  const abroadValue = overseasOpened
    ? accountValue(abroad.status === "ready" ? abroad.data : null)
    : 0;
  const abroadInWis =
    abroadValue === null
      ? null
      : rate
        ? yusToWis(abroadValue, rate)
        : abroadValue
          ? null
          : 0;
  const total =
    homeValue === null || abroadInWis === null ? null : homeValue + abroadInWis;
  const tiles = [
    {
      venue: DOMESTIC_STOCK_VENUE,
      Icon: PeninsulaIcon,
      coin: "Ws",
      value: homeValue,
    },
    ...(overseasOpened
      ? [
          {
            venue: OVERSEAS_STOCK_VENUE,
            Icon: GlobeIcon,
            coin: "Us",
            value: abroadValue,
          },
        ]
      : []),
  ];
  return (
    <div className="student-wispi-accounts">
      <div className="student-wispi-asset-total">
        <span className="student-wispi-inline">
          총자산
          <InfoHelp
            label="총자산 계산"
            sections={[
              {
                items: [
                  "국내 계좌 잔액과 국내 주식 평가액",
                  "해외 계좌 잔액과 해외 주식 평가액을 오늘 환율로 바꾼 위스",
                  "일반 위스는 포함하지 않습니다",
                ],
              },
            ]}
          />
        </span>
        <strong>
          {total === null ? "—" : money(total)} <small>위스</small>
        </strong>
      </div>
      <div
        className="student-wispi-account-tiles"
        role="group"
        aria-label="주식 계좌 선택"
      >
        {tiles.map(({ venue, Icon, coin, value: amount }) => (
          <button
            key={venue.id}
            type="button"
            className="student-wispi-account-tile"
            aria-pressed={value === venue.id}
            onClick={() => {
              if (value !== venue.id) onChange(venue.id);
            }}
          >
            <span className="student-wispi-account-name">
              <Icon />
              {venue.label} 계좌
              <span className="wis-market-switch__coin" aria-hidden="true">
                {coin}
              </span>
            </span>
            <strong className="student-wispi-account-value">
              {amount === null ? "—" : money(amount)}{" "}
              <small>{venue.unit}</small>
            </strong>
          </button>
        ))}
      </div>
    </div>
  );
}
