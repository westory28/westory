import { Link } from "react-router-dom";
import { InfoHelp } from "../../InfoHelp";
import { InlineLoading } from "../../LoadingState";
import JumakOpening from "./JumakOpening";
import { JUMAK_HELP } from "./jumakHelp";
import useJumakState from "./useJumakState";
import "./jumak.css";
import "../../portalPage.css";

export default function JumakGameEntry() {
  const access = useJumakState("student");
  return (
    <div className="ws-page jumak-entry" tabIndex={-1}>
      <Link className="weplay-catalog-back" to="/student/weplay">
        ← 전체 게임
      </Link>
      <div className="ws-page-header jumak-entry-heading">
        <h1 tabIndex={-1}>빵주모의 주막</h1>
        <InfoHelp label="빵주모의 주막 하는 법" sections={JUMAK_HELP} />
      </div>
      {access.status === "checking" && <InlineLoading />}
      {access.status === "error" && (
        <p role="alert">
          게임을 확인하지 못했습니다.{" "}
          <button
            type="button"
            className="jumak-entry-retry"
            onClick={access.retry}
          >
            다시 확인
          </button>
        </p>
      )}
      {access.status === "closed" && (
        <p role="status">지금은 이용할 수 없는 게임입니다.</p>
      )}
      {access.status === "open" && (
        <JumakOpening key={access.scope} preview={false} playable />
      )}
    </div>
  );
}
