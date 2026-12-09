import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import InfoHelp from "../../../../components/common/InfoHelp";
import { useAuth } from "../../../../contexts/AuthContext";
import { acquirePageScrollLock } from "../../../../lib/pageScrollLock";
import { formatWisAmount } from "../../../../lib/pointFormatters";
import {
  fetchWisShopLayout,
  saveWisShopOptionGroups,
  wisAuctionErrorMessage,
  wisSemesterIdOf,
  type WisShopOptionGroup,
} from "../../../../lib/wisAuction";
import type { PointProduct } from "../../../../types";
import "./TeacherWisAuction.css";

interface Props {
  products: PointProduct[];
  canManage: boolean;
  onClose: () => void;
}

const newGroupId = () =>
  `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** 묶음 이름이 상품명 앞부분이면 나머지를 옵션 이름으로 쓴다(예: "스티커 분홍" → "분홍"). */
const suggestLabel = (groupName: string, productName: string) => {
  const base = groupName.trim();
  const name = productName.replace(/\[예약\]\s*/g, "").trim();
  if (base && name.startsWith(base)) {
    const rest = name
      .slice(base.length)
      .replace(/^[\s·:/-]+/, "")
      .replace(/^\((.*)\)$/, "$1")
      .trim();
    if (rest) return rest.slice(0, 24);
  }
  return name.slice(0, 24);
};

export default function WisOptionGroupsDialog({
  products,
  canManage,
  onClose,
}: Props) {
  const { config } = useAuth();
  const { showToast } = useAppToast();
  const semesterId = wisSemesterIdOf(config);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [groups, setGroups] = useState<WisShopOptionGroup[]>([]);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger = document.activeElement as HTMLElement | null;
    const release = acquirePageScrollLock();
    dialog.showModal();
    return () => {
      dialog.close();
      release();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let current = true;
    fetchWisShopLayout(semesterId)
      .then((layout) => {
        if (!current) return;
        setRevision(layout.revision);
        setGroups(layout.optionGroups);
      })
      .catch((error) => {
        console.error("wis shop layout failed", error);
        if (current) setLoadError("옵션 묶음을 불러오지 못했습니다.");
      });
    return () => {
      current = false;
    };
  }, [semesterId]);

  const productOf = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );
  const used = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of groups)
      for (const item of group.items) map.set(item.productId, group.groupId);
    return map;
  }, [groups]);

  const updateGroup = (
    groupId: string,
    change: (group: WisShopOptionGroup) => WisShopOptionGroup,
  ) => {
    setProblem("");
    setGroups((current) =>
      current.map((group) =>
        group.groupId === groupId ? change(group) : group,
      ),
    );
  };

  const validate = () => {
    for (const group of groups) {
      if (!group.name.trim()) return "묶음 이름을 입력해 주세요.";
      if (group.items.length < 2 || group.items.length > 12)
        return `"${group.name}" 묶음에 상품을 2~12개 넣어 주세요.`;
      if (group.items.some((item) => !item.productId))
        return `"${group.name}" 묶음의 빈 옵션에 상품을 골라 주세요.`;
      if (group.items.some((item) => !item.label.trim()))
        return `"${group.name}" 묶음의 옵션 이름을 입력해 주세요.`;
    }
    return "";
  };

  const save = async () => {
    if (!canManage || saving || revision === null) return;
    const message = validate();
    if (message) {
      setProblem(message);
      return;
    }
    setSaving(true);
    try {
      const result = await saveWisShopOptionGroups(config, {
        expectedRevision: revision,
        groups: groups.map((group) => ({
          groupId: group.groupId,
          name: group.name.trim(),
          items: group.items.map((item) => ({
            productId: item.productId,
            label: item.label.trim(),
          })),
        })),
      });
      setRevision(result.revision);
      showToast({
        tone: "success",
        title: "옵션 묶음을 저장했습니다.",
        message: `묶음 ${result.optionGroups.length}개가 학생 상점에 반영됩니다.`,
      });
      onClose();
    } catch (error) {
      setProblem(
        wisAuctionErrorMessage(
          error,
          "저장하지 못했습니다. 다시 시도해 주세요.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="teacher-wis-shop__editor-dialog"
      aria-labelledby="wis-option-groups-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <div className="teacher-wis-shop__editor teacher-wis-options">
        <div className="teacher-wis-shop__heading">
          <h3 id="wis-option-groups-title">
            옵션 묶음
            <InfoHelp
              label="옵션 묶음"
              sections={[
                {
                  rows: [
                    {
                      label: "쓰임",
                      content:
                        "색만 다른 상품이나 세트를 나눠 파는 상품을 학생 상점에서 카드 하나로 보이고, 학생이 옵션을 고르게 합니다.",
                    },
                    {
                      label: "재고·가격",
                      content:
                        "옵션마다 원래 상품의 가격·재고·주문이 그대로 쓰입니다. 숨긴 상품은 옵션에서도 빠집니다.",
                    },
                  ],
                },
              ]}
            />
          </h3>
          <button
            type="button"
            className="teacher-wis-shop__button is-quiet"
            disabled={saving}
            onClick={onClose}
          >
            닫기
          </button>
        </div>

        {loadError ? (
          <p className="teacher-wis-auction__error" role="alert">
            {loadError}
          </p>
        ) : revision === null ? (
          <p className="teacher-wis-auction__empty">불러오는 중입니다.</p>
        ) : (
          <fieldset disabled={!canManage || saving}>
            {groups.length === 0 && (
              <p className="teacher-wis-auction__empty">
                아직 옵션 묶음이 없습니다.
              </p>
            )}
            {groups.map((group) => (
              <section
                key={group.groupId}
                className="teacher-wis-options__group"
              >
                <div className="teacher-wis-options__group-head">
                  <label>
                    <span className="sr-only">묶음 이름</span>
                    <input
                      type="text"
                      maxLength={60}
                      value={group.name}
                      placeholder="묶음 이름 (예: 반가사유상 스티커)"
                      onChange={(event) =>
                        updateGroup(group.groupId, (current) => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="teacher-wis-shop__button is-danger"
                    onClick={() => {
                      setProblem("");
                      setGroups((current) =>
                        current.filter(
                          (item) => item.groupId !== group.groupId,
                        ),
                      );
                    }}
                  >
                    묶음 삭제
                  </button>
                </div>
                <ol className="teacher-wis-options__items">
                  {group.items.map((item, index) => {
                    const product = productOf.get(item.productId);
                    return (
                      <li key={`${group.groupId}:${index}`}>
                        <select
                          aria-label={`옵션 ${index + 1} 상품`}
                          value={item.productId}
                          onChange={(event) => {
                            const chosen = productOf.get(event.target.value);
                            updateGroup(group.groupId, (current) => ({
                              ...current,
                              items: current.items.map((row, rowIndex) =>
                                rowIndex === index
                                  ? {
                                      productId: event.target.value,
                                      label:
                                        row.label ||
                                        (chosen
                                          ? suggestLabel(
                                              current.name,
                                              chosen.name,
                                            )
                                          : ""),
                                    }
                                  : row,
                              ),
                            }));
                          }}
                        >
                          <option value="">상품 선택</option>
                          {products.map((option) => {
                            const owner = used.get(option.id);
                            return (
                              <option
                                key={option.id}
                                value={option.id}
                                disabled={
                                  Boolean(owner) && option.id !== item.productId
                                }
                              >
                                {option.name} · {formatWisAmount(option.price)}
                                {option.isActive === false ? " · 숨김" : ""}
                              </option>
                            );
                          })}
                        </select>
                        <input
                          type="text"
                          aria-label={`옵션 ${index + 1} 이름`}
                          maxLength={24}
                          value={item.label}
                          placeholder="옵션 이름 (예: 분홍)"
                          onChange={(event) =>
                            updateGroup(group.groupId, (current) => ({
                              ...current,
                              items: current.items.map((row, rowIndex) =>
                                rowIndex === index
                                  ? { ...row, label: event.target.value }
                                  : row,
                              ),
                            }))
                          }
                        />
                        <small>
                          {product
                            ? `재고 ${Math.max(0, Number(product.availableStock ?? product.stock ?? 0))}개`
                            : ""}
                        </small>
                        <button
                          type="button"
                          className="teacher-wis-shop__button is-quiet"
                          aria-label={`옵션 ${index + 1} 빼기`}
                          onClick={() =>
                            updateGroup(group.groupId, (current) => ({
                              ...current,
                              items: current.items.filter(
                                (_, rowIndex) => rowIndex !== index,
                              ),
                            }))
                          }
                        >
                          <i className="fas fa-times" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <button
                  type="button"
                  className="teacher-wis-shop__button"
                  disabled={group.items.length >= 12}
                  onClick={() =>
                    updateGroup(group.groupId, (current) => ({
                      ...current,
                      items: [...current.items, { productId: "", label: "" }],
                    }))
                  }
                >
                  <i className="fas fa-plus" aria-hidden="true" /> 옵션 추가
                </button>
              </section>
            ))}
            <div className="teacher-wis-options__footer">
              <button
                type="button"
                className="teacher-wis-shop__button"
                disabled={groups.length >= 40}
                onClick={() => {
                  setProblem("");
                  setGroups((current) => [
                    ...current,
                    {
                      groupId: newGroupId(),
                      name: "",
                      items: [
                        { productId: "", label: "" },
                        { productId: "", label: "" },
                      ],
                    },
                  ]);
                }}
              >
                <i className="fas fa-plus" aria-hidden="true" /> 새 묶음
              </button>
              {problem && (
                <p className="teacher-wis-auction__error" role="alert">
                  {problem}
                </p>
              )}
              <button
                type="button"
                className="teacher-wis-shop__button is-primary"
                disabled={!canManage || saving}
                onClick={() => void save()}
              >
                {saving ? "저장 중…" : "저장"}
              </button>
            </div>
          </fieldset>
        )}
      </div>
    </dialog>
  );
}
