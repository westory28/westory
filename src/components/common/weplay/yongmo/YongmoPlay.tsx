import { useAuth } from "../../../../contexts/AuthContext";
import WeplayRanking from "../WeplayRanking";
import YongmoGame from "./YongmoGame";
import useYongmoRoom from "./useYongmoRoom";

/**
 * The game for a signed-in account: alone with the bots in this browser, or
 * in a room on the server. Loaded only once the account has been admitted.
 */
export default function YongmoPlay({
  portal,
  active = true,
  onDenied,
  onSoloStart,
}: {
  portal: "student" | "teacher";
  active?: boolean;
  /** The server refused this account; admission should be asked again. */
  onDenied: () => void;
  onSoloStart?: () => void;
}) {
  const { userData } = useAuth();
  const multi = useYongmoRoom(active, onDenied);
  return (
    <YongmoGame
      // Rooms show the name the server keeps; this one is for the bots' table.
      playerName={
        portal === "teacher"
          ? "선생님"
          : (userData?.name || "").trim().slice(0, 12) || "나"
      }
      multi={multi}
      active={active}
      onSoloStart={onSoloStart}
      // The week's room games by wins less losses; solo games are not counted.
      ranking={<WeplayRanking gameId="yongmo-pagi" portal={portal} />}
    />
  );
}
