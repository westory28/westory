import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";
import { InlineLoading } from "../../../components/common/LoadingState";
import useNoticeCarouselInteraction from "../../../components/common/useNoticeCarouselInteraction";
import { db } from "../../../lib/firebase";
import { getNoticeCategoryLabel as getCategoryLabel } from "../../../constants/noticeCategories";
import { useAuth } from "../../../contexts/AuthContext";
import NoticeManagerModal from "./NoticeManagerModal";
import { getYearSemester } from "../../../lib/semesterScope";
import { NOTICE_IMAGE_RECOMMENDED_WIDTH } from "../../../lib/noticeImages";

interface Notice {
  id: string;
  targetType: string;
  targetClass?: string;
  category: string;
  content: string;
  imageUrl?: string;
  imageStoragePath?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageByteSize?: number;
  noticeOrder?: number;
  developerLogPostId?: string;
  createdAt: any;
  targetDate?: string;
}

interface TeacherNoticeBoardProps {
  openManager?: boolean;
  onManagerOpened?: () => void;
}

const TeacherNoticeBoard: React.FC<TeacherNoticeBoardProps> = ({
  openManager = false,
  onManagerOpened,
}) => {
  const { config, configReady } = useAuth();
  const navigate = useNavigate();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNotice, setSelectedNotice] = useState<Notice | undefined>();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const updateSize = () => {
      const width = Math.round(viewport.clientWidth);
      const height = Math.round(viewport.clientHeight);
      setViewportSize((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : { width, height },
      );
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  // Uploads retain the existing 16:9 crop. Recommend that same ratio within
  // the available slot so a suggested source will not be cropped on upload.
  const recommendedUnit = Math.max(
    1,
    Math.min(
      NOTICE_IMAGE_RECOMMENDED_WIDTH / 16,
      Math.ceil(Math.min(viewportSize.width / 16, viewportSize.height / 9) * 2),
    ),
  );
  const recommendedImageSize =
    viewportSize.width > 0 && viewportSize.height > 0
      ? { width: recommendedUnit * 16, height: recommendedUnit * 9 }
      : undefined;

  useEffect(() => {
    if (!openManager) return;
    setSelectedNotice(undefined);
    setIsModalOpen(true);
    onManagerOpened?.();
  }, [openManager, onManagerOpened]);

  useEffect(() => {
    // While the semester settings are still on their way, wait for them
    // instead of listening to the fallback semester first.
    if (!config && !configReady) return undefined;
    const { year, semester } = getYearSemester(config);

    const path = `years/${year}/semesters/${semester}/notices`;
    const noticeQuery = query(
      collection(db, path),
      orderBy("createdAt", "desc"),
      limit(20),
    );

    const unsubscribe = onSnapshot(
      noticeQuery,
      (snapshot) => {
        const loadedNotices: Notice[] = [];
        snapshot.docs.forEach((docSnap, index) => {
          const notice = { id: docSnap.id, ...docSnap.data() } as Notice;
          if (notice.imageUrl) {
            const explicitOrder = Number(notice.noticeOrder);
            loadedNotices.push({
              ...notice,
              noticeOrder: Number.isFinite(explicitOrder)
                ? explicitOrder
                : index,
            });
          }
        });
        setNotices(
          loadedNotices.sort(
            (left, right) =>
              Number(left.noticeOrder || 0) - Number(right.noticeOrder || 0),
          ),
        );
        setLoading(false);
      },
      (error) => {
        console.error("Notice fetch error:", error);
        setLoading(false);
      },
    );

    return () => unsubscribe();
  }, [config, configReady]);

  useEffect(() => {
    setActiveIndex(0);
    setIsPaused(false);
  }, [notices.length]);

  // At fractional widths the compositor blends a column of the neighbouring
  // slides into the viewport edges. Show every slide only while the track
  // moves (500ms transition) and just the active one once it is at rest.
  const [sliding, setSliding] = useState(false);
  const settledIndex = useRef(activeIndex);
  // Before paint, so the incoming slide is never hidden on the first frame.
  useLayoutEffect(() => {
    if (settledIndex.current === activeIndex) return undefined;
    settledIndex.current = activeIndex;
    setSliding(true);
    const timer = window.setTimeout(() => setSliding(false), 600);
    return () => window.clearTimeout(timer);
  }, [activeIndex]);

  const activeNotice = notices[activeIndex] || notices[0] || null;
  const activeLinkedPostId = String(
    activeNotice?.developerLogPostId || "",
  ).trim();
  const showCarousel = notices.length > 1;

  const handleCreate = () => {
    setSelectedNotice(undefined);
    setIsModalOpen(true);
  };

  const handleEdit = (notice: Notice) => {
    setSelectedNotice(notice);
    setIsModalOpen(true);
  };

  const move = useCallback(
    (direction: -1 | 1) => {
      setActiveIndex((prev) => {
        if (notices.length <= 1) return 0;
        return (prev + direction + notices.length) % notices.length;
      });
    },
    [notices.length],
  );

  const carousel = useNoticeCarouselInteraction({
    activeIndex,
    imageUrl: activeNotice?.imageUrl,
    imageWidth: activeNotice?.imageWidth,
    imageHeight: activeNotice?.imageHeight,
    count: notices.length,
    paused: isPaused,
    move,
  });

  return (
    <div className="teacher-notice-board ws-surface flex h-full min-h-[260px] min-w-0 flex-col md:min-h-0">
      <div className="teacher-notice-board__header mb-3 flex items-center justify-between gap-3">
        <h3 className="flex items-center text-lg font-extrabold text-gray-900">
          <i className="fas fa-bullhorn mr-2 text-blue-600"></i>
          알림장
        </h3>
        {!loading && activeNotice && (
          <span className="shrink-0 rounded-full bg-blue-600 px-3 py-1 text-xs font-extrabold text-white">
            {getCategoryLabel(activeNotice.category)}
          </span>
        )}
      </div>

      <div
        ref={viewportRef}
        style={carousel.frameStyle}
        className="teacher-notice-board__viewport relative aspect-[16/9] w-full min-h-0 flex-none overflow-hidden rounded-xl bg-white"
      >
        {loading && (
          <InlineLoading
            className="flex h-full items-center"
            message="알림장을 불러오는 중입니다."
            showWarning
          />
        )}

        {!loading && !activeNotice && (
          <button
            type="button"
            onClick={handleCreate}
            className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-dashed border-blue-200 bg-blue-50/40 text-sm font-bold text-blue-700"
          >
            <i className="far fa-image mb-2 text-3xl"></i>
            알림장 이미지를 등록해 주세요.
          </button>
        )}

        {!loading && activeNotice && (
          <>
            <button
              type="button"
              {...carousel.pointerHandlers}
              style={{ touchAction: "pan-y pinch-zoom" }}
              onClick={() =>
                activeLinkedPostId
                  ? navigate(`/developer-log/${activeLinkedPostId}`)
                  : handleEdit(activeNotice)
              }
              className="group block h-full w-full text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-blue-100"
              title={
                activeLinkedPostId
                  ? "연결된 개발자 일지 열기"
                  : "알림장 이미지 수정"
              }
              aria-label={
                activeLinkedPostId
                  ? "연결된 개발자 일지 열기"
                  : "알림장 이미지 수정"
              }
            >
              <div
                className="teacher-notice-board__image-track flex h-full w-full transition-transform duration-500 ease-out will-change-transform"
                style={{
                  transform: `translateX(-${activeIndex * 100}%)`,
                }}
              >
                {notices.map((notice) => (
                  <img
                    key={notice.id}
                    ref={
                      notice.id === activeNotice.id
                        ? carousel.imageRef
                        : undefined
                    }
                    onLoad={
                      notice.id === activeNotice.id
                        ? carousel.onImageReady
                        : undefined
                    }
                    onError={
                      notice.id === activeNotice.id
                        ? carousel.onImageReady
                        : undefined
                    }
                    draggable={false}
                    style={
                      sliding || notice.id === activeNotice.id
                        ? undefined
                        : { visibility: "hidden" }
                    }
                    src={notice.imageUrl}
                    alt="알림장"
                    loading={notice.id === activeNotice.id ? "eager" : "lazy"}
                    decoding="async"
                    className="teacher-notice-board__image block h-full w-full shrink-0 object-contain"
                  />
                ))}
              </div>
            </button>
          </>
        )}
      </div>
      <div
        className="teacher-notice-board__controls mt-4 flex flex-wrap items-center gap-2"
        style={{
          visibility: loading || !activeNotice ? "hidden" : undefined,
        }}
        aria-hidden={loading || !activeNotice || undefined}
      >
        <div
          className="teacher-notice-board__playback inline-flex shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
          style={{
            visibility: !loading && !showCarousel ? "hidden" : undefined,
          }}
          aria-hidden={!showCarousel || undefined}
        >
          <button
            type="button"
            onClick={() => move(-1)}
            className="inline-flex h-9 w-9 items-center justify-center text-blue-700 transition hover:bg-blue-50"
            aria-label="이전 알림"
          >
            <i className="fas fa-chevron-left text-xs"></i>
          </button>
          <button
            type="button"
            onClick={() => setIsPaused((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center border-x border-gray-200 text-blue-700 transition hover:bg-blue-50"
            aria-label={
              isPaused ? "알림 자동 넘김 재생" : "알림 자동 넘김 일시정지"
            }
            title={isPaused ? "재생" : "일시정지"}
          >
            <i
              className={`fas ${isPaused ? "fa-play" : "fa-pause"} text-xs`}
            ></i>
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            className="inline-flex h-9 w-9 items-center justify-center text-blue-700 transition hover:bg-blue-50"
            aria-label="다음 알림"
          >
            <i className="fas fa-chevron-right text-xs"></i>
          </button>
        </div>

        <div
          className="teacher-notice-board__pagination ml-5 flex items-center gap-1.5"
          style={{
            visibility: !loading && !showCarousel ? "hidden" : undefined,
          }}
          aria-hidden={!showCarousel || undefined}
        >
          {Array.from({ length: loading ? 5 : notices.length }, (_, index) => (
            <button
              key={`${notices[index]?.id || `pending-${index}`}-dot`}
              type="button"
              onClick={() => setActiveIndex(index)}
              className={`h-2.5 rounded-full transition ${
                activeIndex === index ? "w-6 bg-blue-600" : "w-2.5 bg-gray-200"
              }`}
              aria-label={`${index + 1}번째 알림 보기`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => activeNotice && handleEdit(activeNotice)}
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-extrabold text-gray-600 transition hover:bg-gray-50 hover:text-blue-700"
        >
          <span className="hidden md:inline" aria-hidden="true">
            <i className="fas fa-hand-pointer text-gray-400"></i>
          </span>
          이미지 수정
        </button>
        <button
          type="button"
          onClick={() => navigate(`/developer-log/${activeLinkedPostId}`)}
          className="teacher-notice-board__link inline-flex items-center gap-1 rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-xs font-extrabold text-blue-700 transition hover:bg-blue-100"
          style={{ visibility: activeLinkedPostId ? undefined : "hidden" }}
          aria-hidden={!activeLinkedPostId || undefined}
          aria-label="연동된 게시물 열기"
          title="연동된 게시물 열기"
        >
          <i className="fas fa-link text-[10px]" aria-hidden="true"></i>
          <span className="hidden md:inline">게시물 연동</span>
        </button>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsOrderModalOpen(true)}
            disabled={notices.length <= 1}
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-extrabold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-45"
            aria-label="순서"
            title="순서"
          >
            <i className="fas fa-list-ol md:mr-1" aria-hidden="true"></i>
            <span className="hidden md:inline">순서</span>
          </button>
          <button
            type="button"
            onClick={handleCreate}
            className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-extrabold text-blue-700 transition hover:bg-blue-100"
            aria-label="쓰기"
            title="쓰기"
          >
            <span className="md:hidden" aria-hidden="true">
              <i className="fas fa-pencil"></i>
            </span>
            <span className="hidden md:inline">
              <i className="fas fa-plus mr-1" aria-hidden="true"></i>
              쓰기
            </span>
          </button>
        </div>
      </div>
      {(isModalOpen || isOrderModalOpen) && (
        <NoticeManagerModal
          notices={notices}
          initialNotice={selectedNotice}
          initialOrder={isOrderModalOpen}
          recommendedImageSize={recommendedImageSize}
          onClose={() => {
            setIsModalOpen(false);
            setIsOrderModalOpen(false);
          }}
        />
      )}
    </div>
  );
};

export default TeacherNoticeBoard;
