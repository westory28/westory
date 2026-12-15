import { useMemo, useRef, useState } from "react";
import YutThrow3D from "../../components/common/weplay/yut/YutThrow3D";
import { yutSkin } from "../../components/common/weplay/yut/yutSkins";
import useYutSoundEffects from "../../components/common/weplay/useYutSoundEffects";
import "./avatarYutTrial.css";

/** One to three flat sides up, so both faces of a set show in every throw. */
const castSticks = () => {
  const flat = 1 + Math.floor(Math.random() * 3);
  const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
  return [0, 1, 2, 3].map((index) => order.indexOf(index) < flat);
};

/** Throws the yut set being looked at, landing exactly as it does in a game. */
export default function AvatarYutTrial({ value }: { value: string }) {
  const sound = useYutSoundEffects();
  const [count, setCount] = useState(0);
  const throwKey = `${value}:${count}`;
  const sticks = useMemo(castSticks, [throwKey]);
  // Looking at a set is silent; only the button plays its sounds.
  const audible = useRef("");
  const skin = yutSkin(value) ? value : undefined;
  return (
    <div className="avatar-yut-trial">
      <div className="avatar-yut-trial-mat">
        <YutThrow3D
          throwKey={throwKey}
          sticks={sticks}
          rolling={false}
          skin={skin}
          onRelease={() => {
            if (audible.current === throwKey) sound.throw();
          }}
          onImpact={(index) => {
            if (audible.current === throwKey)
              sound.impact(index, yutSkin(skin)?.tone);
          }}
        />
      </div>
      <button
        type="button"
        onClick={() => {
          audible.current = `${value}:${count + 1}`;
          sound.unlock();
          setCount(count + 1);
        }}
      >
        던져 보기
      </button>
    </div>
  );
}
