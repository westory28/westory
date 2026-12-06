import { useCallback, useEffect, useRef, useState } from "react";
import {
  isWeplayAudioMuted,
  onWeplayAudioMutedChange,
  setWeplayAudioMuted,
} from "../weplayAudioPreference";

/**
 * The scene music of 용모파기. Each scene has its own recording (how they were
 * made is in public/assets/weplay/yongmo/music/AUDIO.md); the verdict cues
 * play once, the others repeat for as long as their scene lasts.
 */
export type YongmoCue =
  | "draw"
  | "night"
  | "day"
  | "vote"
  | "plea"
  | "jail"
  | "free";

const ONCE: YongmoCue[] = ["jail", "free"];
const VOLUME = 0.5;
const FADE_STEPS = 6;
const FADE_STEP_MS = 60;
const source = (cue: YongmoCue) =>
  `${import.meta.env.BASE_URL}assets/weplay/yongmo/music/${cue}.mp3`;

/**
 * Plays the cue of the current scene. Opening the game is the request to hear
 * it; a browser that refuses sound before the first touch starts on that touch.
 * The on/off choice is the one shared by every 위플레이 game.
 */
export default function useYongmoMusic(cue: YongmoCue, active = true) {
  const [muted, setMuted] = useState(isWeplayAudioMuted);
  const players = useRef<Partial<Record<YongmoCue, HTMLAudioElement>>>({});
  const fades = useRef(new Map<HTMLAudioElement, number>());
  // The cue whose recording was last started from its beginning.
  const started = useRef<YongmoCue | "">("");
  const wanted = useRef({ cue, active, muted });
  wanted.current = { cue, active, muted };

  const quiet = useCallback((player: HTMLAudioElement, fade: boolean) => {
    const running = fades.current.get(player);
    // A fade already under way is left to finish.
    if (running && fade && !player.paused) return;
    if (running) window.clearInterval(running);
    fades.current.delete(player);
    if (player.paused) return;
    if (!fade) {
      player.pause();
      return;
    }
    let step = 0;
    const timer = window.setInterval(() => {
      step += 1;
      // Where the volume cannot be set, the recording simply stops at the end.
      player.volume = Math.max(0, VOLUME * (1 - step / FADE_STEPS));
      if (step < FADE_STEPS) return;
      window.clearInterval(timer);
      fades.current.delete(player);
      player.pause();
    }, FADE_STEP_MS);
    fades.current.set(player, timer);
  }, []);

  const sync = useCallback(() => {
    const { cue: next, active: on, muted: off } = wanted.current;
    const play = on && !off && !document.hidden;
    for (const [name, player] of Object.entries(players.current))
      if (!play || name !== next) quiet(player, play);
    if (!play) return;
    let player = players.current[next];
    if (!player) {
      player = new Audio(source(next));
      player.preload = "auto";
      player.loop = !ONCE.includes(next);
      players.current[next] = player;
    }
    const running = fades.current.get(player);
    if (running) {
      window.clearInterval(running);
      fades.current.delete(player);
    }
    player.volume = VOLUME;
    if (started.current !== next) {
      started.current = next;
      player.currentTime = 0;
    } else if (!player.paused || player.ended) return;
    // Refused before the first touch, or interrupted: the next touch retries.
    void player.play().catch(() => {});
  }, [quiet]);

  useEffect(sync, [cue, active, muted, sync]);
  useEffect(() => {
    const unsubscribe = onWeplayAudioMutedChange(setMuted);
    const gesture = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".weplay-music-button, [data-weplay-sound]")
      )
        return;
      sync();
    };
    document.addEventListener("visibilitychange", sync);
    document.addEventListener("click", gesture, true);
    document.addEventListener("keydown", gesture, true);
    const held = players.current,
      fading = fades.current;
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", sync);
      document.removeEventListener("click", gesture, true);
      document.removeEventListener("keydown", gesture, true);
      for (const timer of fading.values()) window.clearInterval(timer);
      fading.clear();
      for (const player of Object.values(held)) {
        player.pause();
        player.removeAttribute("src");
        player.load();
      }
      players.current = {};
      started.current = "";
    };
  }, [sync]);

  const toggle = useCallback(() => {
    const next = !wanted.current.muted;
    wanted.current = { ...wanted.current, muted: next };
    setMuted(next);
    setWeplayAudioMuted(next);
    sync();
  }, [sync]);
  return { enabled: !muted, toggle };
}
