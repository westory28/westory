import React, { useEffect, useMemo, useState } from "react";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  fetchActiveWisAuctions,
  fetchWisReservationBoards,
  fetchWisShopLayout,
  wisSemesterIdOf,
  type WisAuction,
  type WisReservationBoard,
  type WisShopOptionGroup,
} from "../../../../lib/wisAuction";
import StudentPointShopTab from "../../../student/components/points/StudentPointShopTab";
import type { PointProduct, PointWallet } from "../../../../types";

interface Props {
  products: PointProduct[];
}

/** 미리보기 잔액: 가장 비싼 상품도 고를 수 있게 넉넉히 잡는다(천 단위 올림, 최소 1만). */
const previewBalanceOf = (products: PointProduct[]) =>
  Math.max(
    10000,
    Math.ceil(
      Math.max(0, ...products.map((product) => Number(product.price || 0))) /
        1000,
    ) * 1000,
  );

/**
 * 학생 상점 화면 그대로(옵션 묶음·드롭다운·주문·예약 버튼)를 교사가 본다.
 * 학생 화면과 같은 컴포넌트를 쓰고, 주문·예약·경매 이동은 서버에 보내지 않는다.
 * 옵션 묶음·경매·예약 현황판은 미리보기를 열 때 한 번씩만 읽는다.
 */
export default function TeacherShopStudentPreview({ products }: Props) {
  const { config } = useAuth();
  const { showToast } = useAppToast();
  const semesterId = wisSemesterIdOf(config);
  const [optionGroups, setOptionGroups] = useState<WisShopOptionGroup[]>([]);
  const [activeAuctions, setActiveAuctions] = useState<WisAuction[]>([]);
  const [reservationBoards, setReservationBoards] = useState<
    WisReservationBoard[]
  >([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [purchaseMemo, setPurchaseMemo] = useState("");
  const [purchaseQuantity, setPurchaseQuantity] = useState(1);

  useEffect(() => {
    let current = true;
    // 학생 화면과 같이, 부가 정보는 실패해도 상품 목록은 보여 준다.
    void Promise.all([
      fetchWisShopLayout(semesterId).catch((error) => {
        console.warn("Failed to load wis shop layout:", error);
        return null;
      }),
      fetchActiveWisAuctions(semesterId).catch((error) => {
        console.warn("Failed to load wis auctions:", error);
        return null;
      }),
      fetchWisReservationBoards(semesterId).catch((error) => {
        console.warn("Failed to load wis reservation boards:", error);
        return null;
      }),
    ]).then(([layout, auctions, boards]) => {
      if (!current) return;
      if (layout) setOptionGroups(layout.optionGroups);
      if (auctions) setActiveAuctions(auctions);
      if (boards) setReservationBoards(boards);
    });
    return () => {
      current = false;
    };
  }, [semesterId]);

  // 학생 상점과 같은 목록: 판매 중인 상품만, 재고는 지금 살 수 있는 수량.
  const studentProducts = useMemo(
    () =>
      products
        .filter((product) => product.isActive !== false)
        .map((product) => ({
          ...product,
          stock: Math.max(
            0,
            Number(product.availableStock ?? product.stock ?? 0),
          ),
        })),
    [products],
  );
  const wallet = useMemo<PointWallet>(
    () =>
      ({
        balance: previewBalanceOf(studentProducts),
      }) as PointWallet,
    [studentProducts],
  );
  const selectedProduct =
    studentProducts.find((product) => product.id === selectedProductId) || null;

  const notSent = (title: string) =>
    showToast({
      tone: "info",
      title,
      message: "미리보기라 실제로 처리되지 않았습니다.",
    });

  return (
    <StudentPointShopTab
      wallet={wallet}
      products={studentProducts}
      optionGroups={optionGroups}
      activeAuctions={activeAuctions}
      reservationBoards={reservationBoards}
      myReservations={[]}
      onReserve={() => notSent("예약하기")}
      onCancelReservation={() => notSent("예약 취소")}
      onOpenAuction={() => notSent("경매장으로 가기")}
      selectedProduct={selectedProduct}
      purchaseMemo={purchaseMemo}
      purchaseQuantity={purchaseQuantity}
      onPurchaseQuantityChange={setPurchaseQuantity}
      purchaseSubmitting={false}
      purchaseFeedback=""
      onSelectProduct={(productId) => {
        setSelectedProductId(productId);
        setPurchaseQuantity(1);
        setPurchaseMemo("");
      }}
      onPurchaseMemoChange={setPurchaseMemo}
      onCloseRequest={() => {
        setSelectedProductId("");
        setPurchaseMemo("");
      }}
      onSubmitPurchaseRequest={() => notSent("주문하기")}
      onOpenOrders={() => notSent("주문 내역")}
    />
  );
}
