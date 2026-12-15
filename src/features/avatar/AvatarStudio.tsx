import { InlineLoading } from "../../components/common/LoadingState";
import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { STUDENT_AVATAR_WARDROBE_URL } from "../../lib/avatarRoutes";
import { lazyWithRetry } from "../../lib/lazyWithRetry";
import { useAppToast } from "../../components/common/AppToastProvider";
import WisIcon from "../../components/common/WisIcon";
import RefreshButton from "../../components/common/RefreshButton";
import {
  AVATAR_ITEMS,
  AVATAR_NONE,
  AVATAR_SLOTS,
  AVATAR_ACCESSORY_GROUPS,
  defaultAvatarLook,
  applyAvatarCatalogSettings,
  avatarItemGender,
  avatarAccessoryGroup,
  canWearAvatarItem,
  canPurchaseAvatarItem,
  isAvatarItemWorn,
  lookItems,
  lookSlotValue,
  sameAvatarLook,
  avatarItemPurchaseTier,
  avatarPurchaseTierLabel,
  normalizeAvatarPurchaseTiers,
  reconcileAvatarLook,
  ownsAvatarItem,
  restoreAvatarState,
  selectAvatarItem,
  type AvatarItem,
  type AvatarLook,
  type AvatarSlot,
  type AvatarState,
  type AvatarAccessoryGroup,
  type AvatarPurchaseTier,
} from "./catalog";
import {
  avatarErrorMessage,
  avatarPricingFromError,
  avatarPurchaseTiersFromError,
  getAvatarStudioState,
  makeAvatarThumbnail,
  purchaseAvatarItem,
  saveStudentAvatar,
  type AvatarPurchaseResult,
  type AvatarCatalogPricingState,
} from "./service";
import AvatarStage from "./AvatarStage";
import AvatarPlaceholder from "./AvatarPlaceholder";
import AvatarShopItemCard from "./AvatarShopItemCard";
import AvatarShopItemDetails from "./AvatarShopItemDetails";
import AvatarEventSubmission from "./AvatarEventSubmission";
import {
  describeAvatarEffect,
  shortAvatarEffect,
  sumAvatarEffects,
} from "./effects";
import "./avatarStudio.css";

const AvatarYutTrial = lazyWithRetry(
  () => import("./AvatarYutTrial"),
  "avatar-yut-trial",
);
/** The seasonal line on sale, kept together ahead of the item tabs. */
const SEASON = {
  key: "christmas",
  label: "크리스마스",
  icon: "fa-gift",
} as const;
type AvatarTab = AvatarSlot | (typeof SEASON)["key"];

export interface AvatarStudioAdapter {
  load(): Promise<{
    avatar: AvatarState;
    balance: number | null;
    pricing?: AvatarCatalogPricingState;
    purchaseTierCode?: string;
    allowedPurchaseTiers?: AvatarPurchaseTier[];
  }>;
  purchase(
    itemId: string,
    expectedPrice: number,
    expectedPricingRevision: number,
  ): Promise<AvatarPurchaseResult>;
  save(
    look: AvatarLook,
    revision: number,
    thumbnail: string,
  ): Promise<AvatarState>;
}
type StageControls = {
  capture(): string;
  resetView(): void;
  focusFace(): void;
  animateOnce?(duration?: number): void;
  stop?(): void;
};

export function AvatarStudio({
  adapter,
  access = "student",
  active = true,
  mode = "wardrobe",
  preview = false,
  studentAvatarEvent = false,
}: {
  adapter: AvatarStudioAdapter;
  access?: "student" | "teacher";
  active?: boolean;
  mode?: "shop" | "wardrobe";
  preview?: boolean;
  studentAvatarEvent?: boolean;
}) {
  const allAvailable = access === "teacher";
  const isShop = mode === "shop";
  const { showToast } = useAppToast();
  const [saved, setSaved] = useState<AvatarState | null>(null);
  const [look, setLook] = useState<AvatarLook>(defaultAvatarLook());
  const [characterChosen, setCharacterChosen] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [allowedPurchaseTiers, setAllowedPurchaseTiers] = useState<
    AvatarPurchaseTier[] | null
  >(null);
  const [pricing, setPricing] = useState<AvatarCatalogPricingState>({
    revision: 0,
    prices: {},
  });
  const [tab, setTab] = useState<AvatarTab>(isShop ? SEASON.key : "hairStyle");
  const [filter, setFilter] = useState<"all" | "owned" | "premium" | "free">(
    "all",
  );
  const [accessoryGroup, setAccessoryGroup] = useState<
    AvatarAccessoryGroup | "all"
  >("all");
  const [gender, setGender] = useState<"all" | "boy" | "girl" | "unisex">(
    "girl",
  );
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [compactSearch, setCompactSearch] = useState(false);
  const [page, setPage] = useState(1);
  const picker = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"buy" | "save" | null>(null);
  const [ready, setReady] = useState(false);
  const [needsThumbnailRefresh, setNeedsThumbnailRefresh] = useState(false);
  const [stageError, setStageError] = useState("");
  const [stageKey, setStageKey] = useState(0);
  const [purchase, setPurchase] = useState<AvatarItem | null>(null);
  // The item last tried on; with several accessories worn it decides which one
  // the purchase button offers.
  const [picked, setPicked] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState("");
  const stage = useRef<StageControls | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const busyRef = useRef(false);
  const loadedOnce = useRef(false);
  const load = useCallback(
    async (options: { preserveDraft?: boolean; background?: boolean } = {}) => {
      const current = ++generation.current;
      if (!options.background) setLoading(true);
      setError("");
      try {
        const data = await adapter.load();
        if (current !== generation.current) return;
        const restored = restoreAvatarState(data.avatar);
        setSaved(restored);
        if (!options.preserveDraft || !loadedOnce.current) {
          setLook(
            reconcileAvatarLook(
              restored.look,
              AVATAR_ITEMS.map((item) =>
                applyAvatarCatalogSettings(
                  item,
                  data.pricing || { revision: 0, prices: {} },
                ),
              ),
            ),
          );
          setGender(restored.look.character);
          setCharacterChosen(
            preview ||
              Boolean(
                restored.thumbnailUrl || restored.requiresThumbnailRefresh,
              ),
          );
        }
        loadedOnce.current = true;
        // Merely opening the studio never writes a selection.
        setNeedsThumbnailRefresh(Boolean(restored.requiresThumbnailRefresh));
        setBalance(data.balance);
        setAllowedPurchaseTiers(
          normalizeAvatarPurchaseTiers(data.allowedPurchaseTiers),
        );
        setPricing(data.pricing || { revision: 0, prices: {} });
        return restored;
      } catch (failure) {
        if (current === generation.current)
          setError(avatarErrorMessage(failure));
        if (options.background) throw failure;
      } finally {
        if (current === generation.current && !options.background)
          setLoading(false);
      }
    },
    [adapter, preview],
  );

  useEffect(() => {
    loadedOnce.current = false;
    void load();
    return () => {
      generation.current++;
      stage.current = null;
    };
  }, [load]);
  useEffect(() => {
    if (purchase && !dialog.current?.open) dialog.current?.showModal();
    else if (!purchase && dialog.current?.open) dialog.current?.close();
  }, [purchase]);
  useEffect(() => {
    if (!active) {
      stage.current = null;
      setReady(false);
    }
  }, [active]);
  useEffect(() => {
    if (
      !isShop &&
      !preview &&
      saved &&
      characterChosen &&
      (!saved.thumbnailUrl || !sameAvatarLook(saved.look, look))
    ) {
      const prevent = (event: BeforeUnloadEvent) => {
        event.preventDefault();
        event.returnValue = "";
      };
      window.addEventListener("beforeunload", prevent);
      return () => window.removeEventListener("beforeunload", prevent);
    }
  }, [saved, look, characterChosen, isShop, preview]);
  useEffect(() => {
    const element = picker.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setCompactSearch(entry.contentRect.width < 680);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [loading]);
  useEffect(() => {
    setPage(1);
  }, [tab, filter, gender, search, accessoryGroup, look.character, mode]);
  const onReady = useCallback((controller: StageControls) => {
    stage.current = controller;
    setReady(true);
    setStageError("");
  }, []);
  const onStageError = useCallback(() => {
    stage.current = null;
    setReady(false);
    setStageError("아바타를 불러오지 못했습니다. 다시 시도해 주세요.");
  }, []);
  const onLoadingChange = useCallback((value: boolean) => {
    if (value) {
      stage.current = null;
      setReady(false);
    }
  }, []);
  const owned = saved?.ownedItemIds || [];
  const pricedItems = useMemo(
    () => AVATAR_ITEMS.map((item) => applyAvatarCatalogSettings(item, pricing)),
    [pricing],
  );
  useEffect(() => {
    setLook((previous) => reconcileAvatarLook(previous, pricedItems));
  }, [pricedItems]);
  const available = (item: AvatarItem) =>
    allAvailable || ownsAvatarItem(item, owned);
  const purchaseAllowed = (item: AvatarItem) =>
    available(item) || canPurchaseAvatarItem(item, allowedPurchaseTiers);
  const inTab = (item: AvatarItem) =>
    tab === SEASON.key ? item.season === tab : item.slot === tab;
  const wornInTab = pricedItems.filter(
    (item) =>
      inTab(item) &&
      item.characters.includes(look.character) &&
      isAvatarItemWorn(look, item),
  );
  const selected =
    wornInTab.find((item) => item.id === picked) ??
    wornInTab.find((item) => !available(item)) ??
    wornInTab.find((item) => item.value === lookSlotValue(look, item.slot)) ??
    wornInTab[0];
  // Yut sets are thrown on stage instead of worn.
  const showsYut =
    characterChosen && (tab === "yut" || selected?.slot === "yut");
  const matching = pricedItems.filter(
    (item) =>
      inTab(item) &&
      item.characters.includes(look.character) &&
      (isShop || available(item)) &&
      (tab === "yut" ||
        gender === "all" ||
        avatarItemGender(item) === gender ||
        (gender !== "unisex" && avatarItemGender(item) === "unisex")) &&
      (tab !== "accessory" ||
        accessoryGroup === "all" ||
        avatarAccessoryGroup(item) === accessoryGroup) &&
      (!search.trim() ||
        `${item.label} ${item.description || ""}`
          .toLocaleLowerCase("ko-KR")
          .includes(search.trim().toLocaleLowerCase("ko-KR"))) &&
      (filter !== "owned" || available(item)) &&
      (filter !== "premium" || item.price > 0) &&
      (filter !== "free" || item.price === 0),
  );
  // The season leads its tabs, after the "none" choice.
  const shelf = (item: AvatarItem) =>
    item.value === AVATAR_NONE ? 0 : item.season ? 1 : 2;
  const items = isShop
    ? [...matching].sort((left, right) => shelf(left) - shelf(right))
    : matching;
  const pageSize = 18;
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageItems = items.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  // Every item on stage: one per slot plus each accessory, background and pet.
  const wornItems = lookItems(look, pricedItems);
  const missing = wornItems.filter((item): item is AvatarItem =>
    Boolean(item && !available(item)),
  );
  // Game effects of the look on stage, capped as the server caps them on save.
  const wornEffects = sumAvatarEffects(
    wornItems.map((item) => item?.id).filter((id): id is string => Boolean(id)),
  );
  const incompatible = wornItems.some(
    (item) => !item || !canWearAvatarItem(item, look.character),
  );
  const dirty =
    saved &&
    characterChosen &&
    (!saved.thumbnailUrl || !sameAvatarLook(saved.look, look));
  const choose = (item: AvatarItem) => {
    if (busyRef.current) return;
    if (item.slot !== "character" && !canWearAvatarItem(item, look.character))
      return;
    if (!isShop && !available(item)) return;
    if (item.slot !== "character" && !characterChosen) return;
    if (item.slot === "character" && !available(item)) setTab("character");
    if (item.slot === "character") setGender(item.value as "boy" | "girl");
    if (
      item.slot === "character" &&
      (!characterChosen || item.value !== look.character)
    ) {
      stage.current = null;
      setReady(false);
      setCharacterChosen(true);
    }
    setPicked(item.id);
    setLook((previous) => selectAvatarItem(previous, item, pricedItems));
  };
  const buy = async () => {
    if (
      preview ||
      !isShop ||
      allAvailable ||
      !characterChosen ||
      !purchase ||
      busyRef.current
    )
      return;
    const currentItem = pricedItems.find((item) => item.id === purchase.id);
    if (!currentItem || !canWearAvatarItem(currentItem, look.character)) {
      setConfirmError("선택한 아바타에 맞는 아이템을 선택해 주세요.");
      return;
    }
    if (!purchaseAllowed(currentItem)) {
      setConfirmError(
        `${avatarPurchaseTierLabel(avatarItemPurchaseTier(currentItem))}만 구매할 수 있습니다.`,
      );
      return;
    }
    busyRef.current = true;
    setBusy("buy");
    setConfirmError("");
    setError("");
    const current = generation.current;
    try {
      const result = await adapter.purchase(
        purchase.id,
        purchase.price,
        pricing.revision,
      );
      if (current !== generation.current) return;
      setSaved(result.avatar);
      setBalance(result.wallet.balance);
      if (result.pricing) setPricing(result.pricing);
      setAllowedPurchaseTiers(
        normalizeAvatarPurchaseTiers(result.allowedPurchaseTiers),
      );
      setPurchase(null);
      showToast({
        title: result.alreadyOwned
          ? "이미 보유한 아이템입니다"
          : "구매했습니다",
        message: result.charged
          ? `${result.charged.toLocaleString()} 위스를 사용했습니다.`
          : undefined,
        tone: "success",
      });
    } catch (failure) {
      if (current === generation.current) {
        const updatedPricing = avatarPricingFromError(failure);
        const updatedTiers = avatarPurchaseTiersFromError(failure);
        if (
          updatedTiers ||
          (failure as { details?: { reason?: string } })?.details?.reason ===
            "AVATAR_TIER_LOCKED"
        )
          setAllowedPurchaseTiers(updatedTiers);
        if (updatedPricing) {
          setPricing(updatedPricing);
          setPurchase(null);
          setError(avatarErrorMessage(failure));
        } else setConfirmError(avatarErrorMessage(failure));
      }
    } finally {
      busyRef.current = false;
      if (current === generation.current) setBusy(null);
    }
  };
  const save = async () => {
    if (
      preview ||
      isShop ||
      !characterChosen ||
      !saved ||
      !stage.current ||
      busyRef.current ||
      missing.length ||
      incompatible
    )
      return;
    busyRef.current = true;
    setBusy("save");
    setError("");
    const current = generation.current;
    try {
      stage.current.stop?.();
      stage.current.resetView();
      // Allow the full-body view to paint before capturing the shared pixel art.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if (current !== generation.current || !stage.current) return;
      const thumbnail = await makeAvatarThumbnail(stage.current.capture());
      if (current !== generation.current) return;
      const result = await adapter.save(look, saved.revision, thumbnail);
      if (current !== generation.current) return;
      setSaved(result);
      setLook(result.look);
      setNeedsThumbnailRefresh(false);
      showToast({ title: "아바타를 저장했습니다", tone: "success" });
    } catch (failure) {
      if (current === generation.current) {
        const updatedPricing = avatarPricingFromError(failure);
        if (updatedPricing) setPricing(updatedPricing);
        setError(avatarErrorMessage(failure));
      }
    } finally {
      busyRef.current = false;
      if (current === generation.current) setBusy(null);
    }
  };
  if (loading) return <InlineLoading />;
  if (!saved)
    return (
      <div className="avatar-studio-status" role="alert">
        <p>{error}</p>
        <button type="button" onClick={() => void load()}>
          다시 불러오기
        </button>
      </div>
    );

  return (
    <section
      className="avatar-studio"
      aria-label={isShop ? "아바타 상점" : "아바타 옷장"}
      aria-busy={Boolean(busy)}
      data-renderer-ready={ready}
    >
      <div className="avatar-studio-heading">
        <h2>{isShop ? "아바타 상점" : "아바타 옷장"}</h2>
        {!allAvailable && isShop && (
          <div className="avatar-studio-heading-actions">
            <span className="avatar-studio-wallet">
              내 지갑{" "}
              <strong>
                {balance === null
                  ? "확인 필요"
                  : balance.toLocaleString("ko-KR")}
              </strong>
              <WisIcon />
            </span>
            {!preview && (
              <Link
                to={STUDENT_AVATAR_WARDROBE_URL}
                className="avatar-studio-wardrobe-link"
              >
                <i className="fas fa-shirt" aria-hidden="true" />내 아바타 옷장
              </Link>
            )}
          </div>
        )}
      </div>
      <div className="avatar-studio-layout">
        <div className="avatar-studio-preview">
          <div
            className="avatar-studio-characters"
            role="group"
            aria-label="남녀 아바타 선택"
          >
            {pricedItems
              .filter((item) => item.slot === "character")
              .map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={
                    characterChosen && look.character === item.value
                  }
                  disabled={Boolean(busy) || (!isShop && !available(item))}
                  onClick={() => choose(item)}
                  title={`${item.label} 아바타`}
                >
                  <span className="avatar-studio-character-name">
                    {allAvailable
                      ? item.value === "boy"
                        ? "남성"
                        : "여성"
                      : item.label}{" "}
                    아바타
                  </span>
                  {!available(item) && (
                    <span className="avatar-studio-character-price">
                      {item.price.toLocaleString()} 위스
                    </span>
                  )}
                </button>
              ))}
          </div>
          <div
            className="avatar-studio-stage"
            aria-label="선택한 아바타 미리보기"
          >
            {characterChosen ? (
              <AvatarStage
                key={stageKey}
                look={look}
                active={active}
                onReady={onReady}
                onError={onStageError}
                onLoadingChange={onLoadingChange}
              />
            ) : (
              <AvatarPlaceholder />
            )}
            {showsYut && (
              <Suspense fallback={<div className="avatar-yut-trial" />}>
                <AvatarYutTrial value={lookSlotValue(look, "yut")} />
              </Suspense>
            )}
            {stageError && (
              <div className="avatar-studio-stage-error" role="alert">
                <p>{stageError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setStageError("");
                    setReady(false);
                    setStageKey((key) => key + 1);
                  }}
                >
                  다시 불러오기
                </button>
              </div>
            )}
          </div>
          <div className="avatar-studio-save">
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => {
                setLook(reconcileAvatarLook(saved.look, pricedItems));
                setGender(saved.look.character);
                setCharacterChosen(
                  preview ||
                    Boolean(
                      saved.thumbnailUrl || saved.requiresThumbnailRefresh,
                    ),
                );
                stage.current = null;
                setReady(false);
                setStageError("");
                setStageKey((key) => key + 1);
              }}
            >
              현재 모습
            </button>
            {!isShop && (
              <button
                type="button"
                className="avatar-primary"
                disabled={
                  preview ||
                  !ready ||
                  Boolean(busy) ||
                  missing.length > 0 ||
                  incompatible ||
                  (!dirty &&
                    !needsThumbnailRefresh &&
                    Boolean(saved.thumbnailUrl))
                }
                onClick={() => void save()}
              >
                {busy === "save" ? "저장 중…" : "아바타 저장"}
              </button>
            )}
          </div>
          {characterChosen && wornEffects.length > 0 && (
            <p
              className="avatar-studio-effects"
              title={wornEffects.map(describeAvatarEffect).join(", ")}
            >
              착용 효과 · {wornEffects.map(shortAvatarEffect).join(" · ")}
            </p>
          )}
          {isShop && selected && !available(selected) && (
            <button
              type="button"
              className="avatar-primary avatar-studio-purchase"
              disabled={
                preview ||
                !characterChosen ||
                Boolean(busy) ||
                balance === null ||
                !purchaseAllowed(selected) ||
                !canWearAvatarItem(selected, look.character)
              }
              onClick={() => {
                setConfirmError("");
                setPurchase(selected);
              }}
            >
              {!purchaseAllowed(selected) && !preview
                ? `${avatarPurchaseTierLabel(avatarItemPurchaseTier(selected))} 구매 가능`
                : `${selected.price.toLocaleString()} 위스로 구매`}
            </button>
          )}
          {studentAvatarEvent && !allAvailable && !isShop && !preview && (
            <AvatarEventSubmission
              avatar={saved}
              refreshAvatar={() => load({ background: true })}
              readyForSubmission={Boolean(
                ready &&
                !busy &&
                !dirty &&
                !needsThumbnailRefresh &&
                saved.thumbnailUrl &&
                !incompatible,
              )}
            />
          )}
          {incompatible && characterChosen && (
            <p className="avatar-studio-error" role="alert">
              선택한 아바타에 맞는 아이템을 선택해 주세요.
            </p>
          )}
          {!isShop && missing.length > 0 && (
            <p className="avatar-studio-pending" role="status">
              미보유 아이템 {missing.length}개 · 구매 후 저장할 수 있습니다.
            </p>
          )}
          {error && (
            <div className="avatar-studio-error" role="alert">
              <p>{error}</p>
              <RefreshButton
                disabled={Boolean(busy)}
                loading={loading}
                onClick={() => load({ preserveDraft: true })}
                label="아바타 새로고침"
              />
            </div>
          )}
        </div>
        <div className="avatar-studio-picker" ref={picker}>
          <div className="avatar-studio-toolbar">
            <div className="avatar-studio-categories" aria-label="꾸미기 종류">
              {[
                ...(isShop ? [SEASON] : []),
                ...AVATAR_SLOTS.filter(
                  (category) =>
                    category.key !== "character" &&
                    AVATAR_ITEMS.filter((item) => item.slot === category.key)
                      .length > 1,
                ),
              ].map((category) => (
                <button
                  type="button"
                  key={category.key}
                  data-tab={category.key}
                  aria-pressed={tab === category.key}
                  onClick={() => setTab(category.key)}
                >
                  <i className={`fas ${category.icon}`} aria-hidden="true" />
                  <span>{category.label}</span>
                </button>
              ))}
            </div>
            <form
              className="avatar-studio-search"
              role="search"
              data-expanded={!compactSearch || searchOpen}
              onSubmit={(event) => {
                event.preventDefault();
                setSearchOpen(true);
                requestAnimationFrame(() => searchInput.current?.focus());
              }}
            >
              <input
                ref={searchInput}
                type="search"
                aria-label="아이템 검색"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="이름·설명 검색"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setSearch("");
                    setSearchOpen(false);
                    searchButton.current?.focus();
                  }
                }}
              />
              <button
                ref={searchButton}
                type="button"
                aria-label={
                  compactSearch && searchOpen
                    ? "아이템 검색 닫기"
                    : "아이템 검색 열기"
                }
                aria-expanded={compactSearch ? searchOpen : undefined}
                onClick={() => {
                  if (compactSearch && searchOpen) {
                    setSearch("");
                    setSearchOpen(false);
                  } else {
                    setSearchOpen(true);
                    requestAnimationFrame(() => searchInput.current?.focus());
                  }
                }}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m16 16 5 5" />
                </svg>
              </button>
            </form>
          </div>
          {tab === "accessory" && (
            <div
              className="avatar-studio-filter avatar-studio-accessory-groups"
              role="group"
              aria-label="장식 종류"
            >
              {AVATAR_ACCESSORY_GROUPS.map(({ key, label }) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={accessoryGroup === key}
                  onClick={() => setAccessoryGroup(key)}
                >
                  <span>{label}</span>
                </button>
              ))}
            </div>
          )}
          <div className="avatar-studio-browse">
            {!allAvailable && isShop && (
              <div
                className="avatar-studio-filter"
                role="group"
                aria-label="아이템 필터"
              >
                {(
                  [
                    ["all", "전체"],
                    ["owned", "보유"],
                    ["premium", "유료"],
                    ["free", "무료"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                  >
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
            {tab !== "yut" && (
              <div
                className="avatar-studio-filter"
                role="group"
                aria-label="아이템 성별"
              >
                {(
                  [
                    ["all", "성별 전체"],
                    ["boy", "남자"],
                    ["girl", "여자"],
                    ["unisex", "공용"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={gender === key}
                    onClick={() => setGender(key)}
                  >
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div
            className="avatar-studio-items"
            aria-label={
              tab === SEASON.key
                ? SEASON.label
                : AVATAR_SLOTS.find((category) => category.key === tab)?.label
            }
          >
            {pageItems.map((item) => (
              <AvatarShopItemCard
                key={item.id}
                item={item}
                character={look.character}
                selected={isAvatarItemWorn(look, item)}
                owned={available(item)}
                hidePrice={allAvailable || !isShop}
                purchaseLocked={!preview && !purchaseAllowed(item)}
                disabled={
                  !characterChosen ||
                  Boolean(busy) ||
                  !canWearAvatarItem(item, look.character)
                }
                onSelect={() => choose(item)}
              />
            ))}
          </div>
          {pageCount > 1 && (
            <nav
              className="avatar-studio-pagination"
              aria-label="아이템 페이지"
            >
              <button
                type="button"
                aria-label="이전 페이지"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="m15 6-6 6 6 6" />
                </svg>
              </button>
              {Array.from({ length: pageCount }, (_, index) => index + 1)
                .filter(
                  (number) =>
                    number === 1 ||
                    number === pageCount ||
                    Math.abs(number - currentPage) <= 1,
                )
                .map((number, index, numbers) => (
                  <React.Fragment key={number}>
                    {index > 0 && number - numbers[index - 1] > 1 && (
                      <span aria-hidden="true">…</span>
                    )}
                    <button
                      type="button"
                      aria-label={`${number}페이지`}
                      aria-current={currentPage === number ? "page" : undefined}
                      onClick={() => setPage(number)}
                    >
                      {number}
                    </button>
                  </React.Fragment>
                ))}
              <button
                type="button"
                aria-label="다음 페이지"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="m9 6 6 6-6 6" />
                </svg>
              </button>
            </nav>
          )}
          {!items.length && (
            <p className="avatar-studio-empty">
              이 조건에 맞는 아이템이 없습니다.
            </p>
          )}
        </div>
      </div>
      <dialog
        ref={dialog}
        className="avatar-purchase-dialog"
        aria-labelledby="avatar-purchase-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
          else setPurchase(null);
        }}
        onClose={() => {
          if (!busy) setPurchase(null);
        }}
      >
        <h3 id="avatar-purchase-title">아이템 구매</h3>
        {purchase && (
          <>
            <AvatarShopItemDetails item={purchase} hidePrice />
            <dl>
              <div>
                <dt>가격</dt>
                <dd>{purchase.price.toLocaleString()} 위스</dd>
              </div>
              <div>
                <dt>구매 후 잔액</dt>
                <dd>
                  {balance === null
                    ? "확인 필요"
                    : `${Math.max(0, balance - purchase.price).toLocaleString()} 위스`}
                </dd>
              </div>
            </dl>
            <p>구매해도 누적 위스와 등급은 유지됩니다.</p>
            {balance !== null && balance < purchase.price && (
              <p role="alert">위스가 부족합니다.</p>
            )}
          </>
        )}
        {confirmError && (
          <p role="alert" className="avatar-studio-error">
            {confirmError}
          </p>
        )}
        <div className="avatar-purchase-actions">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => setPurchase(null)}
          >
            취소
          </button>
          <button
            type="button"
            className="avatar-primary"
            disabled={
              Boolean(busy) ||
              balance === null ||
              !purchase ||
              !purchaseAllowed(purchase) ||
              balance < purchase.price
            }
            onClick={() => void buy()}
          >
            {busy === "buy" ? "구매 중…" : "구매하기"}
          </button>
        </div>
      </dialog>
    </section>
  );
}

export default function StudentAvatarStudio({
  mode = "wardrobe",
}: {
  mode?: "shop" | "wardrobe";
}) {
  const { user, config, authGeneration } = useAuth();
  const adapter = useMemo<AvatarStudioAdapter>(
    () => ({
      load: async () => {
        if (!user || !config?.year || !config.semester)
          throw new Error("로그인과 학기를 확인해 주세요.");
        return getAvatarStudioState(config);
      },
      purchase: (itemId, expectedPrice, expectedPricingRevision) =>
        purchaseAvatarItem(
          config!,
          itemId,
          expectedPrice,
          expectedPricingRevision,
        ),
      save: saveStudentAvatar,
    }),
    [user?.uid, config?.year, config?.semester, authGeneration],
  );
  return (
    <AvatarStudio
      key={`${user?.uid}:${authGeneration}:${config?.year}:${config?.semester}:${mode}`}
      adapter={adapter}
      mode={mode}
    />
  );
}
