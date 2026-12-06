import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import PortalSubNavigation from "../../../components/common/PortalSubNavigation";
import { useAppToast } from "../../../components/common/AppToastProvider";
import { InlineLoading } from "../../../components/common/LoadingState";
import WisIcon from "../../../components/common/WisIcon";
import { useAuth } from "../../../contexts/AuthContext";
import {
  AVATAR_ITEMS,
  AVATAR_SLOTS,
  AVATAR_CATALOG_VERSION,
  AVATAR_PURCHASE_TIERS,
  defaultAvatarLook,
  applyAvatarCatalogSettings,
  avatarItemMetadata,
  avatarItemPricePolicy,
  avatarItemPurchaseTier,
  avatarPurchaseTierLabel,
  isAvatarPurchaseTier,
  effectiveAvatarItemPrice,
  avatarPetMinPrice,
  type AvatarItem,
  type AvatarItemMetadata,
  type AvatarPurchaseTier,
} from "../../../features/avatar/catalog";
import AvatarItemPreview from "../../../features/avatar/AvatarItemPreview";
import {
  AvatarStudio,
  type AvatarStudioAdapter,
} from "../../../features/avatar/AvatarStudio";
import {
  avatarItemTypeLabel,
  getAvatarItemGroup,
} from "../../../features/avatar/itemPresentation";
import {
  avatarErrorMessage,
  avatarPricingFromError,
  getAvatarCatalogPricing,
  updateAvatarCatalogPricing,
  type AvatarCatalogPricingState,
} from "../../../features/avatar/service";
import { acquirePageScrollLock } from "../../../lib/pageScrollLock";
import { isAdminUser } from "../../../lib/permissions";
import "../../../components/common/portalPage.css";
import "./settingsAvatarPricing.css";

const MAX_PRICE = 1_000_000;
const genderLabels = { boy: "남자", girl: "여자", unisex: "공용" };
type ItemDraft = AvatarItemMetadata & {
  paid: boolean;
  price: string;
  minPurchaseTier: AvatarPurchaseTier;
};
type Drafts = Record<string, ItemDraft>;
export interface AvatarPricingAdapter {
  load: () => Promise<AvatarCatalogPricingState>;
  save: (input: {
    expectedRevision: number;
    prices: Record<string, number>;
    metadata: Record<string, AvatarItemMetadata>;
    purchaseTiers: Record<string, AvatarPurchaseTier>;
  }) => Promise<AvatarCatalogPricingState>;
}
const adapter: AvatarPricingAdapter = {
  load: getAvatarCatalogPricing,
  save: updateAvatarCatalogPricing,
};
const normalizePricing = (
  state: AvatarCatalogPricingState,
): AvatarCatalogPricingState => ({
  ...state,
  prices: Object.fromEntries(
    AVATAR_ITEMS.map((item) => {
      const price = state.prices[item.id];
      if (!Number.isSafeInteger(price) || price < 0 || price > MAX_PRICE)
        throw new Error(
          "아이템 정보를 확인하지 못했습니다. 다시 불러와 주세요.",
        );
      return [item.id, effectiveAvatarItemPrice(item, price)];
    }),
  ),
  purchaseTiers: Object.fromEntries(
    AVATAR_ITEMS.map((item) => {
      const tier =
        state.purchaseTiers?.[item.id] ?? avatarItemPurchaseTier(item);
      if (!isAvatarPurchaseTier(tier))
        throw new Error("아이템 구매 등급을 확인하지 못했습니다.");
      return [item.id, tier];
    }),
  ),
});
const draftFor = (
  item: AvatarItem,
  state: AvatarCatalogPricingState,
): ItemDraft => {
  const effective = applyAvatarCatalogSettings(item, state);
  return {
    ...avatarItemMetadata(effective),
    paid: effective.price > 0,
    price: effective.price ? String(effective.price) : "",
    minPurchaseTier: avatarItemPurchaseTier(effective),
  };
};
const priceOf = (draft: ItemDraft | undefined): number | null => {
  if (!draft) return null;
  if (!draft.paid) return 0;
  if (!/^\d+$/.test(draft.price)) return null;
  const value = Number(draft.price);
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_PRICE
    ? value
    : null;
};
const metadataOf = (draft: ItemDraft): AvatarItemMetadata => ({
  label: draft.label.trim(),
  gender: draft.gender,
  description: draft.description.trim(),
});
const changedFrom = (
  draft: ItemDraft | undefined,
  item: AvatarItem,
  state: AvatarCatalogPricingState,
): boolean => {
  if (!draft) return false;
  const current = draftFor(item, state);
  return (
    priceOf(draft) !== priceOf(current) ||
    draft.label.trim() !== current.label ||
    draft.gender !== current.gender ||
    draft.minPurchaseTier !== current.minPurchaseTier ||
    draft.description.trim() !== current.description
  );
};
const validationFor = (draft: ItemDraft, item?: AvatarItem): string => {
  if (!draft.label.trim() || draft.label.trim().length > 60)
    return "이름은 1~60자로 입력해 주세요.";
  if (draft.description.trim().length > 400)
    return "설명은 400자 이내로 입력해 주세요.";
  if (priceOf(draft) === null)
    return "가격은 1~1,000,000 위스의 정수로 입력해 주세요.";
  if (
    item?.slot === "pet" &&
    item.value !== "mm-none" &&
    (priceOf(draft) ?? 0) < avatarPetMinPrice(item)
  )
    return `이 펫의 가격은 ${avatarPetMinPrice(item).toLocaleString()} 위스 이상으로 입력해 주세요.`;
  if (!isAvatarPurchaseTier(draft.minPurchaseTier))
    return "구매 가능한 최소 등급을 선택해 주세요.";
  return "";
};

function CatalogDialog({
  title,
  className,
  children,
  onClose,
}: {
  title: string;
  className: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const release = acquirePageScrollLock();
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      release();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      className={`avatar-pricing-dialog ${className}`}
      aria-labelledby="avatar-catalog-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== dialog.current) return;
        const bounds = dialog.current.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <div className="avatar-pricing-dialog-heading">
        <h3 id="avatar-catalog-dialog-title">{title}</h3>
        <button type="button" onClick={onClose} aria-label={`${title} 닫기`}>
          닫기
        </button>
      </div>
      <div className="avatar-pricing-dialog-body">{children}</div>
    </dialog>,
    document.body,
  );
}

function ItemEditor({
  item,
  draft,
  changed,
  saving,
  locked,
  error,
  onChange,
  onSave,
  onClose,
}: {
  item: AvatarItem;
  draft: ItemDraft;
  changed: boolean;
  saving: boolean;
  locked: boolean;
  error: string;
  onChange: (patch: Partial<ItemDraft>) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const policy = avatarItemPricePolicy(item);
  const invalid = validationFor(draft, item);
  return (
    <CatalogDialog
      title="아이템 수정"
      className="avatar-pricing-editor-dialog"
      onClose={onClose}
    >
      <div className="avatar-pricing-editor-layout">
        <AvatarItemPreview
          item={item}
          character={draft.gender === "boy" ? "boy" : "girl"}
          className="avatar-pricing-editor-image"
        />
        <div className="avatar-pricing-editor-fields">
          <label>
            <span>이름</span>
            <input
              aria-label={`${item.label} 이름`}
              value={draft.label}
              maxLength={60}
              onChange={(event) => onChange({ label: event.target.value })}
              aria-invalid={!draft.label.trim()}
            />
          </label>
          <div className="avatar-pricing-editor-options">
            <label>
              <span>성별</span>
              <select
                aria-label={`${item.label} 성별`}
                value={draft.gender}
                onChange={(event) =>
                  onChange({
                    gender: event.target.value as ItemDraft["gender"],
                  })
                }
              >
                <option value="unisex">공용</option>
                <option value="boy">남자</option>
                <option value="girl">여자</option>
              </select>
            </label>
            <label>
              <span>판매 방식</span>
              <select
                aria-label={`${item.label} 무료·유료`}
                value={draft.paid ? "paid" : "free"}
                onChange={(event) =>
                  onChange({
                    paid: event.target.value === "paid",
                    ...(event.target.value === "free"
                      ? { minPurchaseTier: "tier_1" }
                      : {}),
                  })
                }
                disabled={policy !== null}
              >
                <option value="free">무료</option>
                <option value="paid">유료</option>
              </select>
            </label>
            <label className="avatar-pricing-editor-price">
              <span>가격</span>
              <span className="avatar-pricing-value">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_PRICE}
                  step={1}
                  aria-label={`${item.label} 위스 가격`}
                  aria-invalid={priceOf(draft) === null}
                  value={draft.paid ? draft.price : ""}
                  placeholder={draft.paid ? "가격" : "0"}
                  onChange={(event) => onChange({ price: event.target.value })}
                  disabled={!draft.paid}
                />
                <WisIcon />
              </span>
            </label>
            <label>
              <span>구매 등급</span>
              <select
                aria-label={`${item.label} 구매 등급`}
                value={draft.paid ? draft.minPurchaseTier : "tier_1"}
                disabled={!draft.paid}
                onChange={(event) =>
                  onChange({
                    minPurchaseTier: event.target.value as AvatarPurchaseTier,
                  })
                }
              >
                {AVATAR_PURCHASE_TIERS.map((tier) => (
                  <option key={tier.code} value={tier.code}>
                    {tier.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            <span>설명</span>
            <textarea
              aria-label={`${item.label} 설명`}
              rows={4}
              maxLength={400}
              value={draft.description}
              onChange={(event) =>
                onChange({ description: event.target.value })
              }
            />
          </label>
          {policy && (
            <p className="avatar-pricing-policy">
              {policy === "free" ? "학교 체육복 · 무료" : "1~1,000,000 위스"}
            </p>
          )}
          {(invalid || error) && (
            <p className="avatar-pricing-item-error" role="alert">
              {invalid || error}
            </p>
          )}
          <div className="avatar-pricing-editor-actions">
            {changed && (
              <p className="avatar-pricing-draft-status" role="status">
                저장 전 변경 사항
              </p>
            )}
            <button
              type="button"
              className="avatar-pricing-save"
              onClick={onSave}
              disabled={locked || !changed || Boolean(invalid)}
            >
              {saving ? "저장 중" : "저장"}
            </button>
          </div>
        </div>
      </div>
    </CatalogDialog>
  );
}

function StudentShopPreview({
  pricing,
  unsaved,
}: {
  pricing: AvatarCatalogPricingState;
  unsaved: boolean;
}) {
  const previewAdapter = useMemo<AvatarStudioAdapter>(
    () => ({
      load: async () => ({
        avatar: {
          schemaVersion: 1,
          catalogVersion: AVATAR_CATALOG_VERSION,
          look: defaultAvatarLook(),
          revision: 0,
          lookHash: "catalog-preview",
          ownedItemIds: [],
          requiresThumbnailRefresh: true,
        },
        balance: 0,
        purchaseTierCode: "tier_5",
        allowedPurchaseTiers: AVATAR_PURCHASE_TIERS.map((tier) => tier.code),
        pricing,
      }),
      purchase: async () => {
        throw new Error("미리보기에서는 구매할 수 없습니다.");
      },
      save: async () => {
        throw new Error("미리보기에서는 저장할 수 없습니다.");
      },
    }),
    [pricing],
  );
  return (
    <div className="avatar-pricing-student-preview">
      {unsaved && (
        <p className="avatar-pricing-draft-status">저장 전 변경 사항 포함</p>
      )}
      <AvatarStudio adapter={previewAdapter} mode="shop" preview />
    </div>
  );
}

export function AvatarPricingManager({
  pricingAdapter = adapter,
}: {
  pricingAdapter?: AvatarPricingAdapter;
}) {
  const { showToast } = useAppToast();
  const [state, setState] = useState<AvatarCatalogPricingState | null>(null);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [slot, setSlot] = useState("top");
  const [group, setGroup] = useState("all");
  const [gender, setGender] = useState("all");
  const [sale, setSale] = useState("all");
  const [changedOnly, setChangedOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const sequence = useRef(0);
  const busy = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Refresh clean cards while preserving unrelated edits and conflict drafts.
  const acceptState = useCallback(
    (next: AvatarCatalogPricingState, savedId?: string) => {
      const previous = stateRef.current;
      setDrafts((current) =>
        Object.fromEntries(
          AVATAR_ITEMS.map((item) => [
            item.id,
            item.id !== savedId &&
            previous &&
            changedFrom(current[item.id], item, previous)
              ? current[item.id]
              : draftFor(item, next),
          ]),
        ),
      );
      stateRef.current = next;
      setState(next);
    },
    [],
  );
  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const request = ++sequence.current;
    setLoading(true);
    setError("");
    try {
      const next = normalizePricing(await pricingAdapter.load());
      if (request === sequence.current) {
        acceptState(next);
        setItemErrors({});
      }
    } catch (cause) {
      if (request === sequence.current) setError(avatarErrorMessage(cause));
    } finally {
      if (request === sequence.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }, [pricingAdapter, acceptState]);
  useEffect(() => {
    void load();
    return () => {
      sequence.current += 1;
      busy.current = false;
    };
  }, [load]);

  const items = useMemo(
    () =>
      state
        ? AVATAR_ITEMS.map((item) => applyAvatarCatalogSettings(item, state))
        : [],
    [state],
  );
  const changed = useMemo(
    () =>
      new Set(
        state
          ? AVATAR_ITEMS.filter((item) =>
              changedFrom(drafts[item.id], item, state),
            ).map((item) => item.id)
          : [],
      ),
    [drafts, state],
  );
  const groups = useMemo(
    () => [
      ...new Set(
        items
          .filter((item) => slot === "all" || item.slot === slot)
          .map(getAvatarItemGroup),
      ),
    ],
    [slot, items],
  );
  const visibleItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items.filter(
      (item) =>
        (slot === "all" || item.slot === slot) &&
        (group === "all" || getAvatarItemGroup(item) === group) &&
        (gender === "all" || avatarItemMetadata(item).gender === gender) &&
        (sale === "all" ||
          (sale === "paid" ? item.price > 0 : item.price === 0)) &&
        (!changedOnly || changed.has(item.id)) &&
        (!query ||
          `${item.label} ${item.description || ""} ${avatarItemTypeLabel(item)} ${getAvatarItemGroup(item)}`
            .toLocaleLowerCase()
            .includes(query)),
    );
  }, [search, slot, group, gender, sale, changedOnly, changed, items]);
  const updateDraft = (id: string, patch: Partial<ItemDraft>) => {
    setItemErrors((current) => ({ ...current, [id]: "" }));
    setDrafts((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));
  };
  const save = async (id: string) => {
    const draft = drafts[id];
    if (
      !state ||
      loading ||
      busy.current ||
      !draft ||
      validationFor(
        draft,
        AVATAR_ITEMS.find((item) => item.id === id),
      ) ||
      !changed.has(id)
    )
      return;
    busy.current = true;
    const request = ++sequence.current;
    setSavingId(id);
    setItemErrors((current) => ({ ...current, [id]: "" }));
    try {
      const next = normalizePricing(
        await pricingAdapter.save({
          expectedRevision: state.revision,
          prices: { [id]: priceOf(draft)! },
          metadata: { [id]: metadataOf(draft) },
          purchaseTiers: { [id]: draft.minPurchaseTier },
        }),
      );
      if (request !== sequence.current) return;
      acceptState(next, id);
      setEditingId((current) => (current === id ? null : current));
      showToast({
        tone: "success",
        title: "저장했습니다.",
        message: draft.label.trim(),
      });
    } catch (cause) {
      if (request !== sequence.current) return;
      const latest = avatarPricingFromError(cause);
      if (latest) acceptState(normalizePricing(latest));
      setItemErrors((current) => ({
        ...current,
        [id]: avatarErrorMessage(cause),
      }));
    } finally {
      if (request === sequence.current) {
        busy.current = false;
        setSavingId(null);
      }
    }
  };
  const editingItem = items.find((item) => item.id === editingId);
  const invalidDraft = Object.entries(drafts).some(([id, draft]) =>
    Boolean(
      validationFor(
        draft,
        AVATAR_ITEMS.find((item) => item.id === id),
      ),
    ),
  );
  const previewPricing = useMemo<AvatarCatalogPricingState | null>(
    () =>
      state
        ? {
            ...state,
            prices: Object.fromEntries(
              AVATAR_ITEMS.map((item) => [
                item.id,
                priceOf(drafts[item.id]) ?? state.prices[item.id],
              ]),
            ),
            metadata: Object.fromEntries(
              AVATAR_ITEMS.map((item) => [
                item.id,
                drafts[item.id]
                  ? metadataOf(drafts[item.id])
                  : avatarItemMetadata(item),
              ]),
            ),
            purchaseTiers: Object.fromEntries(
              AVATAR_ITEMS.map((item) => [
                item.id,
                drafts[item.id]?.minPurchaseTier ??
                  state.purchaseTiers?.[item.id] ??
                  avatarItemPurchaseTier(item),
              ]),
            ),
          }
        : null,
    [state, drafts],
  );

  return (
    <section className="ws-page avatar-pricing" aria-label="아바타 상점">
      <PortalSubNavigation
        title="아바타 상점"
        activeLabel={showPreview ? "학생 상점 미리보기" : "아바타 아이템 관리"}
        variant="tabs"
        actions={
          <>
            <button
              type="button"
              className="avatar-pricing-reload"
              onClick={() => void load()}
              disabled={loading || Boolean(savingId)}
              title="저장된 아이템 다시 불러오기"
              aria-label="저장된 아이템 다시 불러오기"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20 7v5h-5M20 12a8 8 0 1 0-2.35 5.65M20 7l-2.35-2.65" />
              </svg>
            </button>
          </>
        }
      >
        <button
          type="button"
          className={`teacher-settings-section${!showPreview ? " is-active" : ""}`}
          aria-current={!showPreview ? "page" : undefined}
          onClick={() => setShowPreview(false)}
        >
          아바타 아이템 관리
        </button>
        <button
          type="button"
          className={`teacher-settings-section${showPreview ? " is-active" : ""}`}
          aria-current={showPreview ? "page" : undefined}
          onClick={() => setShowPreview(true)}
        >
          학생 상점 미리보기
        </button>
      </PortalSubNavigation>
      {error && (
        <p className="avatar-pricing-error" role="alert">
          {error}
        </p>
      )}
      {loading && <InlineLoading />}
      {state && !showPreview && (
        <>
          <div className="ws-filter-bar avatar-pricing-filters">
            <div
              className="avatar-pricing-categories"
              role="group"
              aria-label="꾸미기 종류"
            >
              {[
                { key: "all", label: "전체 종류", icon: "fa-layer-group" },
                ...AVATAR_SLOTS,
              ].map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  aria-pressed={slot === entry.key}
                  onClick={() => {
                    setSlot(entry.key);
                    setGroup("all");
                  }}
                >
                  <i className={`fas ${entry.icon}`} aria-hidden="true" />
                  <span>{entry.label}</span>
                </button>
              ))}
            </div>
            <label className="avatar-pricing-search">
              <span>아이템 검색</span>
              <input
                type="search"
                placeholder="이름·설명 검색"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          </div>
          {groups.length > 1 && (
            <div
              className="avatar-pricing-filter avatar-pricing-types"
              role="group"
              aria-label="유형"
            >
              {["all", ...groups].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={group === value}
                  onClick={() => setGroup(value)}
                >
                  <span>{value === "all" ? "전체 유형" : value}</span>
                </button>
              ))}
            </div>
          )}
          <div className="avatar-pricing-browse">
            <div
              className="avatar-pricing-filter"
              role="group"
              aria-label="판매 방식"
            >
              {(
                [
                  ["all", "전체"],
                  ["paid", "유료"],
                  ["free", "무료"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sale === value}
                  onClick={() => setSale(value)}
                >
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <div
              className="avatar-pricing-filter"
              role="group"
              aria-label="성별"
            >
              {(
                [
                  ["all", "성별 전체"],
                  ["boy", "남자"],
                  ["girl", "여자"],
                  ["unisex", "공용"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={gender === value}
                  onClick={() => setGender(value)}
                >
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="avatar-pricing-summary">
            <span role="status">
              {visibleItems.length}개
              {changed.size ? ` · 변경 ${changed.size}개` : ""}
            </span>
            <label>
              <input
                type="checkbox"
                checked={changedOnly}
                onChange={(event) => setChangedOnly(event.target.checked)}
              />
              변경한 항목만
            </label>
          </div>
          <ul className="avatar-pricing-items" aria-label="아바타 아이템 목록">
            {visibleItems.map((item) => {
              const draft = drafts[item.id];
              const invalid = validationFor(draft, item);
              const isChanged = changed.has(item.id);
              return (
                <li
                  key={item.id}
                  className={`avatar-pricing-item${isChanged ? " is-changed" : ""}`}
                  data-item-id={item.id}
                >
                  <AvatarItemPreview
                    item={item}
                    character={draft.gender === "boy" ? "boy" : "girl"}
                    className="avatar-pricing-preview"
                  />
                  <div className="avatar-pricing-item-identity">
                    <h4 title={draft.label.trim() || item.label}>
                      {draft.label.trim() || item.label}
                    </h4>
                    <div className="avatar-pricing-labels">
                      <span>{avatarItemTypeLabel(item)}</span>
                      <span>{genderLabels[draft.gender]}</span>
                    </div>
                    <p className="avatar-pricing-current">
                      {priceOf(draft) === null ? (
                        "가격 확인 필요"
                      ) : priceOf(draft) === 0 ? (
                        "무료"
                      ) : (
                        <>
                          <WisIcon />
                          {priceOf(draft)!.toLocaleString()}
                        </>
                      )}
                    </p>
                    <p className="avatar-pricing-policy">
                      {draft.paid
                        ? avatarPurchaseTierLabel(draft.minPurchaseTier)
                        : "전 등급"}
                    </p>
                    {isChanged && (
                      <span className="avatar-pricing-changed">변경됨</span>
                    )}
                  </div>
                  {(invalid || itemErrors[item.id]) && (
                    <p className="avatar-pricing-item-error" role="alert">
                      {invalid || itemErrors[item.id]}
                    </p>
                  )}
                  <div className="avatar-pricing-item-actions">
                    <button
                      type="button"
                      className="avatar-pricing-edit"
                      aria-label={`${item.label} 수정`}
                      onClick={() => setEditingId(item.id)}
                      disabled={loading || Boolean(savingId)}
                    >
                      수정
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {!visibleItems.length && (
            <p className="avatar-pricing-empty">해당하는 아이템이 없습니다.</p>
          )}
        </>
      )}
      {editingItem && (
        <ItemEditor
          item={editingItem}
          draft={drafts[editingItem.id]}
          changed={changed.has(editingItem.id)}
          saving={savingId === editingItem.id}
          locked={loading || Boolean(savingId)}
          error={itemErrors[editingItem.id] || ""}
          onChange={(patch) => updateDraft(editingItem.id, patch)}
          onSave={() => void save(editingItem.id)}
          onClose={() => setEditingId(null)}
        />
      )}
      {showPreview && invalidDraft && (
        <p className="avatar-pricing-error" role="alert">
          아이템 이름과 가격을 확인한 뒤 미리보기를 열어 주세요.
        </p>
      )}
      {showPreview && previewPricing && !invalidDraft && (
        <StudentShopPreview
          pricing={previewPricing}
          unsaved={changed.size > 0}
        />
      )}
    </section>
  );
}

export default function SettingsAvatarPricing() {
  const { currentUser, userData, authGeneration } = useAuth();
  if (!currentUser) return <InlineLoading />;
  if (!isAdminUser(userData, currentUser.email))
    return <p role="alert">관리자 계정에서 사용할 수 있습니다.</p>;
  return <AvatarPricingManager key={`${currentUser.uid}:${authGeneration}`} />;
}
