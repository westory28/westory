const crypto = require("crypto");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getStorage } = require("firebase-admin/storage");
const {
  getFirestore,
  FieldValue,
  Timestamp,
} = require("firebase-admin/firestore");
const { HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");

if (!getApps().length) initializeApp();
const studentMaintenance = require("./studentMaintenance");
const { onCallWithStudentMaintenance: onCall } = studentMaintenance;
const sessionAuthority = require("./sessionAuthority");
const commandGateway = require("./commandGateway");
const { assertWisPinUnlocked } = require("./wisPinCheck");
const { createThinkCloudSubmitQueue, createThinkCloudFastHandler } = require("./thinkCloudSubmitQueue");
const semesterCore = require("./semesterCore");
const archiveEnrollment = require("./archiveEnrollment");
const assessmentLifecycle = require("./assessmentLifecycle");
const lessonAnswers = require("./lessonAnswers");
const lessonManagement = require("./lessonManagement");
const sourceArchiveManagement = require("./sourceArchiveManagement");
const mapManagement = require("./mapManagement");
const mapTagWisReward = require("./mapTagWisReward");
const teacherPatchNotes = require("./teacherPatchNotes");
const historyDictionaryImport = require("./historyDictionaryImport");
const historyDictionaryCommands = require("./historyDictionaryCommands");
const wisLegacyMigration = require("./wisLegacyMigration");
const studentEnrollmentProfile = require("./studentEnrollmentProfile");
const studentRegistrationApproval = require("./studentRegistrationApproval");
const historyDictionaryDelete = require("./historyDictionaryDelete");
const historyDictionaryUpdate = require("./historyDictionaryUpdate");
const dictionaryNotifications = require("./dictionaryNotifications");
const gradeEvidence = require("./gradeEvidence");
const wisEconomy = require("./wisEconomy");
const w8Domains = require("./w8Domains");
const teacherOperations = require("./teacherOperations");
const semesterCutover = require("./semesterCutover");
const {
  createLegacyPointV1CommandAdapter,
  createRetiredAdjustTeacherPointsHandler,
} = require("./legacyPointV1CommandAdapter");
Object.assign(exports, sessionAuthority.callableExports);
Object.assign(exports, require("./sourceArchiveBeta"));
Object.assign(exports, require("./lessonPdfBeta"));
Object.assign(exports, require("./lessonAssetUploads"));
exports.uploadLessonAssetContent = require("./lessonAssetTransport").uploadLessonAssetContent;
exports.registerSchoolBanner = require("./schoolBanners").registerSchoolBanner;
exports.manageSchoolBanners = require("./schoolBanners").manageSchoolBanners;
exports.updateStudentMaintenanceConfig =
  studentMaintenance.createUpdateStudentMaintenanceConfigCallable({
    assertActiveApplicationSession:
      sessionAuthority.assertActiveApplicationSession,
  });

const db = getFirestore();
const REGION = "asia-northeast3";
const archiveTransportOptions = { region: REGION, enforceAppCheck: true, timeoutSeconds: 120, memory: "512MiB" };
exports.uploadMapAssetContent = onCall(archiveTransportOptions, (request) =>
  mapManagement.createMapUploadHandler({ db, bucket: getStorage().bucket(), assertSession: sessionAuthority.assertActiveApplicationSession })(request));
exports.cleanupExpiredMapUploads = onSchedule({ region: REGION, schedule: "every 60 minutes", timeZone: "Asia/Seoul", timeoutSeconds: 120 }, () =>
  mapManagement.createExpiredMapUploadCleanup({ db, bucket: getStorage().bucket() })());
exports.uploadSourceArchiveAsset = onCall(archiveTransportOptions, (request) =>
  sourceArchiveManagement.createSourceArchiveUploadHandler({ db, bucket: getStorage().bucket(), assertSession: sessionAuthority.assertActiveApplicationSession })(request));
exports.cleanupSourceArchiveAsset = onCall(archiveTransportOptions, (request) =>
  sourceArchiveManagement.createSourceArchiveCleanupHandler({ db, bucket: getStorage().bucket(), assertSession: sessionAuthority.assertActiveApplicationSession })(request));
exports.cleanupExpiredSourceArchiveUploads = onSchedule({ region: REGION, schedule: "every 60 minutes", timeZone: "Asia/Seoul", timeoutSeconds: 120 }, () =>
  sourceArchiveManagement.cleanupExpiredSourceArchiveUploads({ db, bucket: getStorage().bucket() }));
// Retire the old unversioned destructive endpoint. Deletion now records a
// gateway receipt and tombstone before recoverable file cleanup.
exports.deleteSourceArchiveAsset = onCall({ region: REGION, enforceAppCheck: true }, async () => {
  throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 사료창고에서 다시 삭제해 주세요.", { reason: "SOURCE_ARCHIVE_COMMAND_REQUIRED" });
});
const ADMIN_EMAIL = "westoria28@gmail.com";
const SCHOOL_EMAIL_PATTERN = /@yongshin-ms\.ms\.kr$/i;
const LESSON_CORE_POINT_RESET_TEST_LABEL = "방테스트";
const DEFAULT_POINT_RANK_TIERS = [
  { code: "tier_1", minPoints: 0 },
  { code: "tier_2", minPoints: 50 },
  { code: "tier_3", minPoints: 150 },
  { code: "tier_4", minPoints: 300 },
  { code: "tier_5", minPoints: 500 },
];
const DEFAULT_THEME_ID = "korean_golpum";
const DEFAULT_PROFILE_EMOJI_ID = "smile";
const PROFILE_EMOJI_REGISTRY = [
  {
    id: "smile",
    emoji: "😀",
    value: "😀",
    label: "웃는 얼굴",
    category: "기본",
    sortOrder: 10,
    enabled: true,
    unlockTierCode: "tier_1",
    legacyValues: [],
  },
  {
    id: "soft_smile",
    emoji: "🙂",
    value: "🙂",
    label: "미소",
    category: "기본",
    sortOrder: 20,
    enabled: true,
    unlockTierCode: "tier_1",
    legacyValues: [],
  },
  {
    id: "note",
    emoji: "📝",
    value: "📝",
    label: "메모",
    category: "학습",
    sortOrder: 30,
    enabled: true,
    unlockTierCode: "tier_1",
    legacyValues: [],
  },
  {
    id: "book",
    emoji: "📚",
    value: "📚",
    label: "책",
    category: "학습",
    sortOrder: 40,
    enabled: true,
    unlockTierCode: "tier_1",
    legacyValues: [],
  },
  {
    id: "cool",
    emoji: "😎",
    value: "😎",
    label: "선글라스",
    category: "표정",
    sortOrder: 50,
    enabled: true,
    unlockTierCode: "tier_2",
    legacyValues: [],
  },
  {
    id: "brain",
    emoji: "🧠",
    value: "🧠",
    label: "두뇌",
    category: "학습",
    sortOrder: 60,
    enabled: true,
    unlockTierCode: "tier_2",
    legacyValues: [],
  },
  {
    id: "clover",
    emoji: "🍀",
    value: "🍀",
    label: "행운",
    category: "자연",
    sortOrder: 70,
    enabled: true,
    unlockTierCode: "tier_2",
    legacyValues: [],
  },
  {
    id: "target",
    emoji: "🎯",
    value: "🎯",
    label: "목표",
    category: "학습",
    sortOrder: 80,
    enabled: true,
    unlockTierCode: "tier_2",
    legacyValues: [],
  },
  {
    id: "nerd",
    emoji: "🤓",
    value: "🤓",
    label: "공부 모드",
    category: "표정",
    sortOrder: 90,
    enabled: true,
    unlockTierCode: "tier_3",
    legacyValues: [],
  },
  {
    id: "trophy",
    emoji: "🏆",
    value: "🏆",
    label: "트로피",
    category: "성취",
    sortOrder: 100,
    enabled: true,
    unlockTierCode: "tier_3",
    legacyValues: [],
  },
  {
    id: "rocket",
    emoji: "🚀",
    value: "🚀",
    label: "로켓",
    category: "성취",
    sortOrder: 110,
    enabled: true,
    unlockTierCode: "tier_3",
    legacyValues: [],
  },
  {
    id: "school",
    emoji: "🏫",
    value: "🏫",
    label: "학교",
    category: "학습",
    sortOrder: 120,
    enabled: true,
    unlockTierCode: "tier_3",
    legacyValues: [],
  },
  {
    id: "sparkles",
    emoji: "🌟",
    value: "🌟",
    label: "반짝별",
    category: "반짝임",
    sortOrder: 130,
    enabled: true,
    unlockTierCode: "tier_4",
    legacyValues: [],
  },
  {
    id: "science",
    emoji: "🧪",
    value: "🧪",
    label: "실험",
    category: "학습",
    sortOrder: 140,
    enabled: true,
    unlockTierCode: "tier_4",
    legacyValues: [],
  },
  {
    id: "tiger",
    emoji: "🐯",
    value: "🐯",
    label: "호랑이",
    category: "동물",
    sortOrder: 150,
    enabled: true,
    unlockTierCode: "tier_4",
    legacyValues: [],
  },
  {
    id: "panda",
    emoji: "🐼",
    value: "🐼",
    label: "판다",
    category: "동물",
    sortOrder: 160,
    enabled: true,
    unlockTierCode: "tier_4",
    legacyValues: [],
  },
  {
    id: "pencil",
    emoji: "✏️",
    value: "✏️",
    label: "연필",
    category: "학습",
    sortOrder: 170,
    enabled: true,
    unlockTierCode: "tier_5",
    legacyValues: [],
  },
  {
    id: "bear",
    emoji: "🐻",
    value: "🐻",
    label: "곰",
    category: "동물",
    sortOrder: 180,
    enabled: true,
    unlockTierCode: "tier_5",
    legacyValues: [],
  },
  {
    id: "fox",
    emoji: "🦊",
    value: "🦊",
    label: "여우",
    category: "동물",
    sortOrder: 190,
    enabled: true,
    unlockTierCode: "tier_5",
    legacyValues: [],
  },
  {
    id: "dolphin",
    emoji: "🐬",
    value: "🐬",
    label: "돌고래",
    category: "동물",
    sortOrder: 200,
    enabled: true,
    unlockTierCode: "tier_5",
    legacyValues: [],
  },
  {
    id: "owl",
    emoji: "🦉",
    value: "🦉",
    label: "부엉이",
    category: "동물",
    sortOrder: 210,
    enabled: true,
    unlockTierCode: "tier_5",
    legacyValues: [],
  },
  {
    id: "whale",
    emoji: "🐳",
    value: "🐳",
    label: "고래",
    category: "동물",
    sortOrder: 220,
    enabled: true,
    unlockTierCode: "tier_5",
    legacyValues: [],
  },
];

const cloneDefaultEmojiRegistry = () =>
  PROFILE_EMOJI_REGISTRY.map((entry) => ({
    ...entry,
    legacyValues: [...(entry.legacyValues || [])],
  }));

const normalizeThemeId = (value) =>
  value === "world_nobility" ? "world_nobility" : DEFAULT_THEME_ID;

const parseTierIndex = (tierCode) => {
  const parsed = Number(String(tierCode || "").replace("tier_", ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
};

const normalizeTierCode = (value, index) => {
  const raw = String(value || "").trim();
  return /^tier_\d+$/.test(raw) ? raw : `tier_${index + 1}`;
};

const normalizeRankTier = (tier, index) => ({
  code: normalizeTierCode(tier?.code, index),
  minPoints: Math.max(0, Number(tier?.minPoints ?? tier?.threshold ?? 0)),
  allowedEmojiIds: Array.isArray(tier?.allowedEmojiIds)
    ? tier.allowedEmojiIds
        .map((value) => String(value || "").trim())
        .filter(Boolean)
    : undefined,
});

const buildEmojiMaps = (registry) => {
  const byId = new Map();
  const byValue = new Map();
  registry.forEach((entry) => {
    byId.set(entry.id, entry);
    byValue.set(entry.emoji, entry);
    byValue.set(entry.value || entry.emoji, entry);
    (entry.legacyValues || []).forEach((legacyValue) => {
      if (!byValue.has(legacyValue)) {
        byValue.set(legacyValue, entry);
      }
    });
  });
  return { byId, byValue };
};

const getProfileEmojiEntryById = (emojiId, registry = PROFILE_EMOJI_REGISTRY) =>
  buildEmojiMaps(registry).byId.get(String(emojiId || "").trim()) || null;

const getEnabledEmojiRegistry = (registry) =>
  registry.filter((entry) => entry.enabled !== false);

const ensureUniqueEmojiId = (candidateId, usedIds, fallbackIndex) => {
  const baseId =
    String(candidateId || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || `emoji_${fallbackIndex + 1}`;
  let nextId = baseId;
  let suffix = 2;
  while (usedIds.has(nextId)) {
    nextId = `${baseId}_${suffix}`;
    suffix += 1;
  }
  usedIds.add(nextId);
  return nextId;
};

const resolveEmojiRegistry = (rawRegistry) => {
  if (!Array.isArray(rawRegistry)) {
    return cloneDefaultEmojiRegistry();
  }

  const usedIds = new Set();
  const entries = rawRegistry
    .map((entry, index) => {
      const fallbackEntry = PROFILE_EMOJI_REGISTRY[index] || {};
      const emoji = String(
        entry?.emoji || entry?.value || fallbackEntry.emoji || "",
      ).trim();
      if (!emoji) return null;
      const rawValue = String(entry?.value || "").trim();
      return {
        id: ensureUniqueEmojiId(
          entry?.id || fallbackEntry.id || entry?.label || emoji,
          usedIds,
          index,
        ),
        emoji,
        value: emoji,
        label: String(
          entry?.label || fallbackEntry.label || `이모지 ${index + 1}`,
        ).trim(),
        category:
          String(entry?.category || fallbackEntry.category || "기타").trim() ||
          "기타",
        sortOrder: Number.isFinite(Number(entry?.sortOrder))
          ? Number(entry.sortOrder)
          : Number(fallbackEntry.sortOrder || (index + 1) * 10),
        enabled: entry?.enabled !== false,
        unlockTierCode: /^tier_\d+$/.test(String(entry?.unlockTierCode || ""))
          ? String(entry.unlockTierCode).trim()
          : fallbackEntry.unlockTierCode,
        legacyValues: Array.from(
          new Set(
            [
              ...(Array.isArray(entry?.legacyValues)
                ? entry.legacyValues
                    .map((value) => String(value || "").trim())
                    .filter(Boolean)
                : []),
              rawValue && rawValue !== emoji ? rawValue : "",
            ].filter(Boolean),
          ),
        ),
      };
    })
    .filter(Boolean);

  if (!entries.length) {
    return cloneDefaultEmojiRegistry();
  }

  return [...entries].sort((a, b) => {
    const sortGap = Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
    if (sortGap !== 0) return sortGap;
    return String(a.label || "").localeCompare(String(b.label || ""), "ko");
  });
};

const sanitizeEmojiIds = (raw, registry) =>
  Array.from(
    new Set(
      Array.isArray(raw)
        ? raw
            .map((value) => String(value || "").trim())
            .filter((emojiId) => {
              const entry = getProfileEmojiEntryById(emojiId, registry);
              return Boolean(entry && entry.enabled !== false);
            })
        : [],
    ),
  );

const getClampedTierCode = (requestedTierCode, tiers) => {
  if (!tiers.length) return requestedTierCode;
  const requestedIndex = parseTierIndex(requestedTierCode);
  const matchedTier = tiers
    .map((tier) => ({ tier, index: parseTierIndex(tier.code) }))
    .find(({ index }) => index >= requestedIndex);
  return matchedTier?.tier.code || tiers[tiers.length - 1].code;
};

const buildDefaultRankEmojiPolicy = (tiers, registry) => {
  const enabledRegistry = getEnabledEmojiRegistry(registry);
  const tierUnlocks = tiers.reduce(
    (accumulator, tier) => ({
      ...accumulator,
      [tier.code]: {
        allowedEmojiIds: [],
      },
    }),
    {},
  );

  enabledRegistry.forEach((entry) => {
    const tierCode = getClampedTierCode(
      entry.unlockTierCode || tiers[0]?.code || "tier_1",
      tiers,
    );
    const currentTier = tierUnlocks[tierCode] || { allowedEmojiIds: [] };
    currentTier.allowedEmojiIds = [...currentTier.allowedEmojiIds, entry.id];
    tierUnlocks[tierCode] = currentTier;
  });

  const requestedDefaultEmojiId =
    getProfileEmojiEntryById(DEFAULT_PROFILE_EMOJI_ID, enabledRegistry)?.id ||
    enabledRegistry[0]?.id ||
    DEFAULT_PROFILE_EMOJI_ID;
  const firstTierCode = tiers[0]?.code;
  if (firstTierCode) {
    const firstTier = tierUnlocks[firstTierCode] || { allowedEmojiIds: [] };
    if (!firstTier.allowedEmojiIds.includes(requestedDefaultEmojiId)) {
      firstTier.allowedEmojiIds = [
        requestedDefaultEmojiId,
        ...firstTier.allowedEmojiIds,
      ];
    }
    tierUnlocks[firstTierCode] = {
      allowedEmojiIds: Array.from(new Set(firstTier.allowedEmojiIds)),
    };
  }

  return {
    enabled: true,
    defaultEmojiId: requestedDefaultEmojiId,
    legacyMode: "keep_selected",
    tiers: tierUnlocks,
  };
};

const resolveRankPolicy = (rawRankPolicy) => {
  const emojiRegistry = resolveEmojiRegistry(rawRankPolicy?.emojiRegistry);
  const tiers = Array.isArray(rawRankPolicy?.tiers)
    ? rawRankPolicy.tiers
        .map((tier, index) => normalizeRankTier(tier, index))
        .sort((a, b) => a.minPoints - b.minPoints)
    : DEFAULT_POINT_RANK_TIERS.map((tier) => ({ ...tier }));
  const normalizedTiers =
    tiers.length > 0
      ? tiers
      : DEFAULT_POINT_RANK_TIERS.map((tier) => ({ ...tier }));
  const defaultEmojiPolicy = buildDefaultRankEmojiPolicy(
    normalizedTiers,
    emojiRegistry,
  );
  const usedEmojiIds = new Set();
  const nextTiers = normalizedTiers.map((tier) => {
    const hasExplicitAllowedEmojiIds =
      Array.isArray(tier.allowedEmojiIds) ||
      Array.isArray(
        rawRankPolicy?.emojiPolicy?.tiers?.[tier.code]?.allowedEmojiIds,
      );
    const requestedAllowedEmojiIds = hasExplicitAllowedEmojiIds
      ? tier.allowedEmojiIds ||
        rawRankPolicy?.emojiPolicy?.tiers?.[tier.code]?.allowedEmojiIds ||
        []
      : defaultEmojiPolicy.tiers[tier.code]?.allowedEmojiIds || [];
    const allowedEmojiIds = sanitizeEmojiIds(
      requestedAllowedEmojiIds,
      emojiRegistry,
    ).filter((emojiId) => {
      if (usedEmojiIds.has(emojiId)) return false;
      usedEmojiIds.add(emojiId);
      return true;
    });
    return {
      ...tier,
      allowedEmojiIds,
    };
  });

  const enabledRegistry = getEnabledEmojiRegistry(emojiRegistry);
  const defaultEmojiId =
    getProfileEmojiEntryById(
      rawRankPolicy?.emojiPolicy?.defaultEmojiId,
      enabledRegistry,
    )?.id ||
    getProfileEmojiEntryById(defaultEmojiPolicy.defaultEmojiId, enabledRegistry)
      ?.id ||
    enabledRegistry[0]?.id ||
    DEFAULT_PROFILE_EMOJI_ID;
  const firstTierCode = nextTiers[0]?.code;
  if (firstTierCode) {
    nextTiers.forEach((tier) => {
      tier.allowedEmojiIds = (tier.allowedEmojiIds || []).filter(
        (emojiId) => tier.code === firstTierCode || emojiId !== defaultEmojiId,
      );
    });
    nextTiers[0].allowedEmojiIds = Array.from(
      new Set([defaultEmojiId, ...(nextTiers[0].allowedEmojiIds || [])]),
    );
  }

  const emojiPolicyTiers = nextTiers.reduce((accumulator, tier) => {
    accumulator[tier.code] = {
      allowedEmojiIds: [...(tier.allowedEmojiIds || [])],
    };
    return accumulator;
  }, {});

  return {
    enabled: rawRankPolicy?.enabled !== false,
    activeThemeId: normalizeThemeId(
      rawRankPolicy?.activeThemeId ?? rawRankPolicy?.themeId,
    ),
    themeId: normalizeThemeId(
      rawRankPolicy?.activeThemeId ?? rawRankPolicy?.themeId,
    ),
    basedOn:
      rawRankPolicy?.basedOn === "earnedTotal" ||
      rawRankPolicy?.basedOn === "earnedTotal_plus_positive_manual_adjust"
        ? rawRankPolicy.basedOn
        : "earnedTotal_plus_positive_manual_adjust",
    tiers: nextTiers,
    emojiRegistry,
    emojiPolicy: {
      enabled: rawRankPolicy?.emojiPolicy?.enabled !== false,
      defaultEmojiId,
      legacyMode:
        rawRankPolicy?.emojiPolicy?.legacyMode === "strict"
          ? "strict"
          : "keep_selected",
      tiers: emojiPolicyTiers,
    },
    celebrationPolicy: {
      enabled: rawRankPolicy?.celebrationPolicy?.enabled !== false,
      effectLevel:
        rawRankPolicy?.celebrationPolicy?.effectLevel === "subtle"
          ? "subtle"
          : "standard",
    },
  };
};

const buildRankSnapshot = (rankEarnedTotal, rankPolicy) => {
  const resolvedRankPolicy = resolveRankPolicy(rankPolicy);
  const metricValue = Math.max(0, Number(rankEarnedTotal || 0));
  let activeTier = resolvedRankPolicy.tiers[0] || { code: "tier_1" };

  resolvedRankPolicy.tiers.forEach((tier) => {
    if (metricValue >= Number(tier.minPoints || 0)) {
      activeTier = tier;
    }
  });

  return {
    tierCode: activeTier.code,
    metricValue,
    basedOn: resolvedRankPolicy.basedOn,
    updatedAt: FieldValue.serverTimestamp(),
  };
};

const buildWalletRankState = (rankEarnedTotal, rankPolicy) => {
  const safeRankEarnedTotal = Math.max(0, Number(rankEarnedTotal || 0));
  return {
    rankEarnedTotal: safeRankEarnedTotal,
    rankSnapshot: buildRankSnapshot(safeRankEarnedTotal, rankPolicy),
  };
};

const sumPositiveManualAdjustDocs = (docs) =>
  docs.reduce((total, docSnapshot) => {
    const transaction = docSnapshot?.data ? docSnapshot.data() : docSnapshot;
    if (transaction?.type !== "manual_adjust") return total;
    const delta = Number(transaction?.delta || 0);
    return delta > 0 ? total + delta : total;
  }, 0);

const getCurrentRankEarnedTotal = async (
  transaction,
  year,
  semester,
  uid,
  wallet,
) => {
  if (Number.isFinite(Number(wallet?.rankEarnedTotal))) {
    return Math.max(0, Number(wallet.rankEarnedTotal || 0));
  }

  const manualAdjustQuery = db
    .collection(getPointCollectionPath(year, semester, "point_transactions"))
    .where("uid", "==", uid)
    .where("type", "==", "manual_adjust");
  const manualAdjustSnap = await transaction.get(manualAdjustQuery);
  return Math.max(
    0,
    Number(wallet?.earnedTotal || 0) +
      sumPositiveManualAdjustDocs(manualAdjustSnap.docs),
  );
};

const getAllowedEmojiIdsForTier = (rankPolicy, currentTierCode) => {
  const resolvedRankPolicy = resolveRankPolicy(rankPolicy);
  const enabledRegistry = getEnabledEmojiRegistry(
    resolvedRankPolicy.emojiRegistry,
  );
  if (!resolvedRankPolicy.emojiPolicy.enabled) {
    return enabledRegistry.map((entry) => entry.id);
  }

  const targetTierCode =
    currentTierCode || resolvedRankPolicy.tiers[0]?.code || "tier_1";
  const targetTierIndex = resolvedRankPolicy.tiers.findIndex(
    (tier) => tier.code === targetTierCode,
  );
  const safeTargetTierIndex = targetTierIndex >= 0 ? targetTierIndex : 0;
  const allowedEmojiIds = resolvedRankPolicy.tiers.reduce(
    (accumulator, tier, index) => {
      if (index > safeTargetTierIndex) {
        return accumulator;
      }
      return [...accumulator, ...(tier.allowedEmojiIds || [])];
    },
    [],
  );
  const uniqueAllowedEmojiIds = Array.from(
    new Set(
      allowedEmojiIds.filter((emojiId) => {
        const entry = getProfileEmojiEntryById(
          emojiId,
          resolvedRankPolicy.emojiRegistry,
        );
        return Boolean(entry && entry.enabled !== false);
      }),
    ),
  );

  return uniqueAllowedEmojiIds.length > 0
    ? uniqueAllowedEmojiIds
    : [resolvedRankPolicy.emojiPolicy.defaultEmojiId];
};

const getCurrentTierCodeForRankTotal = (rankEarnedTotal, rankPolicy) =>
  buildRankSnapshot(rankEarnedTotal, rankPolicy).tierCode;

const toFiniteNumber = (value, fallback = 0) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : fallback;
};

const toNonNegativeNumber = (value, fallback = 0) =>
  Math.max(0, toFiniteNumber(value, fallback));

const toPositiveThreshold = (value, fallback = 100) =>
  Math.max(0, Math.round(toFiniteNumber(value, fallback)));

const toPositiveInteger = (value, fallback = 1) =>
  Math.max(1, Math.round(toFiniteNumber(value, fallback)));

const resolveAutoRewardEnabled = (policy) => {
  const nestedRewardPolicy = policy?.rewardPolicy || {};
  return nestedRewardPolicy?.autoEnabled ?? policy?.autoRewardEnabled;
};

const resolveQuizBonusInput = (policy) => {
  const nestedRewardPolicy = policy?.rewardPolicy || {};
  const legacyBonus = policy?.quizBonus || policy?.quizPerfectBonus || {};
  const nestedBonus = nestedRewardPolicy?.quizBonus || legacyBonus || {};
  return {
    enabled:
      policy?.quizBonusEnabled ??
      policy?.quizPerfectBonusEnabled ??
      nestedBonus?.enabled,
    threshold:
      policy?.quizBonusThreshold ??
      policy?.quizPerfectBonusThreshold ??
      nestedBonus?.thresholdScore ??
      nestedBonus?.threshold,
    amount:
      policy?.quizBonusAmount ??
      policy?.quizPerfectBonusAmount ??
      nestedBonus?.amount,
  };
};

const getDefaultPointPolicy = () => ({
  attendanceDaily: 5,
  attendanceMonthlyBonus: 20,
  lessonView: 3,
  lessonCorePointsEnabled: true,
  lessonCorePointsAmount: 500,
  quizSolve: 10,
  thinkCloudEnabled: true,
  thinkCloudAmount: 20,
  thinkCloudMaxClaims: 5,
  mapTagEnabled: true,
  mapTagAmount: 10,
  mapTagMaxClaims: 5,
  historyDictionaryEnabled: true,
  historyDictionaryAmount: 50,
  historyDictionaryMaxDailyClaims: 4,
  historyDictionaryMinDefinitionLength: 20,
  historyClassroomEnabled: true,
  historyClassroomAmount: 50,
  historyClassroomBonusEnabled: false,
  historyClassroomBonusThreshold: 100,
  historyClassroomBonusAmount: 0,
  attendanceMilestoneBonusEnabled: false,
  attendanceMilestone50: 0,
  attendanceMilestone100: 0,
  attendanceMilestone200: 0,
  attendanceMilestone300: 0,
  autoRewardEnabled: true,
  quizBonusEnabled: false,
  quizBonusThreshold: 100,
  quizBonusAmount: 0,
  manualAdjustEnabled: false,
  allowNegativeBalance: false,
  rewardPolicy: {
    autoEnabled: true,
    attendance: { enabled: true, amount: 5 },
    quiz: { enabled: true, amount: 10 },
    lesson: { enabled: true, amount: 3 },
    lessonCorePoints: { enabled: true, amount: 500 },
    thinkCloud: { enabled: true, amount: 20, cooldownHours: 24, maxClaims: 5 },
    mapTag: { enabled: true, amount: 10, cooldownHours: 24, maxClaims: 5 },
    historyDictionary: {
      enabled: true,
      amount: 50,
      maxDailyClaims: 4,
      minDefinitionLength: 20,
    },
    historyClassroom: { enabled: true, amount: 50, cooldownHours: 24 },
    attendanceMonthlyBonus: { enabled: true, amount: 20 },
    quizBonus: { enabled: false, thresholdScore: 100, amount: 0 },
    historyClassroomBonus: { enabled: false, thresholdScore: 100, amount: 0 },
    attendanceMilestoneBonus: {
      enabled: false,
      amounts: {
        50: 0,
        100: 0,
        200: 0,
        300: 0,
      },
    },
  },
  controlPolicy: {
    manualAdjustEnabled: false,
    allowNegativeBalance: false,
  },
  rankPolicy: resolveRankPolicy({
    enabled: true,
    activeThemeId: "korean_golpum",
    basedOn: "earnedTotal_plus_positive_manual_adjust",
    tiers: DEFAULT_POINT_RANK_TIERS,
  }),
  updatedBy: "",
});

const DEFAULT_POINT_POLICY = getDefaultPointPolicy();

const normalizePointPolicy = (policy) => {
  const defaults = getDefaultPointPolicy();
  const quizBonus = resolveQuizBonusInput(policy);
  const autoRewardEnabled = resolveAutoRewardEnabled(policy) !== false;
  const controlPolicy = policy?.controlPolicy || {};
  const rewardPolicy = policy?.rewardPolicy || {};
  const manualAdjustEnabled =
    (controlPolicy?.manualAdjustEnabled ?? policy?.manualAdjustEnabled) ===
    true;
  const allowNegativeBalance =
    (controlPolicy?.allowNegativeBalance ?? policy?.allowNegativeBalance) ===
    true;
  const lessonCorePointsRule = rewardPolicy?.lessonCorePoints || {};
  const thinkCloudRule = rewardPolicy?.thinkCloud || {};
  const mapTagRule = rewardPolicy?.mapTag || {};
  const historyDictionaryRule = rewardPolicy?.historyDictionary || {};
  const historyClassroomRule = rewardPolicy?.historyClassroom || {};
  const historyClassroomBonusRule = rewardPolicy?.historyClassroomBonus || {};
  const attendanceMilestoneBonusRule =
    rewardPolicy?.attendanceMilestoneBonus || {};
  const lessonCorePointsEnabled =
    (policy?.lessonCorePointsEnabled ??
      lessonCorePointsRule?.enabled ??
      defaults.lessonCorePointsEnabled) === true;
  const lessonCorePointsAmount = toNonNegativeNumber(
    policy?.lessonCorePointsAmount ?? lessonCorePointsRule?.amount,
    defaults.lessonCorePointsAmount,
  );
  const thinkCloudEnabled =
    (policy?.thinkCloudEnabled ??
      thinkCloudRule?.enabled ??
      defaults.thinkCloudEnabled) === true;
  const thinkCloudAmount = toNonNegativeNumber(
    policy?.thinkCloudAmount ?? thinkCloudRule?.amount,
    defaults.thinkCloudAmount,
  );
  const thinkCloudMaxClaims = Math.max(
    1,
    Math.round(
      toFiniteNumber(
        policy?.thinkCloudMaxClaims ?? thinkCloudRule?.maxClaims,
        defaults.thinkCloudMaxClaims,
      ),
    ),
  );
  const mapTagEnabled =
    (policy?.mapTagEnabled ?? mapTagRule?.enabled ?? defaults.mapTagEnabled) ===
    true;
  const mapTagAmount = toNonNegativeNumber(
    policy?.mapTagAmount ?? mapTagRule?.amount,
    defaults.mapTagAmount,
  );
  const mapTagMaxClaims = Math.max(
    1,
    Math.round(
      toFiniteNumber(
        policy?.mapTagMaxClaims ?? mapTagRule?.maxClaims,
        defaults.mapTagMaxClaims,
      ),
    ),
  );
  const historyDictionaryEnabled =
    (policy?.historyDictionaryEnabled ??
      historyDictionaryRule?.enabled ??
      defaults.historyDictionaryEnabled) === true;
  const historyDictionaryAmount = toNonNegativeNumber(
    policy?.historyDictionaryAmount ?? historyDictionaryRule?.amount,
    defaults.historyDictionaryAmount,
  );
  const historyDictionaryMaxDailyClaims = Math.max(
    1,
    Math.round(
      toFiniteNumber(
        policy?.historyDictionaryMaxDailyClaims ??
          historyDictionaryRule?.maxDailyClaims,
        defaults.historyDictionaryMaxDailyClaims,
      ),
    ),
  );
  const historyDictionaryMinDefinitionLength = Math.max(
    1,
    Math.round(
      toFiniteNumber(
        policy?.historyDictionaryMinDefinitionLength ??
          historyDictionaryRule?.minDefinitionLength,
        defaults.historyDictionaryMinDefinitionLength,
      ),
    ),
  );
  const historyClassroomEnabled =
    (policy?.historyClassroomEnabled ??
      historyClassroomRule?.enabled ??
      defaults.historyClassroomEnabled) === true;
  const historyClassroomAmount = toNonNegativeNumber(
    policy?.historyClassroomAmount ?? historyClassroomRule?.amount,
    defaults.historyClassroomAmount,
  );
  const historyClassroomBonusEnabled =
    (policy?.historyClassroomBonusEnabled ??
      historyClassroomBonusRule?.enabled ??
      defaults.historyClassroomBonusEnabled) === true;
  const historyClassroomBonusThreshold = toPositiveThreshold(
    policy?.historyClassroomBonusThreshold ??
      historyClassroomBonusRule?.thresholdScore,
    defaults.historyClassroomBonusThreshold,
  );
  const historyClassroomBonusAmount = toNonNegativeNumber(
    policy?.historyClassroomBonusAmount ?? historyClassroomBonusRule?.amount,
    defaults.historyClassroomBonusAmount,
  );
  const attendanceMilestoneBonusEnabled =
    (policy?.attendanceMilestoneBonusEnabled ??
      attendanceMilestoneBonusRule?.enabled ??
      defaults.attendanceMilestoneBonusEnabled) === true;
  const attendanceMilestone50 = toNonNegativeNumber(
    policy?.attendanceMilestone50 ??
      attendanceMilestoneBonusRule?.amounts?.["50"],
    defaults.attendanceMilestone50,
  );
  const attendanceMilestone100 = toNonNegativeNumber(
    policy?.attendanceMilestone100 ??
      attendanceMilestoneBonusRule?.amounts?.["100"],
    defaults.attendanceMilestone100,
  );
  const attendanceMilestone200 = toNonNegativeNumber(
    policy?.attendanceMilestone200 ??
      attendanceMilestoneBonusRule?.amounts?.["200"],
    defaults.attendanceMilestone200,
  );
  const attendanceMilestone300 = toNonNegativeNumber(
    policy?.attendanceMilestone300 ??
      attendanceMilestoneBonusRule?.amounts?.["300"],
    defaults.attendanceMilestone300,
  );

  return {
    ...defaults,
    ...(policy || {}),
    attendanceDaily: toNonNegativeNumber(
      policy?.attendanceDaily,
      defaults.attendanceDaily,
    ),
    attendanceMonthlyBonus: toNonNegativeNumber(
      policy?.attendanceMonthlyBonus,
      defaults.attendanceMonthlyBonus,
    ),
    lessonView: toNonNegativeNumber(policy?.lessonView, defaults.lessonView),
    lessonCorePointsEnabled,
    lessonCorePointsAmount,
    quizSolve: toNonNegativeNumber(policy?.quizSolve, defaults.quizSolve),
    thinkCloudEnabled,
    thinkCloudAmount,
    thinkCloudMaxClaims,
    mapTagEnabled,
    mapTagAmount,
    mapTagMaxClaims,
    historyDictionaryEnabled,
    historyDictionaryAmount,
    historyDictionaryMaxDailyClaims,
    historyDictionaryMinDefinitionLength,
    historyClassroomEnabled,
    historyClassroomAmount,
    historyClassroomBonusEnabled,
    historyClassroomBonusThreshold,
    historyClassroomBonusAmount,
    attendanceMilestoneBonusEnabled,
    attendanceMilestone50,
    attendanceMilestone100,
    attendanceMilestone200,
    attendanceMilestone300,
    autoRewardEnabled,
    quizBonusEnabled: quizBonus.enabled === true,
    quizBonusThreshold: toPositiveThreshold(
      quizBonus.threshold,
      defaults.quizBonusThreshold,
    ),
    quizBonusAmount: toNonNegativeNumber(
      quizBonus.amount,
      defaults.quizBonusAmount,
    ),
    manualAdjustEnabled,
    allowNegativeBalance,
    rewardPolicy: {
      autoEnabled: autoRewardEnabled,
      attendance: {
        enabled: autoRewardEnabled,
        amount: toNonNegativeNumber(
          policy?.attendanceDaily,
          defaults.attendanceDaily,
        ),
      },
      quiz: {
        enabled: autoRewardEnabled,
        amount: toNonNegativeNumber(policy?.quizSolve, defaults.quizSolve),
      },
      lesson: {
        enabled: autoRewardEnabled,
        amount: toNonNegativeNumber(policy?.lessonView, defaults.lessonView),
      },
      lessonCorePoints: {
        enabled: autoRewardEnabled && lessonCorePointsEnabled,
        amount: lessonCorePointsAmount,
      },
      thinkCloud: {
        enabled: autoRewardEnabled && thinkCloudEnabled,
        amount: thinkCloudAmount,
        cooldownHours: Math.max(
          1,
          Math.round(
            toFiniteNumber(
              thinkCloudRule?.cooldownHours,
              defaults.rewardPolicy.thinkCloud.cooldownHours,
            ),
          ),
        ),
        maxClaims: thinkCloudMaxClaims,
      },
      mapTag: {
        enabled: autoRewardEnabled && mapTagEnabled,
        amount: mapTagAmount,
        cooldownHours: Math.max(
          1,
          Math.round(
            toFiniteNumber(
              mapTagRule?.cooldownHours,
              defaults.rewardPolicy.mapTag.cooldownHours,
            ),
          ),
        ),
        maxClaims: mapTagMaxClaims,
      },
      historyDictionary: {
        enabled: autoRewardEnabled && historyDictionaryEnabled,
        amount: historyDictionaryAmount,
        maxDailyClaims: historyDictionaryMaxDailyClaims,
        minDefinitionLength: historyDictionaryMinDefinitionLength,
      },
      historyClassroom: {
        enabled: autoRewardEnabled && historyClassroomEnabled,
        amount: historyClassroomAmount,
        cooldownHours: Math.max(
          1,
          Math.round(
            toFiniteNumber(
              historyClassroomRule?.cooldownHours,
              defaults.rewardPolicy.historyClassroom.cooldownHours,
            ),
          ),
        ),
      },
      attendanceMonthlyBonus: {
        enabled: autoRewardEnabled,
        amount: toNonNegativeNumber(
          policy?.attendanceMonthlyBonus,
          defaults.attendanceMonthlyBonus,
        ),
      },
      quizBonus: {
        enabled: quizBonus.enabled === true,
        thresholdScore: toPositiveThreshold(
          quizBonus.threshold,
          defaults.quizBonusThreshold,
        ),
        amount: toNonNegativeNumber(quizBonus.amount, defaults.quizBonusAmount),
      },
      historyClassroomBonus: {
        enabled: historyClassroomBonusEnabled,
        thresholdScore: historyClassroomBonusThreshold,
        amount: historyClassroomBonusAmount,
      },
      attendanceMilestoneBonus: {
        enabled: attendanceMilestoneBonusEnabled,
        amounts: {
          50: attendanceMilestone50,
          100: attendanceMilestone100,
          200: attendanceMilestone200,
          300: attendanceMilestone300,
        },
      },
    },
    controlPolicy: {
      manualAdjustEnabled,
      allowNegativeBalance,
    },
    rankPolicy: resolveRankPolicy(policy?.rankPolicy),
    updatedBy: String(policy?.updatedBy || "").trim(),
  };
};

const buildPointPolicyPayload = (policy, actorUid) => {
  const normalizedPolicy = normalizePointPolicy(policy);
  return {
    attendanceDaily: normalizedPolicy.attendanceDaily,
    attendanceMonthlyBonus: normalizedPolicy.attendanceMonthlyBonus,
    lessonView: normalizedPolicy.lessonView,
    lessonCorePointsEnabled: normalizedPolicy.lessonCorePointsEnabled,
    lessonCorePointsAmount: normalizedPolicy.lessonCorePointsAmount,
    quizSolve: normalizedPolicy.quizSolve,
    thinkCloudEnabled: normalizedPolicy.thinkCloudEnabled,
    thinkCloudAmount: normalizedPolicy.thinkCloudAmount,
    thinkCloudMaxClaims: normalizedPolicy.thinkCloudMaxClaims,
    mapTagEnabled: normalizedPolicy.mapTagEnabled,
    mapTagAmount: normalizedPolicy.mapTagAmount,
    mapTagMaxClaims: normalizedPolicy.mapTagMaxClaims,
    historyDictionaryEnabled: normalizedPolicy.historyDictionaryEnabled,
    historyDictionaryAmount: normalizedPolicy.historyDictionaryAmount,
    historyDictionaryMaxDailyClaims:
      normalizedPolicy.historyDictionaryMaxDailyClaims,
    historyDictionaryMinDefinitionLength:
      normalizedPolicy.historyDictionaryMinDefinitionLength,
    historyClassroomEnabled: normalizedPolicy.historyClassroomEnabled,
    historyClassroomAmount: normalizedPolicy.historyClassroomAmount,
    historyClassroomBonusEnabled: normalizedPolicy.historyClassroomBonusEnabled,
    historyClassroomBonusThreshold:
      normalizedPolicy.historyClassroomBonusThreshold,
    historyClassroomBonusAmount: normalizedPolicy.historyClassroomBonusAmount,
    attendanceMilestoneBonusEnabled:
      normalizedPolicy.attendanceMilestoneBonusEnabled,
    attendanceMilestone50: normalizedPolicy.attendanceMilestone50,
    attendanceMilestone100: normalizedPolicy.attendanceMilestone100,
    attendanceMilestone200: normalizedPolicy.attendanceMilestone200,
    attendanceMilestone300: normalizedPolicy.attendanceMilestone300,
    autoRewardEnabled: normalizedPolicy.autoRewardEnabled,
    quizBonusEnabled: normalizedPolicy.quizBonusEnabled,
    quizBonusThreshold: normalizedPolicy.quizBonusThreshold,
    quizBonusAmount: normalizedPolicy.quizBonusAmount,
    manualAdjustEnabled: normalizedPolicy.manualAdjustEnabled,
    allowNegativeBalance: normalizedPolicy.allowNegativeBalance,
    rewardPolicy: normalizedPolicy.rewardPolicy,
    controlPolicy: normalizedPolicy.controlPolicy,
    rankPolicy: resolveRankPolicy(normalizedPolicy.rankPolicy),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: String(actorUid || "").trim(),
  };
};

const getSemesterRoot = (year, semester) =>
  `years/${year}/semesters/${semester}`;
const getPointCollectionPath = (year, semester, collectionName) =>
  `${getSemesterRoot(year, semester)}/${collectionName}`;
const getPointWalletPath = (year, semester, uid) =>
  `${getPointCollectionPath(year, semester, "point_wallets")}/${uid}`;
const getPointPolicyPath = (year, semester) =>
  `${getPointCollectionPath(year, semester, "point_policies")}/current`;
const getNotificationInboxPath = (year, semester, uid) =>
  `${getSemesterRoot(year, semester)}/notification_inboxes/${uid}`;
const getNotificationItemsPath = (year, semester, uid) =>
  `${getNotificationInboxPath(year, semester, uid)}/items`;
const getBroadcastNotificationsPath = (year, semester) =>
  `${getSemesterRoot(year, semester)}/broadcast_notifications`;
const NOTIFICATION_CONFIG_PATH = "site_settings/notification_config";
const PERFORMANCE_SCORE_ROSTERS_COLLECTION = "performance_score_rosters";
const PERFORMANCE_SCORE_USER_COLLECTION = "performance_scores";
const PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION = "confirmations";
const PERFORMANCE_SCORE_OBJECTIONS_COLLECTION = "performance_score_objections";
const PERFORMANCE_SCORE_ANSWER_SHEET_REQUESTS_COLLECTION =
  "performance_score_answer_sheet_requests";
const PERFORMANCE_SCORE_KIND = "performance";
const WRITTEN_EXAM_SCORE_KIND = "written_exam_essay";
const NOTIFICATION_EVENT_AUDIENCE = {
  history_classroom_assigned: "students",
  history_classroom_passed: "teachers",
  history_classroom_failed: "teachers",
  history_classroom_locked: "teachers",
  history_classroom_submitted: "teachers",
  history_classroom_exemption_granted: "students",
  history_classroom_exemption_requested: "teachers",
  history_classroom_exemption_reviewed: "students",
  performance_score_objection_requested: "teachers",
  performance_score_objection_reviewed: "students",
  performance_score_signature_rejected: "students",
  performance_score_answer_sheet_requested: "teachers",
  history_dictionary_requested: "teachers",
  history_dictionary_resolved: "students",
  history_dictionary_rejected: "students",
  point_order_requested: "teachers",
  point_order_reviewed: "students",
  lesson_worksheet_published: "students",
  privacy_policy_updated: "students",
  question_created: "teachers",
  question_replied: "students",
  quiz_submitted: "teachers",
  lesson_unit_completed: "teachers",
  think_cloud_submitted: "teachers",
  system_notice: "students",
};
const HISTORY_DICTIONARY_TERMS_COLLECTION = "history_dictionary_terms";
const HISTORY_DICTIONARY_REQUESTS_COLLECTION = "history_dictionary_requests";
const NOTIFICATION_RETENTION_DAYS = 30;
const WIS_HALL_OF_FAME_DOC_ID = "hall_of_fame";
const WIS_HALL_OF_FAME_SNAPSHOT_VERSION = 6;
const WIS_HALL_OF_FAME_REFRESH_INTERVAL_HOURS = 4;
const WIS_HALL_OF_FAME_STALE_MS =
  WIS_HALL_OF_FAME_REFRESH_INTERVAL_HOURS * 60 * 60 * 1000;
const WIS_HALL_OF_FAME_GRADE_KEY = "3";
const LESSON_CORE_POINTS_ALL_SOURCE_ID = "lesson-core-points-all";
const DEFAULT_HALL_OF_FAME_PROFILE_ICON = "😀";
const DEFAULT_HALL_OF_FAME_GRADE_RANK_LIMIT = 10;
const DEFAULT_HALL_OF_FAME_CLASS_RANK_LIMIT = 10;
const DEFAULT_HALL_OF_FAME_STORED_RANK_LIMIT = 20;
const DEFAULT_HALL_OF_FAME_INCLUDE_TIES = true;
const getWisHallOfFamePath = (year, semester) =>
  `${getPointCollectionPath(year, semester, "point_public")}/${WIS_HALL_OF_FAME_DOC_ID}`;

const sanitizeKeyPart = (value) =>
  String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 120) || "empty";

const sanitizeNotificationText = (value, maxLength, fallback = "") => {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  return (text || fallback).slice(0, maxLength);
};

const buildNotificationId = (dedupeKey) => {
  const normalized = sanitizeNotificationText(dedupeKey, 240);
  if (!normalized) return crypto.randomUUID();
  return `n_${crypto.createHash("sha1").update(normalized).digest("hex")}`;
};

const resolveNotificationAudience = (type, fallbackAudience = "") => {
  const requested = String(fallbackAudience || "").trim();
  if (requested === "students" || requested === "teachers") return requested;
  return NOTIFICATION_EVENT_AUDIENCE[type] || "students";
};

const loadNotificationConfigSafely = async () => {
  try {
    const snap = await db.doc(NOTIFICATION_CONFIG_PATH).get();
    return snap.exists ? snap.data() || {} : {};
  } catch (error) {
    console.warn(
      "Failed to load notification config. Notifications will use defaults.",
      error,
    );
    return {};
  }
};

const normalizeNotificationTemplateValues = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.entries(value).reduce((acc, [key, raw]) => {
    const normalizedKey = String(key || "").trim();
    if (!normalizedKey) return acc;
    acc[normalizedKey] = String(raw ?? "").trim();
    return acc;
  }, {});
};

const getNotificationTemplateKeys = (template) => {
  const keys = new Set();
  for (const match of String(template || "").matchAll(/\{([a-zA-Z0-9_]+)\}/g)) {
    keys.add(match[1]);
  }
  return Array.from(keys);
};

const renderNotificationTemplate = (template, values) => {
  const text = String(template || "").trim();
  if (!text) return "";
  const keys = getNotificationTemplateKeys(text);
  if (keys.some((key) => !Object.prototype.hasOwnProperty.call(values, key))) {
    return "";
  }
  return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => values[key] || "");
};

const resolveNotificationTemplateText = (template, fallback, values) => {
  const rendered = renderNotificationTemplate(template, values);
  return rendered || String(fallback || "").trim();
};

const resolveNotificationTargetUrl = (template, fallback, values) => {
  const fallbackUrl = String(fallback || "").trim();
  const policyUrl = String(template || "").trim();
  if (!policyUrl) return fallbackUrl;
  if (!fallbackUrl)
    return renderNotificationTemplate(policyUrl, values) || policyUrl;
  return getNotificationTemplateKeys(policyUrl).length > 0
    ? renderNotificationTemplate(policyUrl, values) || fallbackUrl
    : fallbackUrl;
};

const getNotificationPolicy = (config, type) => {
  const policies = config?.eventPolicies;
  if (!policies || typeof policies !== "object") return null;
  const policy = policies[type];
  return policy && typeof policy === "object" ? policy : null;
};

const prepareNotificationInput = async (
  year,
  semester,
  input,
  fallbackAudience = "",
  configOverride = null,
) => {
  const type = sanitizeNotificationText(input.type, 80, "system_notice");
  const audience = resolveNotificationAudience(
    type,
    fallbackAudience || input.audience,
  );
  const config = configOverride || await loadNotificationConfigSafely();
  const policy = getNotificationPolicy(config, type);

  if (
    config.enabled === false ||
    (audience === "students" && config.studentNotificationsEnabled === false) ||
    (audience === "teachers" && config.teacherNotificationsEnabled === false) ||
    policy?.enabled === false
  ) {
    return {
      skipped: true,
      type,
      audience,
      reason: "disabled_by_notification_config",
    };
  }

  const templateValues = normalizeNotificationTemplateValues(
    input.templateValues,
  );
  const resolvedTitle = resolveNotificationTemplateText(
    policy?.titleTemplate,
    input.title,
    templateValues,
  );
  const resolvedBody = resolveNotificationTemplateText(
    policy?.bodyTemplate,
    input.body,
    templateValues,
  );
  const body =
    type === "history_dictionary_requested"
      ? resolvedBody.replace(
          /학생이\s+"([^"]+)"\s+뜻풀이를 요청했습니다\./g,
          "학생이 $1 뜻풀이를 요청했습니다.",
        )
      : resolvedBody;
  return {
    skipped: false,
    type,
    audience,
    title: resolvedTitle,
    body,
    targetUrl: resolveNotificationTargetUrl(
      policy?.targetUrl,
      input.targetUrl,
      templateValues,
    ),
    entityType: input.entityType,
    entityId: input.entityId,
    actorUid: input.actorUid,
    priority:
      policy?.priority === "high" || input.priority === "high"
        ? "high"
        : "normal",
    dedupeKey: input.dedupeKey,
  };
};

const normalizeHistoryDictionaryWord = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const sanitizeHistoryDictionaryWord = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

const sanitizeHistoryDictionaryText = (value, maxLength) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

const sanitizeHistoryDictionaryTags = (value) => {
  const rawItems = Array.isArray(value)
    ? value
    : String(value || "").split(",");
  const seen = new Set();
  return rawItems
    .map((item) => sanitizeHistoryDictionaryText(item, 24))
    .filter(Boolean)
    .filter((item) => {
      const key = item.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 12);
};

const buildHistoryDictionaryHash = (value) =>
  crypto
    .createHash("sha1")
    .update(String(value || ""))
    .digest("hex");

const buildHistoryDictionaryTermId = (normalizedWord) =>
  `term_${buildHistoryDictionaryHash(normalizedWord)}`;

const buildHistoryDictionaryRequestId = (year, semester, uid, normalizedWord) =>
  `req_${buildHistoryDictionaryHash(`${year}:${semester}:${uid}:${normalizedWord}`)}`;

const {
  dictionaryTermPath: getHistoryDictionaryTermPath,
  dictionaryRequestPath: getHistoryDictionaryRequestPath,
  dictionaryWordPath: getStudentHistoryDictionaryWordPath,
} = require("./historyDictionaryScope");

const MAX_HISTORY_DICTIONARY_BULK_TERMS = 200;

const getNotificationExpiryTimestamp = () =>
  Timestamp.fromMillis(
    Date.now() + NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  );

const normalizeHallOfFameText = (value) => String(value || "").trim();

const normalizeHallOfFameSchoolValue = (value) => {
  const normalized = normalizeHallOfFameText(value);
  if (!normalized) return "";
  const digits = normalized.match(/\d+/)?.[0] || "";
  if (!digits) return normalized;
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : normalized;
};

const resolveHallOfFameProfileField = (profile, keys) => {
  for (const key of keys) {
    const value = normalizeHallOfFameText(profile?.[key]);
    if (value) return value;
  }
  return "";
};

const buildWisHallOfFameClassKey = (grade, className) => {
  const normalizedGrade = normalizeHallOfFameSchoolValue(grade);
  const normalizedClass = normalizeHallOfFameSchoolValue(className);
  if (!normalizedGrade || !normalizedClass) return "";
  return `${normalizedGrade}-${normalizedClass}`;
};

const DEFAULT_HALL_OF_FAME_POSITION_PRESET = "classic_podium_v1";
const DEFAULT_HALL_OF_FAME_POSITIONS = {
  desktop: {
    first: { leftPercent: 50, topPercent: 26, widthPercent: 21 },
    second: { leftPercent: 26.5, topPercent: 40.5, widthPercent: 18 },
    third: { leftPercent: 73.5, topPercent: 40.5, widthPercent: 18 },
  },
  mobile: {
    first: { leftPercent: 50, topPercent: 28, widthPercent: 28 },
    second: { leftPercent: 28, topPercent: 46, widthPercent: 21 },
    third: { leftPercent: 72, topPercent: 46, widthPercent: 21 },
  },
};
const DEFAULT_HALL_OF_FAME_LEADERBOARD_PANEL = {
  desktop: { leftPercent: 71, topPercent: 0, widthPercent: 29 },
  mobile: { leftPercent: 50, topPercent: 0, widthPercent: 100 },
};
const DEFAULT_HALL_OF_FAME_RECOGNITION_POPUP = {
  enabled: true,
  gradeEnabled: true,
  classEnabled: true,
};

const normalizeHallOfFameBoundedNumber = (
  value,
  minimum,
  maximum,
  fallback,
) => {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return fallback;
  return Math.min(maximum, Math.max(minimum, numericValue));
};

const normalizeHallOfFamePodiumSlotPosition = (value, fallback) => ({
  leftPercent: normalizeHallOfFameBoundedNumber(
    value?.leftPercent,
    0,
    100,
    fallback.leftPercent,
  ),
  topPercent: normalizeHallOfFameBoundedNumber(
    value?.topPercent,
    0,
    100,
    fallback.topPercent,
  ),
  widthPercent: normalizeHallOfFameBoundedNumber(
    value?.widthPercent,
    8,
    72,
    fallback.widthPercent,
  ),
});

const normalizeHallOfFamePodiumPositions = (value, fallback) => ({
  first: normalizeHallOfFamePodiumSlotPosition(value?.first, fallback.first),
  second: normalizeHallOfFamePodiumSlotPosition(value?.second, fallback.second),
  third: normalizeHallOfFamePodiumSlotPosition(value?.third, fallback.third),
});

const normalizeHallOfFameLeaderboardPanelPosition = (value, fallback) => ({
  leftPercent: normalizeHallOfFameBoundedNumber(
    value?.leftPercent,
    0,
    100,
    fallback.leftPercent,
  ),
  topPercent: normalizeHallOfFameBoundedNumber(
    value?.topPercent,
    0,
    100,
    fallback.topPercent,
  ),
  widthPercent: normalizeHallOfFameBoundedNumber(
    value?.widthPercent,
    fallback.widthPercent >= 90 ? 78 : 24,
    fallback.widthPercent >= 90 ? 100 : 38,
    fallback.widthPercent,
  ),
});

const normalizeHallOfFameRankLimit = (value, fallback) => {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(DEFAULT_HALL_OF_FAME_STORED_RANK_LIMIT, Math.max(4, parsed));
};

const resolveHallOfFameLeaderboardPolicy = async () => {
  try {
    const interfaceSnapshot = await db
      .doc("site_settings/interface_config")
      .get();
    const data = interfaceSnapshot.exists ? interfaceSnapshot.data() || {} : {};
    const publicRange = data?.hallOfFame?.publicRange || {};
    return {
      gradeRankLimit: normalizeHallOfFameRankLimit(
        publicRange.gradeRankLimit,
        DEFAULT_HALL_OF_FAME_GRADE_RANK_LIMIT,
      ),
      classRankLimit: normalizeHallOfFameRankLimit(
        publicRange.classRankLimit,
        DEFAULT_HALL_OF_FAME_CLASS_RANK_LIMIT,
      ),
      includeTies: publicRange.includeTies !== false,
      storedRankLimit: DEFAULT_HALL_OF_FAME_STORED_RANK_LIMIT,
    };
  } catch (error) {
    console.warn(
      "Failed to read hall of fame public range config, using defaults:",
      error,
    );
    return {
      gradeRankLimit: DEFAULT_HALL_OF_FAME_GRADE_RANK_LIMIT,
      classRankLimit: DEFAULT_HALL_OF_FAME_CLASS_RANK_LIMIT,
      includeTies: DEFAULT_HALL_OF_FAME_INCLUDE_TIES,
      storedRankLimit: DEFAULT_HALL_OF_FAME_STORED_RANK_LIMIT,
    };
  }
};

const resolveHallOfFameInterfaceConfig = (value = {}) => ({
  podiumImageUrl: normalizeHallOfFameText(value?.podiumImageUrl),
  podiumStoragePath: normalizeHallOfFameText(value?.podiumStoragePath),
  positionPreset:
    normalizeHallOfFameText(value?.positionPreset) ||
    DEFAULT_HALL_OF_FAME_POSITION_PRESET,
  positions: {
    desktop: normalizeHallOfFamePodiumPositions(
      value?.positions?.desktop,
      DEFAULT_HALL_OF_FAME_POSITIONS.desktop,
    ),
    mobile: normalizeHallOfFamePodiumPositions(
      value?.positions?.mobile,
      DEFAULT_HALL_OF_FAME_POSITIONS.mobile,
    ),
  },
  leaderboardPanel: {
    desktop: normalizeHallOfFameLeaderboardPanelPosition(
      value?.leaderboardPanel?.desktop,
      DEFAULT_HALL_OF_FAME_LEADERBOARD_PANEL.desktop,
    ),
    mobile: normalizeHallOfFameLeaderboardPanelPosition(
      value?.leaderboardPanel?.mobile,
      DEFAULT_HALL_OF_FAME_LEADERBOARD_PANEL.mobile,
    ),
  },
  publicRange: {
    gradeRankLimit: normalizeHallOfFameRankLimit(
      value?.publicRange?.gradeRankLimit,
      DEFAULT_HALL_OF_FAME_GRADE_RANK_LIMIT,
    ),
    classRankLimit: normalizeHallOfFameRankLimit(
      value?.publicRange?.classRankLimit,
      DEFAULT_HALL_OF_FAME_CLASS_RANK_LIMIT,
    ),
    includeTies: value?.publicRange?.includeTies !== false,
  },
  recognitionPopup: {
    enabled: value?.recognitionPopup?.enabled !== false,
    gradeEnabled: value?.recognitionPopup?.gradeEnabled !== false,
    classEnabled: value?.recognitionPopup?.classEnabled !== false,
  },
});

const resolveWisHallOfFameCumulativeEarned = (wallet) => {
  const rankEarnedTotal = Number(wallet?.rankEarnedTotal);
  if (Number.isFinite(rankEarnedTotal)) {
    return Math.max(0, rankEarnedTotal);
  }
  return Math.max(0, Number(wallet?.earnedTotal || 0));
};

const buildWisHallOfFameEntry = (wallet, profile = {}) => {
  const uid = normalizeHallOfFameText(wallet?.uid);
  const grade = normalizeHallOfFameSchoolValue(
    resolveHallOfFameProfileField(profile, ["studentGrade", "grade"]) ||
      wallet?.grade,
  );
  const className = normalizeHallOfFameSchoolValue(
    resolveHallOfFameProfileField(profile, ["studentClass", "class"]) ||
      wallet?.class,
  );
  const displayName = normalizeHallOfFameText(
    resolveHallOfFameProfileField(profile, [
      "displayName",
      "customName",
      "studentName",
      "name",
      "nickname",
    ]) || wallet?.studentName,
  );
  const studentName = normalizeHallOfFameText(
    resolveHallOfFameProfileField(profile, [
      "studentName",
      "name",
      "displayName",
      "nickname",
      "customName",
    ]) ||
      wallet?.studentName ||
      displayName,
  );
  const classKey = buildWisHallOfFameClassKey(grade, className);
  const emojiEntry = getProfileEmojiEntryById(
    normalizeHallOfFameText(profile?.profileEmojiId || wallet?.profileEmojiId),
    PROFILE_EMOJI_REGISTRY,
  );
  if (!uid || !grade || !className || !studentName || !classKey) {
    return null;
  }

  return {
    uid,
    rank: 1,
    grade,
    class: className,
    classKey,
    studentName,
    displayName,
    currentBalance: Math.max(0, Number(wallet?.balance || 0)),
    cumulativeEarned: resolveWisHallOfFameCumulativeEarned(wallet),
    profileIcon:
      normalizeHallOfFameText(profile?.profileIcon) ||
      emojiEntry?.emoji ||
      DEFAULT_HALL_OF_FAME_PROFILE_ICON,
    profileEmojiId: normalizeHallOfFameText(profile?.profileEmojiId),
  };
};

const sanitizeWisHallOfFameEntryForStorage = (entry) => {
  const sanitized = {
    uid: normalizeHallOfFameText(entry?.uid),
    rank: Math.max(1, Number(entry?.rank || 0)),
    grade: normalizeHallOfFameSchoolValue(entry?.grade),
    class: normalizeHallOfFameSchoolValue(entry?.class),
    classKey: normalizeHallOfFameText(entry?.classKey),
    studentName: normalizeHallOfFameText(entry?.studentName),
    displayName: normalizeHallOfFameText(
      entry?.displayName || entry?.studentName,
    ),
    currentBalance: Math.max(0, Number(entry?.currentBalance || 0)),
    cumulativeEarned: Math.max(0, Number(entry?.cumulativeEarned || 0)),
    profileIcon:
      normalizeHallOfFameText(entry?.profileIcon) ||
      DEFAULT_HALL_OF_FAME_PROFILE_ICON,
  };
  const profileEmojiId = normalizeHallOfFameText(entry?.profileEmojiId);
  const podiumSlot = Number(entry?.podiumSlot || 0);

  if (profileEmojiId) {
    sanitized.profileEmojiId = profileEmojiId;
  }
  if (podiumSlot === 1 || podiumSlot === 2 || podiumSlot === 3) {
    sanitized.podiumSlot = podiumSlot;
  }

  return sanitized;
};

const compareWisHallOfFameEntries = (left, right) => {
  const cumulativeGap =
    Number(right.cumulativeEarned || 0) - Number(left.cumulativeEarned || 0);
  if (cumulativeGap !== 0) return cumulativeGap;

  const balanceGap =
    Number(right.currentBalance || 0) - Number(left.currentBalance || 0);
  if (balanceGap !== 0) return balanceGap;

  const nameCompare = String(
    left.displayName || left.studentName || "",
  ).localeCompare(String(right.displayName || right.studentName || ""), "ko");
  if (nameCompare !== 0) return nameCompare;

  return String(left.uid || "").localeCompare(String(right.uid || ""), "en");
};

const buildPodiumWisHallOfFameEntries = (entries) =>
  buildRankedWisHallOfFameEntries(entries)
    .filter(
      (entry) => Number(entry.rank || 0) > 0 && Number(entry.rank || 0) <= 3,
    )
    .map((entry) => ({
      ...sanitizeWisHallOfFameEntryForStorage(entry),
      podiumSlot: Number(entry.rank || 0),
    }));

const buildRankedWisHallOfFameEntries = (entries) => {
  const sortedEntries = [...entries].sort(compareWisHallOfFameEntries);
  let lastMetric = null;
  let lastRank = 0;

  return sortedEntries.map((entry, index) => {
    const currentMetric = Number(entry.cumulativeEarned || 0);
    if (lastMetric === null || currentMetric !== lastMetric) {
      lastRank = index + 1;
      lastMetric = currentMetric;
    }
    return sanitizeWisHallOfFameEntryForStorage({
      ...entry,
      rank: lastRank,
      podiumSlot: index < 3 ? index + 1 : undefined,
    });
  });
};

const buildLeaderboardWisHallOfFameEntries = (
  rankedEntries,
  rankLimit,
  includeTies,
) => {
  const safeLimit = normalizeHallOfFameRankLimit(
    rankLimit,
    DEFAULT_HALL_OF_FAME_STORED_RANK_LIMIT,
  );
  if (safeLimit <= 0) {
    return [];
  }
  const visibleEntries = rankedEntries.slice(0, safeLimit);
  if (!includeTies || visibleEntries.length >= rankedEntries.length) {
    return visibleEntries;
  }

  const cutoffEntry = visibleEntries[visibleEntries.length - 1];
  if (!cutoffEntry) {
    return visibleEntries;
  }

  const cutoffMetric = Number(cutoffEntry.cumulativeEarned || 0);
  let endIndex = visibleEntries.length;
  while (
    endIndex < rankedEntries.length &&
    Number(rankedEntries[endIndex]?.cumulativeEarned || 0) === cutoffMetric
  ) {
    endIndex += 1;
  }

  return rankedEntries.slice(0, endIndex);
};

const buildHallOfFameLeaderboardMeta = (
  rankedEntries,
  visibleEntries,
  rankLimit,
  includeTies,
) => {
  const safeLimit = normalizeHallOfFameRankLimit(
    rankLimit,
    DEFAULT_HALL_OF_FAME_STORED_RANK_LIMIT,
  );
  if (!visibleEntries.length) {
    return {
      storedRankLimit: safeLimit,
      visibleCount: 0,
      totalCandidates: Array.isArray(rankedEntries) ? rankedEntries.length : 0,
      cutoffOrdinal: 0,
      cutoffRank: 0,
      cutoffCumulativeEarned: 0,
      includeTies,
    };
  }

  const cutoffOrdinal = Math.min(safeLimit, rankedEntries.length);
  const cutoffEntry = rankedEntries[Math.max(0, cutoffOrdinal - 1)] || null;

  return {
    storedRankLimit: safeLimit,
    visibleCount: visibleEntries.length,
    totalCandidates: Array.isArray(rankedEntries)
      ? rankedEntries.length
      : visibleEntries.length,
    cutoffOrdinal,
    cutoffRank: Number(cutoffEntry?.rank || 0),
    cutoffCumulativeEarned: Number(cutoffEntry?.cumulativeEarned || 0),
    includeTies,
  };
};

const buildWisHallOfFameSnapshotKey = (year, semester, snapshot) => {
  const digest = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        gradeTop3ByGrade: snapshot.gradeTop3ByGrade,
        classTop3ByClassKey: snapshot.classTop3ByClassKey,
        gradeLeaderboardByGrade: snapshot.gradeLeaderboardByGrade,
        classLeaderboardByClassKey: snapshot.classLeaderboardByClassKey,
        gradeLeaderboardMetaByGrade: snapshot.gradeLeaderboardMetaByGrade,
        classLeaderboardMetaByClassKey: snapshot.classLeaderboardMetaByClassKey,
        leaderboardPolicy: snapshot.leaderboardPolicy,
      }),
    )
    .digest("hex")
    .slice(0, 16);
  return `${year}-${semester}-${digest}`;
};

const getSortedHallOfFameBucketKeys = (buckets) =>
  Object.keys(buckets).sort((left, right) =>
    String(left || "").localeCompare(String(right || ""), "ko", {
      numeric: true,
    }),
  );

const createHallOfFameRefreshError = (stage, message, cause) => {
  const error = new Error(
    String(message || "Failed to refresh wis hall of fame snapshot."),
  );
  error.stage = String(stage || "unknown").trim() || "unknown";
  if (cause) {
    error.cause = cause;
  }
  return error;
};

const normalizeHallOfFameRefreshError = (error, fallbackStage = "unknown") => {
  if (error?.stage) {
    return error;
  }
  return createHallOfFameRefreshError(
    fallbackStage,
    error?.message || "Failed to refresh wis hall of fame snapshot.",
    error,
  );
};

const runHallOfFameRefreshStage = async (stage, runner, message) => {
  try {
    return await runner();
  } catch (error) {
    throw createHallOfFameRefreshError(
      stage,
      message ||
        error?.message ||
        "Failed to refresh wis hall of fame snapshot.",
      error,
    );
  }
};

const buildWisHallOfFamePayload = async (year, semester) => {
  const leaderboardPolicy = await runHallOfFameRefreshStage(
    "policy_load",
    () => resolveHallOfFameLeaderboardPolicy(),
    "Failed to read hall of fame leaderboard policy.",
  );
  const walletSnapshot = await runHallOfFameRefreshStage(
    "wallet_read",
    () =>
      db
        .collection(getPointCollectionPath(year, semester, "point_wallets"))
        .get(),
    "Failed to read point_wallets for the selected semester.",
  );
  const wallets = walletSnapshot.docs
    .map((docSnapshot) => ({
      uid: docSnapshot.id,
      ...(docSnapshot.data() || {}),
    }))
    .filter((wallet) => normalizeHallOfFameText(wallet.uid));
  const profileSnapshots = await runHallOfFameRefreshStage(
    "profile_read",
    () =>
      Promise.all(
        wallets.map((wallet) =>
          db
            .doc(`users/${wallet.uid}`)
            .get()
            .catch(() => null),
        ),
      ),
    "Failed to read student profiles for hall of fame ranking.",
  );

  const gradeBuckets = {};
  const classBuckets = {};

  wallets.forEach((wallet, index) => {
    const profileSnapshot = profileSnapshots[index];
    const profile = profileSnapshot?.exists ? profileSnapshot.data() || {} : {};
    if (
      normalizeHallOfFameText(profile?.role) &&
      normalizeHallOfFameText(profile?.role) !== "student"
    ) {
      return;
    }
    const entry = buildWisHallOfFameEntry(wallet, profile);
    if (!entry) return;

    gradeBuckets[entry.grade] = [...(gradeBuckets[entry.grade] || []), entry];
    classBuckets[entry.classKey] = [
      ...(classBuckets[entry.classKey] || []),
      entry,
    ];
  });

  const gradeTop3ByGrade = {};
  const classTop3ByClassKey = {};
  const gradeLeaderboardByGrade = {};
  const classLeaderboardByClassKey = {};
  const gradeLeaderboardMetaByGrade = {};
  const classLeaderboardMetaByClassKey = {};

  getSortedHallOfFameBucketKeys(gradeBuckets).forEach((key) => {
    const rankedEntries = buildRankedWisHallOfFameEntries(
      gradeBuckets[key] || [],
    );
    const visibleEntries = buildLeaderboardWisHallOfFameEntries(
      rankedEntries,
      leaderboardPolicy.storedRankLimit,
      true,
    );
    gradeTop3ByGrade[key] = buildPodiumWisHallOfFameEntries(rankedEntries);
    gradeLeaderboardByGrade[key] = visibleEntries;
    gradeLeaderboardMetaByGrade[key] = buildHallOfFameLeaderboardMeta(
      rankedEntries,
      visibleEntries,
      leaderboardPolicy.storedRankLimit,
      true,
    );
  });

  getSortedHallOfFameBucketKeys(classBuckets).forEach((key) => {
    const rankedEntries = buildRankedWisHallOfFameEntries(
      classBuckets[key] || [],
    );
    const visibleEntries = buildLeaderboardWisHallOfFameEntries(
      rankedEntries,
      leaderboardPolicy.storedRankLimit,
      true,
    );
    classTop3ByClassKey[key] = buildPodiumWisHallOfFameEntries(rankedEntries);
    classLeaderboardByClassKey[key] = visibleEntries;
    classLeaderboardMetaByClassKey[key] = buildHallOfFameLeaderboardMeta(
      rankedEntries,
      visibleEntries,
      leaderboardPolicy.storedRankLimit,
      true,
    );
  });
  const updatedAtMs = Date.now();

  const snapshot = {
    year,
    semester,
    snapshotVersion: WIS_HALL_OF_FAME_SNAPSHOT_VERSION,
    rankingMetric: "cumulativeEarned",
    primaryGradeKey: WIS_HALL_OF_FAME_GRADE_KEY,
    gradeTop3ByGrade,
    classTop3ByClassKey,
    gradeLeaderboardByGrade,
    classLeaderboardByClassKey,
    gradeLeaderboardMetaByGrade,
    classLeaderboardMetaByClassKey,
    leaderboardPolicy,
  };

  return {
    ...snapshot,
    snapshotKey: buildWisHallOfFameSnapshotKey(year, semester, snapshot),
    updatedAt: FieldValue.serverTimestamp(),
    updatedAtMs,
    sourceUpdatedAt: FieldValue.serverTimestamp(),
    sourceUpdatedAtMs: updatedAtMs,
  };
};

const refreshWisHallOfFame = async (year, semester, options = {}) => {
  const payload = await buildWisHallOfFamePayload(year, semester);
  await runHallOfFameRefreshStage(
    "snapshot_write",
    () => db.doc(getWisHallOfFamePath(year, semester)).set(payload),
    "Failed to write the public hall of fame snapshot.",
  );
  return {
    ensured: true,
    snapshotKey: payload.snapshotKey,
    snapshotVersion: WIS_HALL_OF_FAME_SNAPSHOT_VERSION,
    source: String(options.source || "").trim() || undefined,
  };
};

const refreshWisHallOfFameOrThrowHttps = async (
  year,
  semester,
  options = {},
) => {
  try {
    return await refreshWisHallOfFame(year, semester, options);
  } catch (error) {
    const failure = normalizeHallOfFameRefreshError(error);
    console.error("Failed to refresh wis hall of fame snapshot:", {
      year,
      semester,
      source: String(options.source || "").trim() || "unknown",
      stage: failure.stage || "unknown",
      message: failure.message,
      cause: failure.cause || null,
    });
    throw new HttpsError(
      "internal",
      "Failed to refresh wis hall of fame snapshot.",
      {
        stage: failure.stage || "unknown",
        detail: String(failure.message || "").trim(),
        source: String(options.source || "").trim() || "unknown",
        year,
        semester,
      },
    );
  }
};

const markWisHallOfFameDirty = async (year, semester) => {
  const sourceUpdatedAtMs = Date.now();
  await db.doc(getWisHallOfFamePath(year, semester)).set(
    {
      sourceUpdatedAt: FieldValue.serverTimestamp(),
      sourceUpdatedAtMs,
    },
    { merge: true },
  );
  return sourceUpdatedAtMs;
};

const hasWisHallOfFameSnapshotRankingData = (data) =>
  Object.keys(data?.gradeTop3ByGrade || {}).length > 0 ||
  Object.keys(data?.classTop3ByClassKey || {}).length > 0 ||
  Object.keys(data?.gradeLeaderboardByGrade || {}).length > 0 ||
  Object.keys(data?.classLeaderboardByClassKey || {}).length > 0;

const hasWisHallOfFameSnapshotLeaderboardData = (data) =>
  Object.keys(data?.gradeLeaderboardByGrade || {}).length > 0 ||
  Object.keys(data?.classLeaderboardByClassKey || {}).length > 0;

const hasWisHallOfFameSnapshotLeaderboardMeta = (data) =>
  Object.keys(data?.gradeLeaderboardMetaByGrade || {}).length > 0 ||
  Object.keys(data?.classLeaderboardMetaByClassKey || {}).length > 0;

const hasCompleteHallOfFameLeaderboardEntries = (leaderboardMap, metaMap) =>
  Object.entries(metaMap || {}).every(([key, meta]) => {
    const expectedVisibleCount = Math.max(0, Number(meta?.visibleCount || 0));
    const totalCandidates = Math.max(0, Number(meta?.totalCandidates || 0));
    const actualVisibleCount = Array.isArray(leaderboardMap?.[key])
      ? leaderboardMap[key].length
      : 0;
    if (expectedVisibleCount > 0 && actualVisibleCount < expectedVisibleCount) {
      return false;
    }
    if (totalCandidates > 3 && actualVisibleCount <= 3) {
      return false;
    }
    return true;
  });

const hasCompleteHallOfFameLeaderboardScopes = (
  podiumMap,
  leaderboardMap,
  metaMap,
) => {
  const scopeKeys = new Set([
    ...Object.keys(podiumMap || {}),
    ...Object.keys(leaderboardMap || {}),
    ...Object.keys(metaMap || {}),
  ]);

  return Array.from(scopeKeys).every((key) => {
    const podiumEntries = podiumMap?.[key] || [];
    const leaderboardEntries = leaderboardMap?.[key] || [];
    const scopeMeta = metaMap?.[key] || null;
    const hasPodiumEntries = podiumEntries.length > 0;
    const hasLeaderboardEntries = leaderboardEntries.length > 0;

    if ((hasPodiumEntries || hasLeaderboardEntries) && !scopeMeta) {
      return false;
    }
    if (hasPodiumEntries && !hasLeaderboardEntries) {
      return false;
    }
    if (!scopeMeta) {
      return true;
    }
    return (
      leaderboardEntries.length >=
      Math.max(0, Number(scopeMeta.visibleCount || 0))
    );
  });
};

const isWisHallOfFameSnapshotStale = (data) => {
  if (!data) return true;
  if (Number(data.snapshotVersion || 0) !== WIS_HALL_OF_FAME_SNAPSHOT_VERSION) {
    return true;
  }
  if (
    hasWisHallOfFameSnapshotRankingData(data) &&
    (!hasWisHallOfFameSnapshotLeaderboardData(data) ||
      !hasWisHallOfFameSnapshotLeaderboardMeta(data) ||
      !hasCompleteHallOfFameLeaderboardEntries(
        data?.gradeLeaderboardByGrade,
        data?.gradeLeaderboardMetaByGrade,
      ) ||
      !hasCompleteHallOfFameLeaderboardEntries(
        data?.classLeaderboardByClassKey,
        data?.classLeaderboardMetaByClassKey,
      ) ||
      !hasCompleteHallOfFameLeaderboardScopes(
        data?.gradeTop3ByGrade,
        data?.gradeLeaderboardByGrade,
        data?.gradeLeaderboardMetaByGrade,
      ) ||
      !hasCompleteHallOfFameLeaderboardScopes(
        data?.classTop3ByClassKey,
        data?.classLeaderboardByClassKey,
        data?.classLeaderboardMetaByClassKey,
      ))
  ) {
    return true;
  }
  const updatedAtMs =
    Number(data.updatedAtMs || 0) > 0
      ? Number(data.updatedAtMs || 0)
      : typeof data.updatedAt?.toMillis === "function"
        ? data.updatedAt.toMillis()
        : Number(data.updatedAt?.seconds || 0) * 1000;
  if (!updatedAtMs) return true;
  const sourceUpdatedAtMs =
    Number(data.sourceUpdatedAtMs || 0) > 0
      ? Number(data.sourceUpdatedAtMs || 0)
      : typeof data.sourceUpdatedAt?.toMillis === "function"
        ? data.sourceUpdatedAt.toMillis()
        : Number(data.sourceUpdatedAt?.seconds || 0) * 1000;
  if (sourceUpdatedAtMs > updatedAtMs) return true;
  return Date.now() - updatedAtMs > WIS_HALL_OF_FAME_STALE_MS;
};

const markWisHallOfFameDirtySafely = async (year, semester) => {
  try {
    await markWisHallOfFameDirty(year, semester);
  } catch (error) {
    console.error("Failed to mark wis hall of fame snapshot dirty:", error);
  }
};

const buildActivityTransactionId = (uid, type, sourceId) =>
  `activity_${sanitizeKeyPart(uid)}_${type}_${sanitizeKeyPart(sourceId)}`;

const buildPurchaseRequestId = (uid, requestKey) => {
  const digest = crypto
    .createHash("sha256")
    .update(`${uid}:${requestKey}`)
    .digest("hex")
    .slice(0, 24);
  return `order_${sanitizeKeyPart(uid)}_${digest}`;
};

const buildHistoryClassroomExemptionRequestId = (
  year,
  semester,
  uid,
  assignmentId,
  exemptionId,
) => {
  const digest = crypto
    .createHash("sha256")
    .update(`${year}:${semester}:${uid}:${assignmentId}:${exemptionId}`)
    .digest("hex")
    .slice(0, 24);
  return `hce_req_${sanitizeKeyPart(uid)}_${digest}`;
};

const buildHistoryClassroomExemptionResultId = (requestId) =>
  `hce_result_${sanitizeKeyPart(requestId)}`;

const buildOrderReviewTransactionId = (orderId, nextStatus) => {
  if (nextStatus === "rejected" || nextStatus === "cancelled") {
    return `purchase_cancel_${sanitizeKeyPart(orderId)}_${nextStatus}`;
  }
  return `purchase_confirm_${sanitizeKeyPart(orderId)}_${nextStatus}`;
};

const getKstDateKey = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const getAttendanceSourceId = () => `attendance-${getKstDateKey()}`;
const getAttendanceMonthKey = () => getKstDateKey().slice(0, 7);
const getDaysInMonthFromMonthKey = (monthKey) => {
  const [year, month] = String(monthKey || "")
    .split("-")
    .map((value) => Number(value));
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    month < 1 ||
    month > 12
  ) {
    return 0;
  }
  return new Date(year, month, 0).getDate();
};
const isLastDayOfMonth = () => {
  const today = getKstDateKey();
  const monthKey = today.slice(0, 7);
  const day = Number(today.slice(8, 10));
  return day === getDaysInMonthFromMonthKey(monthKey);
};

const getAuthEmail = (request) =>
  String(request.auth?.token?.email || "")
    .trim()
    .toLowerCase();

const assertAuth = (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Authentication is required.");
  }
  return request.auth.uid;
};

const assertAllowedWestoryUser = async (request, options = {}) => {
  const uid = assertAuth(request);
  const email = getAuthEmail(request);
  if (!email || (!SCHOOL_EMAIL_PATTERN.test(email) && email !== ADMIN_EMAIL)) {
    throw new HttpsError(
      "permission-denied",
      "This account cannot use Westory point functions.",
    );
  }
  await sessionAuthority.assertActiveApplicationSession(request, options);
  return { uid, email };
};

const getHeaderText = (headers, name) => {
  const value = headers?.[name];
  if (Array.isArray(value)) return String(value[0] || "").trim();
  return String(value || "").trim();
};

const normalizePrintIpCandidate = (value) => {
  let candidate = String(value || "").trim();
  if (!candidate) return "";
  candidate = candidate.split(",")[0].trim();
  candidate = candidate.replace(/^"|"$/g, "").replace(/^::ffff:/i, "");
  if (candidate.startsWith("[")) {
    const closingIndex = candidate.indexOf("]");
    if (closingIndex > 0) {
      candidate = candidate.slice(1, closingIndex);
    }
  }
  const ipv4WithPort = candidate.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/);
  if (ipv4WithPort) return ipv4WithPort[1];
  return candidate;
};

const extractPrintClientIp = (request) => {
  const headers = request.rawRequest?.headers || {};
  const candidates = [
    request.rawRequest?.ip,
    request.rawRequest?.socket?.remoteAddress,
    getHeaderText(headers, "fastly-client-ip"),
    getHeaderText(headers, "x-appengine-user-ip"),
    getHeaderText(headers, "x-real-ip"),
    getHeaderText(headers, "x-forwarded-for"),
  ];
  for (const candidate of candidates) {
    const normalized = normalizePrintIpCandidate(candidate);
    if (normalized) return normalized;
  }
  return "";
};

const maskPrintClientIp = (ip) => {
  const normalized = normalizePrintIpCandidate(ip);
  const ipv4Parts = normalized.split(".");
  if (
    ipv4Parts.length === 4 &&
    ipv4Parts.every(
      (part) =>
        /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255,
    )
  ) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.***.***`;
  }

  const ipv6Parts = normalized.split(":").filter(Boolean);
  if (ipv6Parts.length >= 2 && /^[0-9a-f]+$/i.test(ipv6Parts.join(""))) {
    return `${ipv6Parts[0]}:****:****:${ipv6Parts[ipv6Parts.length - 1]}`;
  }

  return "***.***.***.***";
};

exports.getPrintClientInfo = onCall({ region: REGION }, async (request) => {
  await assertAllowedWestoryUser(request);
  return {
    maskedIp: maskPrintClientIp(extractPrintClientIp(request)),
  };
});

const assertYearSemester = (data) => {
  const year = String(data?.year || "").trim();
  const semester = String(data?.semester || "").trim();
  if (!year || !semester) {
    throw new HttpsError("invalid-argument", "Year and semester are required.");
  }
  return { year, semester };
};

const getCurrentConfiguredYearSemester = async () => {
  const configSnap = await db.doc("site_settings/config").get();
  if (!configSnap.exists) return null;
  const data = configSnap.data() || {};
  const year = String(data.year || "").trim();
  const semester = String(data.semester || "").trim();
  if (!year || !semester) return null;
  return { year, semester };
};

const getOptionalYearSemester = (data) => {
  const year = String(data?.year || "").trim();
  const semester = String(data?.semester || "").trim();
  if (!year || !semester) return null;
  return { year, semester };
};

const resolveHallOfFameTargetYearSemester = async (data, options = {}) => {
  const providedYearSemester = getOptionalYearSemester(data);
  const preferConfiguredCurrent = options.preferConfiguredCurrent === true;
  const configuredYearSemester =
    preferConfiguredCurrent || !providedYearSemester
      ? await getCurrentConfiguredYearSemester()
      : null;

  if (preferConfiguredCurrent && configuredYearSemester) {
    if (
      providedYearSemester &&
      (providedYearSemester.year !== configuredYearSemester.year ||
        providedYearSemester.semester !== configuredYearSemester.semester)
    ) {
      console.warn(
        "Hall of fame refresh request semester differed from current configured semester. Using configured semester instead.",
        {
          requested: providedYearSemester,
          configured: configuredYearSemester,
          source: String(options.source || "").trim() || "unknown",
        },
      );
    }
    return configuredYearSemester;
  }

  if (providedYearSemester) {
    return providedYearSemester;
  }

  if (configuredYearSemester) {
    return configuredYearSemester;
  }

  if (options.allowMissing === true) {
    return null;
  }

  throw new HttpsError(
    "failed-precondition",
    "Current year/semester is not configured.",
    { stage: "current_semester" },
  );
};

const getUserProfile = async (uid) => {
  const userRef = db.doc(`users/${uid}`);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    throw new HttpsError("failed-precondition", "User profile is missing.");
  }
  return {
    ref: userRef,
    profile: userSnap.data() || {},
  };
};

const hasStaffPermission = (profile, permission) =>
  profile.teacherPortalEnabled === true &&
  Array.isArray(profile.staffPermissions) &&
  profile.staffPermissions.includes(permission);

const assertPointManager = async (request, options = {}) => {
  const { uid, email } = await assertAllowedWestoryUser(request, options);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (!hasStaffPermission(profile, "point_manage")) {
    throw new HttpsError(
      "permission-denied",
      "point_manage permission is required.",
    );
  }
  return { uid, email, profile };
};

const assertHallOfFameManager = async (request, options = {}) => {
  const { uid, email } = await assertAllowedWestoryUser(request, options);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (
    profile?.role !== "teacher" &&
    !hasStaffPermission(profile, "point_manage")
  ) {
    throw new HttpsError(
      "permission-denied",
      "teacher, admin, or point_manage permission is required.",
    );
  }
  return { uid, email, profile };
};

const normalizeSchoolToken = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const digits = raw.match(/\d+/)?.[0];
  return digits || raw;
};

const buildQuizClassId = (grade, className) => {
  const normalizedGrade = normalizeSchoolToken(grade);
  const normalizedClass = normalizeSchoolToken(className);
  if (!normalizedGrade || !normalizedClass) return "";
  return `${normalizedGrade}-${normalizedClass}`;
};

const assertQuizManager = async (request, options = {}) => {
  const { uid, email } = await assertAllowedWestoryUser(request, options);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (String(profile?.role || "").trim() !== "teacher") {
    throw new HttpsError(
      "permission-denied",
      "teacher or admin permission is required.",
    );
  }
  return { uid, email, profile };
};

const assertPerformanceScoreManager = async (request, options = {}) => {
  const { uid, email } = await assertAllowedWestoryUser(request, options);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (String(profile?.role || "").trim() !== "teacher") {
    throw new HttpsError(
      "permission-denied",
      "teacher permission is required.",
    );
  }
  return { uid, email, profile };
};

const assertStudentDataManager = async (request, options = {}) => {
  const { uid, email } = await assertAllowedWestoryUser(request, options);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (String(profile?.role || "").trim() !== "teacher") {
    throw new HttpsError(
      "permission-denied",
      "teacher or admin permission is required.",
    );
  }
  return { uid, email, profile };
};

const assertNotificationManager = async (request) => {
  const { uid, email } = await assertAllowedWestoryUser(request);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (
    String(profile?.role || "").trim() !== "teacher" &&
    !hasStaffPermission(profile, "lesson_read") &&
    !hasStaffPermission(profile, "quiz_read") &&
    !hasStaffPermission(profile, "point_manage")
  ) {
    throw new HttpsError(
      "permission-denied",
      "teacher or staff permission is required.",
    );
  }
  return { uid, email, profile };
};

const uniqueNonEmptyStrings = (values, maxCount = 200) =>
  Array.from(
    new Set(
      (Array.isArray(values) ? values : [])
        .map((value) => String(value || "").trim())
        .filter(Boolean),
    ),
  ).slice(0, maxCount);

const runInChunks = async (items, chunkSize, handler) => {
  for (let index = 0; index < items.length; index += chunkSize) {
    const chunk = items.slice(index, index + chunkSize);
    await Promise.all(chunk.map(handler));
  }
};

const createUserNotificationWithPreparedInput = async (
  year,
  semester,
  recipientUid,
  input,
) => {
  const uid = String(recipientUid || "").trim();
  if (!uid) return { created: false, recipientUid: uid };

  const type = input.type;
  const entityType = sanitizeNotificationText(input.entityType, 80);
  const entityId = sanitizeNotificationText(input.entityId, 160);
  const dedupeKey = sanitizeNotificationText(
    input.dedupeKey ||
      `${type}:${entityType}:${entityId}:${uid}:${input.title}`,
    240,
  );
  const notificationId = buildNotificationId(dedupeKey);
  const inboxRef = db.doc(getNotificationInboxPath(year, semester, uid));
  const itemRef = db.doc(
    `${getNotificationItemsPath(year, semester, uid)}/${notificationId}`,
  );

  return db.runTransaction(async (transaction) => {
    const existing = await transaction.get(itemRef);
    if (existing.exists) {
      return { created: false, recipientUid: uid, notificationId };
    }

    const payload = {
      type,
      title: sanitizeNotificationText(input.title, 80, "알림"),
      body: sanitizeNotificationText(input.body, 500),
      targetUrl: sanitizeNotificationText(input.targetUrl, 240),
      entityType,
      entityId,
      actorUid: sanitizeNotificationText(input.actorUid, 160),
      recipientUid: uid,
      priority: input.priority === "high" ? "high" : "normal",
      dedupeKey,
      readAt: null,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: getNotificationExpiryTimestamp(),
    };

    transaction.set(
      inboxRef,
      {
        uid,
        unreadCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    transaction.set(itemRef, payload);
    return { created: true, recipientUid: uid, notificationId };
  });
};

const createUserNotification = async (year, semester, recipientUid, input) => {
  const preparedInput = await prepareNotificationInput(year, semester, input);
  if (preparedInput.skipped) {
    return {
      created: false,
      skipped: true,
      recipientUid: String(recipientUid || "").trim(),
      reason: preparedInput.reason,
    };
  }
  return createUserNotificationWithPreparedInput(
    year,
    semester,
    recipientUid,
    preparedInput,
  );
};

const createBroadcastNotification = async (year, semester, input) => {
  const preparedInput = await prepareNotificationInput(
    year,
    semester,
    input,
    "students",
  );
  if (preparedInput.skipped) {
    return { created: false, skipped: true, reason: preparedInput.reason };
  }

  const type = preparedInput.type;
  const entityType = sanitizeNotificationText(input.entityType, 80);
  const entityId = sanitizeNotificationText(input.entityId, 160);
  const dedupeKey = sanitizeNotificationText(
    preparedInput.dedupeKey ||
      `${type}:${entityType}:${entityId}:${preparedInput.title}`,
    240,
  );
  const notificationId = buildNotificationId(`broadcast:${dedupeKey}`);
  const itemRef = db.doc(
    `${getBroadcastNotificationsPath(year, semester)}/${notificationId}`,
  );

  return db.runTransaction(async (transaction) => {
    const existing = await transaction.get(itemRef);
    if (existing.exists) {
      return { created: false, notificationId };
    }

    transaction.set(itemRef, {
      type,
      title: sanitizeNotificationText(preparedInput.title, 80, "알림"),
      body: sanitizeNotificationText(preparedInput.body, 500),
      targetUrl: sanitizeNotificationText(preparedInput.targetUrl, 240),
      entityType,
      entityId,
      actorUid: sanitizeNotificationText(preparedInput.actorUid, 160),
      recipientUid: "",
      audience: "all_students",
      priority: preparedInput.priority === "high" ? "high" : "normal",
      dedupeKey,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: getNotificationExpiryTimestamp(),
    });
    return { created: true, notificationId };
  });
};

const createUserNotifications = async (
  year,
  semester,
  recipientUids,
  input,
) => {
  const targets = uniqueNonEmptyStrings(recipientUids, 500);
  const preparedInput = await prepareNotificationInput(year, semester, input);
  if (preparedInput.skipped) {
    return targets.map((recipientUid) => ({
      created: false,
      skipped: true,
      recipientUid,
      reason: preparedInput.reason,
    }));
  }
  const results = [];
  await runInChunks(targets, 20, async (recipientUid) => {
    results.push(
      await createUserNotificationWithPreparedInput(
        year,
        semester,
        recipientUid,
        preparedInput,
      ),
    );
  });
  return results;
};

const deliverDictionaryNotifications = dictionaryNotifications.createDictionaryNotificationDelivery({
  db, deliver: createUserNotification, deleteField: () => FieldValue.delete(),
});
exports.deliverDictionaryNotification = onDocumentCreated({ region: REGION, document: `${dictionaryNotifications.COLLECTION}/{eventId}`, timeoutSeconds: 120, retry: true }, (event) =>
  event.data ? deliverDictionaryNotifications([event.data.ref.path]) : undefined);
exports.retryDictionaryNotifications = onSchedule({ region: REGION, schedule: "every 5 minutes", timeZone: "Asia/Seoul", timeoutSeconds: 300 }, () => deliverDictionaryNotifications());

const getAdminRecipientUids = async () => {
  const snap = await db
    .collection("users")
    .where("email", "==", ADMIN_EMAIL)
    .get();
  return snap.docs.map((docSnap) => docSnap.id);
};

const resolvePointManagerRecipientUids = async () => {
  const [adminUids, managerSnap] = await Promise.all([
    getAdminRecipientUids(),
    db
      .collection("users")
      .where("staffPermissions", "array-contains", "point_manage")
      .get(),
  ]);
  return uniqueNonEmptyStrings([
    ...adminUids,
    ...managerSnap.docs.map((docSnap) => docSnap.id),
  ]);
};

const resolveTeacherNotificationRecipientUids = async () => {
  const [adminUids, teacherSnap, quizStaffSnap] = await Promise.all([
    getAdminRecipientUids(),
    db.collection("users").where("role", "==", "teacher").get(),
    db
      .collection("users")
      .where("staffPermissions", "array-contains", "quiz_read")
      .get(),
  ]);
  return uniqueNonEmptyStrings([
    ...adminUids,
    ...teacherSnap.docs.map((docSnap) => docSnap.id),
    ...quizStaffSnap.docs.map((docSnap) => docSnap.id),
  ]);
};

const resolvePerformanceScoreNotificationRecipientUids = async (
  preferredTeacherUids = [],
) => {
  const adminUids = await getAdminRecipientUids();
  const preferredUids = uniqueNonEmptyStrings(preferredTeacherUids, 50);
  if (preferredUids.length > 0) {
    const preferredSnaps = await Promise.all(
      preferredUids.map((uid) =>
        db
          .doc(`users/${uid}`)
          .get()
          .catch(() => null),
      ),
    );
    const verifiedTeacherUids = preferredSnaps
      .filter(
        (snap) =>
          snap?.exists && String(snap.data()?.role || "").trim() === "teacher",
      )
      .map((snap) => snap.id);
    if (verifiedTeacherUids.length > 0) {
      return uniqueNonEmptyStrings([...adminUids, ...verifiedTeacherUids]);
    }
  }

  const teacherSnap = await db
    .collection("users")
    .where("role", "==", "teacher")
    .get();
  return uniqueNonEmptyStrings([
    ...adminUids,
    ...teacherSnap.docs.map((docSnap) => docSnap.id),
  ]);
};

const hasCompletePerformanceScoreSignatureData = (data) =>
  typeof data?.signatureImage === "string" &&
  data.signatureImage.trim().length > 0 &&
  typeof data?.signatureName === "string" &&
  data.signatureName.trim().length > 0;

const normalizePerformanceScoreKind = (value) =>
  String(value || "").trim() === WRITTEN_EXAM_SCORE_KIND
    ? WRITTEN_EXAM_SCORE_KIND
    : PERFORMANCE_SCORE_KIND;

const getPerformanceScoreKindLabel = (scoreKind) =>
  normalizePerformanceScoreKind(scoreKind) === WRITTEN_EXAM_SCORE_KIND
    ? "정기시험"
    : "수행평가";

const loadStudentPerformanceScoreForNotification = async (
  uid,
  year,
  semester,
  scoreId,
  options = {},
) => {
  const scoreRef = db.doc(
    `users/${uid}/${PERFORMANCE_SCORE_USER_COLLECTION}/${scoreId}`,
  );
  const scoreSnap = await scoreRef.get();
  if (!scoreSnap.exists) {
    throw new HttpsError("not-found", "Performance score does not exist.");
  }

  const scoreData = scoreSnap.data() || {};
  if (String(scoreData.uid || "").trim() !== uid) {
    throw new HttpsError(
      "permission-denied",
      "Performance score belongs to another user.",
    );
  }
  if (String(scoreData.rosterId || "").trim() !== scoreId) {
    throw new HttpsError(
      "invalid-argument",
      "Performance score id does not match roster id.",
    );
  }
  if (
    String(scoreData.academicYear || "").trim() !== year ||
    String(scoreData.semester || "").trim() !== semester
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Performance score is outside the requested semester.",
    );
  }
  if (
    options.scoreKind &&
    normalizePerformanceScoreKind(scoreData.scoreKind) !==
      normalizePerformanceScoreKind(options.scoreKind)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Performance score kind does not match this request.",
    );
  }
  if (
    !options.allowConfirmed &&
    hasCompletePerformanceScoreSignatureData(scoreData)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Performance score is already confirmed.",
    );
  }

  const confirmationSnap = await db
    .doc(
      `users/${uid}/${PERFORMANCE_SCORE_USER_COLLECTION}/${scoreId}/${PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION}/${uid}`,
    )
    .get();
  if (
    !options.allowConfirmed &&
    confirmationSnap.exists &&
    hasCompletePerformanceScoreSignatureData(confirmationSnap.data() || {})
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Performance score confirmation already exists.",
    );
  }

  return { id: scoreSnap.id, data: scoreData };
};

const getPerformanceScoreObjectionPath = (year, semester, objectionId) =>
  `${getSemesterRoot(year, semester)}/${PERFORMANCE_SCORE_OBJECTIONS_COLLECTION}/${objectionId}`;

const buildPerformanceScoreObjectionId = (year, semester, uid, scoreId) => {
  const hash = crypto
    .createHash("sha1")
    .update(`${year}:${semester}:${uid}:${scoreId}`)
    .digest("hex")
    .slice(0, 32);
  return `pso_${hash}`;
};

const getPerformanceScoreAnswerSheetRequestPath = (year, semester, requestId) =>
  `${getSemesterRoot(year, semester)}/${PERFORMANCE_SCORE_ANSWER_SHEET_REQUESTS_COLLECTION}/${requestId}`;

const buildPerformanceScoreAnswerSheetRequestId = (
  year,
  semester,
  uid,
  scoreId,
) => {
  const hash = crypto
    .createHash("sha1")
    .update(`${year}:${semester}:${uid}:${scoreId}:answer_sheet`)
    .digest("hex")
    .slice(0, 32);
  return `psa_${hash}`;
};

const toNullablePerformanceScoreNumber = (value) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Number(numericValue.toFixed(2)) : null;
};

const formatPerformanceScoreLabel = (score, maxScore) => {
  const safeScore = toNullablePerformanceScoreNumber(score);
  const safeMaxScore = toNullablePerformanceScoreNumber(maxScore);
  if (safeScore === null && safeMaxScore === null) return "";
  if (safeMaxScore === null || safeMaxScore <= 0) return `${safeScore ?? 0}점`;
  return `${safeScore ?? 0} / ${safeMaxScore}점`;
};

const buildPerformanceScoreObjectionItems = (items) =>
  (Array.isArray(items) ? items : []).slice(0, 20).map((item, index) => ({
    name: sanitizeNotificationText(item?.name, 120, `평가요소 ${index + 1}`),
    shortName: sanitizeNotificationText(item?.shortName, 60),
    score: toNullablePerformanceScoreNumber(item?.score),
    maxScore: toNullablePerformanceScoreNumber(item?.maxScore),
    scoreEntered: item?.scoreEntered === false ? false : true,
  }));

const savePerformanceScoreObjections = async (year, semester, input) => {
  const actorUid = sanitizeNotificationText(input.actorUid, 160);
  const objectionReason = sanitizeNotificationText(input.reason, 300);
  const targetDetails = sanitizeNotificationText(input.targetDetails, 240);
  const profile = input.profile || {};
  const records = Array.isArray(input.records) ? input.records : [];
  if (!actorUid || !objectionReason || records.length === 0) {
    return { objectionIds: [], scoreIds: [], skippedProcessedCount: 0 };
  }

  const refs = records.map((record) => {
    const scoreId = sanitizeNotificationText(record?.id, 160);
    const objectionId = buildPerformanceScoreObjectionId(
      year,
      semester,
      actorUid,
      scoreId,
    );
    return {
      objectionId,
      scoreId,
      record,
      ref: db.doc(
        getPerformanceScoreObjectionPath(year, semester, objectionId),
      ),
    };
  });
  const existingSnaps = await Promise.all(refs.map((item) => item.ref.get()));
  const batch = db.batch();
  const savedItems = [];
  let skippedProcessedCount = 0;

  refs.forEach((item, index) => {
    const data = item.record?.data || {};
    const existing = existingSnaps[index];
    const existingStatus = sanitizeNotificationText(
      existing.data()?.status,
      40,
    );
    if (existing.exists && existingStatus && existingStatus !== "pending") {
      skippedProcessedCount += 1;
      return;
    }
    const studentName = sanitizeNotificationText(
      profile.studentName ||
        profile.name ||
        profile.displayName ||
        data.studentName,
      40,
      "학생",
    );
    const grade = sanitizeNotificationText(
      profile.studentGrade || profile.grade || data.grade,
      12,
    );
    const className = sanitizeNotificationText(
      profile.studentClass || profile.class || data.class,
      12,
    );
    const number = sanitizeNotificationText(
      profile.studentNumber || profile.number || data.number,
      12,
    );
    const totalScore = toNullablePerformanceScoreNumber(data.totalScore);
    const totalMaxScore = toNullablePerformanceScoreNumber(data.totalMaxScore);
    const scoreKind = normalizePerformanceScoreKind(data.scoreKind);
    const scoreKindLabel = getPerformanceScoreKindLabel(scoreKind);
    const payload = {
      scoreKind,
      uid: actorUid,
      studentName,
      grade,
      class: className,
      number,
      scoreId: sanitizeNotificationText(item.record?.id, 160),
      rosterId: sanitizeNotificationText(data.rosterId || item.record?.id, 160),
      scoreTitle: sanitizeNotificationText(data.title, 120, scoreKindLabel),
      subject: sanitizeNotificationText(data.subject, 80),
      assessmentOrder: Number.isFinite(Number(data.assessmentOrder))
        ? Number(data.assessmentOrder)
        : null,
      academicYear: year,
      semester,
      totalScore,
      totalMaxScore,
      scoreLabel: formatPerformanceScoreLabel(totalScore, totalMaxScore),
      targetDetails,
      items: buildPerformanceScoreObjectionItems(data.items),
      reason: objectionReason,
      status: "pending",
      reviewedAt: null,
      reviewedBy: "",
      reviewedByName: "",
      reviewMemo: "",
      changedTotalScore: null,
      changedScoreLabel: "",
      uploadedBy: sanitizeNotificationText(data.uploadedBy, 160),
      uploadedByEmail: sanitizeNotificationText(data.uploadedByEmail, 160),
      updatedAt: FieldValue.serverTimestamp(),
      requestedAt: FieldValue.serverTimestamp(),
    };
    if (!existing.exists) {
      payload.createdAt = FieldValue.serverTimestamp();
    }
    batch.set(item.ref, payload, { merge: true });
    savedItems.push(item);
  });

  if (savedItems.length > 0) {
    await batch.commit();
  }
  return {
    objectionIds: savedItems.map((item) => item.objectionId),
    scoreIds: savedItems.map((item) => item.scoreId).filter(Boolean),
    skippedProcessedCount,
  };
};

const createPerformanceScoreObjectionRequestedNotifications = async (
  year,
  semester,
  input,
) => {
  const actorUid = sanitizeNotificationText(input.actorUid, 160);
  const scoreIds = uniqueNonEmptyStrings(input.scoreIds, 20);
  const sortedScoreIds = [...scoreIds].sort();
  const objectionReason = sanitizeNotificationText(input.reason, 300);
  const targetDetails = sanitizeNotificationText(input.targetDetails, 240);
  if (!actorUid || scoreIds.length === 0) return [];

  const profile = input.profile || {};
  const records = Array.isArray(input.records) ? input.records : [];
  const firstRecord = records[0]?.data || {};
  const scoreKind = normalizePerformanceScoreKind(firstRecord.scoreKind);
  const scoreKindLabel = getPerformanceScoreKindLabel(scoreKind);
  const studentName = sanitizeNotificationText(
    profile.name || firstRecord.studentName,
    40,
    "학생",
  );
  const grade = sanitizeNotificationText(
    profile.grade || firstRecord.grade,
    12,
  );
  const className = sanitizeNotificationText(
    profile.class || firstRecord.class,
    12,
  );
  const number = sanitizeNotificationText(
    profile.number || firstRecord.number,
    12,
  );
  const scoreTitles = uniqueNonEmptyStrings(
    records.map((record) =>
      sanitizeNotificationText(record?.data?.title, 80, scoreKindLabel),
    ),
    20,
  );
  const titleLabel =
    scoreTitles.length > 1
      ? `${scoreTitles[0]} 외 ${scoreTitles.length - 1}건`
      : scoreTitles[0] || scoreKindLabel;
  const studentScopeLabel = [
    grade && `${grade}학년`,
    className && `${className}반`,
    number && `${number}번`,
  ]
    .filter(Boolean)
    .join(" ");
  const objectionHash = crypto
    .createHash("sha1")
    .update(`${year}:${semester}:${actorUid}:${sortedScoreIds.join("|")}`)
    .digest("hex");
  const recipients = await resolvePerformanceScoreNotificationRecipientUids(
    records.map((record) => record?.data?.uploadedBy),
  );

  return createUserNotifications(year, semester, recipients, {
    type: "performance_score_objection_requested",
    title: `${scoreKindLabel} 점수 이의 제기`,
    body: `${studentName} 학생이 ${titleLabel} 점수에 이의를 제기했습니다.${targetDetails ? ` 대상: ${targetDetails}.` : ""} 사유: ${objectionReason}`,
    targetUrl:
      scoreKind === WRITTEN_EXAM_SCORE_KIND
        ? "/teacher/exam?tab=written-essay&panel=objections"
        : "/teacher/exam?tab=performance",
    entityType: "performance_score_objection",
    entityId: objectionHash,
    actorUid,
    priority: "high",
    dedupeKey: `performance_score_objection_requested:${year}:${semester}:${actorUid}:${sortedScoreIds.join("|")}`,
    templateValues: {
      studentName,
      studentScope: studentScopeLabel,
      scoreTitle: titleLabel,
      scoreCount: scoreIds.length,
      reason: objectionReason,
      targetDetails,
      scoreKind,
    },
  });
};

const createPerformanceScoreObjectionReviewedNotification = async (
  year,
  semester,
  input,
) => {
  const objectionId = sanitizeNotificationText(input.objectionId, 160);
  const recipientUid = sanitizeNotificationText(input.recipientUid, 160);
  if (!objectionId || !recipientUid) return { created: false, recipientUid };

  const accepted = input.status === "accepted";
  const scoreKind = normalizePerformanceScoreKind(input.scoreKind);
  const scoreKindLabel = getPerformanceScoreKindLabel(scoreKind);
  const scoreTitle = sanitizeNotificationText(
    input.scoreTitle,
    120,
    scoreKindLabel,
  );
  const reviewMemo = sanitizeNotificationText(input.reviewMemo, 240);
  const changedScoreLabel = sanitizeNotificationText(
    input.changedScoreLabel,
    80,
  );
  const statusLabel = accepted ? "수용" : "반려";
  const scoreMessage =
    accepted && changedScoreLabel ? ` 변경 후 점수: ${changedScoreLabel}` : "";
  const memoMessage = reviewMemo ? ` 처리 메모: ${reviewMemo}` : "";

  return createUserNotification(year, semester, recipientUid, {
    type: "performance_score_objection_reviewed",
    title: `${scoreKindLabel} 이의 제기 처리`,
    body: `${scoreTitle} 이의 제기가 ${statusLabel}되었습니다.${scoreMessage}${memoMessage}`,
    targetUrl:
      scoreKind === WRITTEN_EXAM_SCORE_KIND
        ? "/student/score/written-exam"
        : "/student/score/performance",
    entityType: "performance_score_objection",
    entityId: objectionId,
    actorUid: input.actorUid,
    priority: accepted ? "normal" : "high",
    dedupeKey: `performance_score_objection_reviewed:${year}:${semester}:${objectionId}:${input.status}:${changedScoreLabel}:${reviewMemo}`,
    templateValues: {
      scoreTitle,
      statusLabel,
      changedScoreLabel,
      reviewMemo,
    },
  });
};

const createHistoryClassroomPassedNotifications = async (
  year,
  semester,
  input,
) => {
  const resultId = sanitizeNotificationText(input.resultId, 160);
  if (!resultId) return [];

  const studentName = sanitizeNotificationText(input.studentName, 40, "학생");
  const assignmentTitle = sanitizeNotificationText(
    input.assignmentTitle,
    80,
    "역사교실",
  );
  const percent = Math.max(0, Math.min(100, Number(input.percent || 0)));
  const recipients = await resolveTeacherNotificationRecipientUids();

  return createUserNotifications(year, semester, recipients, {
    type: "history_classroom_passed",
    title: "역사교실 통과 알림",
    body: `${studentName} 학생이 ${assignmentTitle}을(를) ${percent}%로 통과했습니다.`,
    targetUrl: "/teacher/quiz/history-classroom",
    entityType: "history_classroom_result",
    entityId: resultId,
    actorUid: input.actorUid,
    priority: "normal",
    dedupeKey: `history_classroom_passed:${year}:${semester}:${resultId}`,
    templateValues: {
      studentName,
      assignmentTitle,
      percent,
    },
  });
};

const loadHistoryClassroomResultForNotification = async (
  year,
  semester,
  resultId,
) => {
  const safeResultId = sanitizeNotificationText(resultId, 160);
  if (!safeResultId) return null;

  const semesterSnap = await db
    .doc(
      `${getSemesterRoot(year, semester)}/history_classroom_results/${safeResultId}`,
    )
    .get();
  if (semesterSnap.exists) {
    return {
      id: semesterSnap.id,
      data: semesterSnap.data() || {},
      collectionPath: `${getSemesterRoot(year, semester)}/history_classroom_results`,
    };
  }

  const legacySnap = await db
    .doc(`history_classroom_results/${safeResultId}`)
    .get();
  if (legacySnap.exists) {
    return {
      id: legacySnap.id,
      data: legacySnap.data() || {},
      collectionPath: "history_classroom_results",
    };
  }

  return null;
};

const resolveHistoryDictionaryManagerRecipientUids = async () => {
  const [adminUids, teacherSnap, lessonStaffSnap] = await Promise.all([
    getAdminRecipientUids(),
    db.collection("users").where("role", "==", "teacher").get(),
    db
      .collection("users")
      .where("staffPermissions", "array-contains", "lesson_read")
      .get(),
  ]);
  return uniqueNonEmptyStrings([
    ...adminUids,
    ...teacherSnap.docs.map((docSnap) => docSnap.id),
    ...lessonStaffSnap.docs.map((docSnap) => docSnap.id),
  ]);
};

const assertHistoryDictionaryManager = async (request) => {
  const { uid, email } = await assertAllowedWestoryUser(request);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (
    String(profile?.role || "").trim() !== "teacher" &&
    !hasStaffPermission(profile, "lesson_read")
  ) {
    throw new HttpsError(
      "permission-denied",
      "teacher or lesson_read permission is required.",
    );
  }
  return { uid, email, profile };
};

const assertHistoryDictionaryWriteManager = async (request) => {
  const { uid, email } = await assertAllowedWestoryUser(request);
  if (email === ADMIN_EMAIL) {
    return { uid, email, profile: null };
  }

  const { profile } = await getUserProfile(uid);
  if (String(profile?.role || "").trim() !== "teacher") {
    throw new HttpsError(
      "permission-denied",
      "teacher permission is required.",
    );
  }
  return { uid, email, profile };
};

const ensureStudentProfile = async (uid) => {
  const { ref, profile } = await getUserProfile(uid);
  return { ref, profile };
};

const isQuizStudentProfile = (profile = {}) => {
  const role = String(profile.role || "").trim();
  return role === "student";
};

const getQuizAttemptClassCandidates = (attempt = {}) => {
  const candidates = new Set();
  const gradeValue = normalizeSchoolToken(
    attempt.studentGrade || attempt.grade,
  );
  const classValue = normalizeSchoolToken(
    attempt.studentClass || attempt.class,
  );
  const explicitClassId = buildQuizClassId(gradeValue, classValue);
  if (explicitClassId) {
    candidates.add(explicitClassId);
  }

  const gradeClassDigits = String(attempt.gradeClass || "").match(/\d+/g) || [];
  const gradeClassId = buildQuizClassId(
    gradeClassDigits[0],
    gradeClassDigits[1],
  );
  if (gradeClassId) {
    candidates.add(gradeClassId);
  }

  return candidates;
};

const quizAttemptMatchesClass = (attempt = {}, normalizedClassId) => {
  if (!normalizedClassId) return false;
  const candidates = getQuizAttemptClassCandidates(attempt);
  if (candidates.has(normalizedClassId)) return true;

  const [targetGrade, targetClass] = normalizedClassId.split("-");
  const classValue = normalizeSchoolToken(
    attempt.studentClass || attempt.class,
  );
  const gradeClassLabel = String(attempt.gradeClass || "").trim();
  if (
    !targetGrade ||
    !targetClass ||
    !classValue ||
    classValue !== targetClass ||
    !gradeClassLabel
  ) {
    return false;
  }

  const gradeClassDigits = gradeClassLabel.match(/\d+/g) || [];
  if (normalizeSchoolToken(gradeClassDigits[0]) === targetGrade) {
    return true;
  }
  if (/^\d+$/.test(targetGrade) || /^\d+$/.test(targetClass)) {
    return false;
  }

  return (
    gradeClassLabel.includes(targetGrade) &&
    gradeClassLabel.includes(targetClass)
  );
};

const shouldCountTowardsEarnedTotal = (pointTransaction = {}) => {
  const type = String(pointTransaction.type || "").trim();
  const delta = Number(pointTransaction.delta || 0);
  if (pointTransaction.reclaimed === true) {
    return false;
  }
  if (delta <= 0) return false;
  if (type === "manual_adjust") return true;
  if (type === "manual_reclaim") return false;
  if (type.startsWith("purchase_")) return false;
  return true;
};

const calculatePointWalletTotals = (transactionDocs) => {
  const safeTransactionDocs = Array.isArray(transactionDocs)
    ? transactionDocs
    : [];
  const sortedDocs = sortPointTransactionDocsDesc(safeTransactionDocs);
  const balance = safeTransactionDocs.reduce(
    (total, docSnap) => total + Number(docSnap.data()?.delta || 0),
    0,
  );
  const earnedTotal = safeTransactionDocs.reduce((total, docSnap) => {
    const pointTransaction = docSnap.data() || {};
    return shouldCountTowardsEarnedTotal(pointTransaction)
      ? total + Number(pointTransaction.delta || 0)
      : total;
  }, 0);
  const spentTotal = safeTransactionDocs.reduce((total, docSnap) => {
    const pointTransaction = docSnap.data() || {};
    const type = String(pointTransaction.type || "").trim();
    if (type !== "purchase_hold" && type !== "purchase_cancel") {
      return total;
    }
    return total - Number(pointTransaction.delta || 0);
  }, 0);
  const adjustedTotal = safeTransactionDocs.reduce((total, docSnap) => {
    const pointTransaction = docSnap.data() || {};
    const type = String(pointTransaction.type || "").trim();
    if (type !== "manual_adjust" && type !== "manual_reclaim") {
      return total;
    }
    return total + Number(pointTransaction.delta || 0);
  }, 0);

  return {
    balance,
    earnedTotal,
    spentTotal: Math.max(0, spentTotal),
    adjustedTotal,
    lastTransactionAt: sortedDocs[0]?.data()?.createdAt || null,
  };
};

const buildQuizResetWalletSnapshot = ({
  uid,
  profile,
  transactionDocs,
  rankPolicy,
}) => {
  const totals = calculatePointWalletTotals(transactionDocs);

  return {
    ...buildWalletBase(uid, profile),
    balance: totals.balance,
    earnedTotal: totals.earnedTotal,
    ...buildWalletRankState(totals.earnedTotal, rankPolicy),
    spentTotal: totals.spentTotal,
    adjustedTotal: totals.adjustedTotal,
    lastTransactionAt: totals.lastTransactionAt,
  };
};

const walletRankFieldsNeedRebuild = (wallet, rankEarnedTotal, rankPolicy) => {
  const safeRankEarnedTotal = Math.max(0, Number(rankEarnedTotal || 0));
  const nextRankSnapshot = buildRankSnapshot(safeRankEarnedTotal, rankPolicy);
  const currentRankSnapshot = wallet?.rankSnapshot || {};
  return (
    Number(wallet?.earnedTotal) !== safeRankEarnedTotal ||
    Number(wallet?.rankEarnedTotal) !== safeRankEarnedTotal ||
    String(currentRankSnapshot.tierCode || "") !==
      String(nextRankSnapshot.tierCode || "") ||
    Number(currentRankSnapshot.metricValue) !== safeRankEarnedTotal ||
    String(currentRankSnapshot.basedOn || "") !==
      String(nextRankSnapshot.basedOn || "")
  );
};

const commitPointWalletBackfillWrites = async (writes) => {
  for (let index = 0; index < writes.length; index += 400) {
    const batch = db.batch();
    writes.slice(index, index + 400).forEach(({ ref, payload }) => {
      batch.set(ref, payload, { merge: true });
    });
    await batch.commit();
  }
};

const buildPointWalletRankBackfillPlan = async ({
  year,
  semester,
  rankPolicy,
}) => {
  const [walletSnapshot, transactionSnapshot] = await Promise.all([
    db
      .collection(getPointCollectionPath(year, semester, "point_wallets"))
      .get(),
    db
      .collection(getPointCollectionPath(year, semester, "point_transactions"))
      .get(),
  ]);
  const walletsByUid = new Map();
  const transactionDocsByUid = new Map();
  const uidSet = new Set();

  walletSnapshot.docs.forEach((docSnap) => {
    const wallet = docSnap.data() || {};
    const uid = String(wallet.uid || docSnap.id || "").trim();
    if (!uid) return;
    walletsByUid.set(uid, { ref: docSnap.ref, wallet });
    uidSet.add(uid);
  });

  transactionSnapshot.docs.forEach((docSnap) => {
    const transaction = docSnap.data() || {};
    const uid = String(transaction.uid || "").trim();
    if (!uid) return;
    if (!transactionDocsByUid.has(uid)) {
      transactionDocsByUid.set(uid, []);
    }
    transactionDocsByUid.get(uid).push(docSnap);
    uidSet.add(uid);
  });

  const writes = [];
  let skippedMissingProfileCount = 0;

  for (const uid of uidSet) {
    const transactionDocs = transactionDocsByUid.get(uid) || [];
    const totals = calculatePointWalletTotals(transactionDocs);
    const existingWallet = walletsByUid.get(uid);
    const rankEarnedTotal = Math.max(
      0,
      Number(
        transactionDocs.length > 0
          ? totals.earnedTotal
          : (existingWallet?.wallet?.rankEarnedTotal ??
              existingWallet?.wallet?.earnedTotal ??
              0),
      ),
    );

    if (existingWallet) {
      if (
        !walletRankFieldsNeedRebuild(
          existingWallet.wallet,
          rankEarnedTotal,
          rankPolicy,
        )
      ) {
        continue;
      }
      writes.push({
        ref: existingWallet.ref,
        payload: {
          earnedTotal: rankEarnedTotal,
          ...buildWalletRankState(rankEarnedTotal, rankPolicy),
        },
        create: false,
      });
      continue;
    }

    if (!transactionDocs.length) {
      continue;
    }

    let profile = {};
    try {
      ({ profile } = await ensureStudentProfile(uid));
    } catch (error) {
      skippedMissingProfileCount += 1;
      console.warn(
        "Skipping point wallet rank backfill for uid without profile.",
        {
          uid,
          errorMessage: String(error?.message || "profile-missing"),
        },
      );
      continue;
    }

    writes.push({
      ref: db.doc(getPointWalletPath(year, semester, uid)),
      payload: {
        ...buildWalletBase(uid, profile),
        balance: totals.balance,
        earnedTotal: rankEarnedTotal,
        ...buildWalletRankState(rankEarnedTotal, rankPolicy),
        spentTotal: totals.spentTotal,
        adjustedTotal: totals.adjustedTotal,
        lastTransactionAt: totals.lastTransactionAt,
      },
      create: true,
    });
  }

  return {
    writes,
    scannedWalletCount: walletSnapshot.size,
    scannedTransactionCount: transactionSnapshot.size,
    processedUidCount: uidSet.size,
    skippedMissingProfileCount,
    createdWalletCount: writes.filter((write) => write.create).length,
    updatedWalletCount: writes.filter((write) => !write.create).length,
  };
};

const rebuildQuizResetWallet = async ({ year, semester, uid, rankPolicy }) => {
  let profile = {};
  try {
    ({ profile } = await ensureStudentProfile(uid));
  } catch (error) {
    console.warn(
      "Rebuilding quiz reset wallet without an active user profile.",
      {
        uid,
        errorMessage: String(error?.message || "profile-missing"),
      },
    );
  }
  const pointTransactionsSnapshot = await db
    .collection(getPointCollectionPath(year, semester, "point_transactions"))
    .where("uid", "==", uid)
    .get();

  const nextWallet = buildQuizResetWalletSnapshot({
    uid,
    profile,
    transactionDocs: pointTransactionsSnapshot.docs,
    rankPolicy,
  });

  await db
    .doc(getPointWalletPath(year, semester, uid))
    .set(nextWallet, { merge: true });
  return nextWallet;
};

const commitDeleteRefsInChunks = async (refs) => {
  const uniqueRefs = Array.from(
    new Map(refs.filter(Boolean).map((ref) => [ref.path, ref])).values(),
  );
  let committedCount = 0;
  for (let index = 0; index < uniqueRefs.length; index += 400) {
    const chunk = uniqueRefs.slice(index, index + 400);
    const fence = require("./wisMigrationFence");
    const scopes = [...new Set(chunk.map(ref => fence.legacyScopeForPath(ref.path)).filter(Boolean))];
    if (scopes.length) {
      committedCount += await db.runTransaction(async transaction => {
        for (const scope of scopes) await fence.assertNativeWisWriteAllowed(db, transaction, scope);
        const mutable = await fence.filterMutableLegacyRefs(db, transaction, chunk);
        mutable.forEach(ref => transaction.delete(ref));
        return mutable.length;
      });
      continue;
    }
    const batch = db.batch();
    uniqueRefs.slice(index, index + 400).forEach((ref) => batch.delete(ref));
    await batch.commit();
    committedCount += chunk.length;
  }
  return committedCount;
};

const commitSetEntriesInChunks = async (entries) => {
  const uniqueEntries = Array.from(
    entries
      .filter((entry) => entry?.ref && entry?.data)
      .reduce((acc, entry) => {
        const existing = acc.get(entry.ref.path);
        acc.set(entry.ref.path, {
          ref: entry.ref,
          data: {
            ...(existing?.data || {}),
            ...entry.data,
          },
        });
        return acc;
      }, new Map())
      .values(),
  );
  let committedCount = 0;
  for (let index = 0; index < uniqueEntries.length; index += 400) {
    const chunk = uniqueEntries.slice(index, index + 400);
    const fence = require("./wisMigrationFence");
    const scopes = [...new Set(chunk.map(entry => fence.legacyScopeForPath(entry.ref.path)).filter(Boolean))];
    if (scopes.length) {
      committedCount += await db.runTransaction(async transaction => {
        for (const scope of scopes) await fence.assertNativeWisWriteAllowed(db, transaction, scope);
        const mutable = new Set((await fence.filterMutableLegacyRefs(db, transaction, chunk.map(entry => entry.ref))).map(ref => ref.path));
        chunk.filter(entry => mutable.has(entry.ref.path)).forEach(entry => transaction.set(entry.ref, entry.data, { merge: true }));
        return mutable.size;
      });
      continue;
    }
    const batch = db.batch();
    uniqueEntries.slice(index, index + 400).forEach((entry) => {
      batch.set(entry.ref, entry.data, { merge: true });
    });
    await batch.commit();
    committedCount += chunk.length;
  }
  return committedCount;
};

const getStudentProfileClearPatch = () => ({
  studentName: "",
  studentGrade: "",
  studentClass: "",
  studentNumber: "",
  grade: "",
  class: "",
  number: "",
  gradeClass: "",
  updatedAt: FieldValue.serverTimestamp(),
});

const deleteAuthUserIfExists = async (uid) => {
  try {
    await getAuth().deleteUser(uid);
    return { authUserDeleted: true, authUserDeleteError: "" };
  } catch (error) {
    const code = String(error?.code || "").trim();
    if (code === "auth/user-not-found") {
      return { authUserDeleted: false, authUserDeleteError: "" };
    }
    console.warn("Failed to delete Firebase Auth user for student cleanup.", {
      uid,
      code,
      message: String(error?.message || error),
    });
    return {
      authUserDeleted: false,
      authUserDeleteError: code || "auth-delete-failed",
    };
  }
};

const addQueryDocRefs = (refsByPath, snapshot) => {
  snapshot?.forEach((docSnap) => {
    refsByPath.set(docSnap.ref.path, docSnap.ref);
  });
};

const collectQueryRefsByUid = async (collectionPath, uid) => {
  const snapshot = await db
    .collection(collectionPath)
    .where("uid", "==", uid)
    .get();
  return snapshot.docs.map((docSnap) => docSnap.ref);
};

const isMissingFirestoreIndexError = (error) => {
  const code = String(error?.code || "").trim();
  const message = String(
    error?.details || error?.message || error || "",
  ).toLowerCase();
  return (
    (code === "9" || code === "failed-precondition") &&
    message.includes("query requires") &&
    message.includes("index")
  );
};

const collectStudentPerformanceScoreDocRefs = async (uid) => {
  const refsByPath = new Map();
  const ownedScoresQuery = db
    .collection(`users/${uid}/${PERFORMANCE_SCORE_USER_COLLECTION}`)
    .get();
  const uidScoresQuery = db
    .collectionGroup(PERFORMANCE_SCORE_USER_COLLECTION)
    .where("uid", "==", uid)
    .get()
    .catch((error) => {
      if (!isMissingFirestoreIndexError(error)) {
        throw error;
      }
      console.warn(
        "Skipping performance score collection group cleanup until Firestore index is ready.",
        {
          uid,
          collectionGroup: PERFORMANCE_SCORE_USER_COLLECTION,
          field: "uid",
          code: String(error?.code || ""),
          message: String(
            error?.details || error?.message || error || "",
          ).slice(0, 500),
        },
      );
      return null;
    });

  const [ownedScores, uidScores] = await Promise.all([
    ownedScoresQuery,
    uidScoresQuery,
  ]);

  addQueryDocRefs(refsByPath, ownedScores);
  addQueryDocRefs(refsByPath, uidScores);

  return Array.from(refsByPath.values()).filter(
    (ref) => ref.parent.id === PERFORMANCE_SCORE_USER_COLLECTION,
  );
};

const collectStudentPerformanceScoreRefs = async (uid) => {
  const refsByPath = new Map();
  const scoreRefs = await collectStudentPerformanceScoreDocRefs(uid);
  scoreRefs.forEach((ref) => refsByPath.set(ref.path, ref));
  await runInChunks(scoreRefs, 25, async (scoreRef) => {
    const confirmations = await scoreRef
      .collection(PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION)
      .get();
    addQueryDocRefs(refsByPath, confirmations);
  });

  return Array.from(refsByPath.values());
};

const buildPerformanceRosterRowsMeta = (rosterData, rows) => {
  const classes = Array.from(
    new Set(rows.map((row) => String(row?.class || "").trim()).filter(Boolean)),
  ).sort(
    (a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b), "ko"),
  );
  const rowHasScore = (row) => {
    if (!row) return false;
    if (String(row.uid || "").trim()) return true;
    if (
      row.isManual === true ||
      row.isTransferred === true ||
      String(row.academicStatus || "").trim()
    ) {
      return true;
    }
    const items = Array.isArray(row.items) ? row.items : [];
    if (
      items.some(
        (item) =>
          item?.scoreEntered !== false && Number.isFinite(Number(item?.score)),
      )
    ) {
      return true;
    }
    const totalScore = Number(row.totalScore);
    return Number.isFinite(totalScore) && totalScore > 0;
  };
  const matchedCount = rows.filter(rowHasScore).length;
  return {
    classes,
    targetClass:
      classes.length === 1
        ? classes[0]
        : String(rosterData?.targetClass || "").trim(),
    rowCount: rows.length,
    matchedCount,
    unmatchedCount: Math.max(0, rows.length - matchedCount),
  };
};

const removeStudentFromPerformanceScoreRosters = async (
  year,
  semester,
  uid,
) => {
  const rosterSnapshot = await db
    .collection(
      `${getSemesterRoot(year, semester)}/${PERFORMANCE_SCORE_ROSTERS_COLLECTION}`,
    )
    .get();
  let updatedRosterCount = 0;
  let removedRosterRowCount = 0;
  let batch = db.batch();
  let writeCount = 0;
  const commitBatch = async () => {
    if (writeCount === 0) return;
    await batch.commit();
    batch = db.batch();
    writeCount = 0;
  };

  for (const rosterDoc of rosterSnapshot.docs) {
    const data = rosterDoc.data() || {};
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const nextRows = rows.filter(
      (row) => String(row?.uid || "").trim() !== uid,
    );
    if (nextRows.length === rows.length) continue;
    const meta = buildPerformanceRosterRowsMeta(data, nextRows);
    batch.update(rosterDoc.ref, {
      rows: nextRows,
      classes: meta.classes,
      targetClass: meta.targetClass,
      rowCount: meta.rowCount,
      matchedCount: meta.matchedCount,
      unmatchedCount: meta.unmatchedCount,
      updatedAt: FieldValue.serverTimestamp(),
    });
    writeCount += 1;
    updatedRosterCount += 1;
    removedRosterRowCount += rows.length - nextRows.length;
    if (writeCount >= 400) {
      await commitBatch();
    }
  }

  await commitBatch();
  return { updatedRosterCount, removedRosterRowCount };
};

const collectCurrentSemesterStudentRefs = async (year, semester, uid) => {
  const semesterRoot = getSemesterRoot(year, semester);
  const refsByPath = new Map();
  const uidCollections = [
    PERFORMANCE_SCORE_OBJECTIONS_COLLECTION,
    "point_transactions",
    "point_orders",
    "quiz_results",
    "quiz_submissions",
    "history_classroom_results",
    "history_classroom_exemptions",
    "history_classroom_exemption_requests",
  ];
  const legacyUidCollections = [
    "quiz_results",
    "quiz_submissions",
    "history_classroom_results",
    "history_classroom_exemptions",
    "history_classroom_exemption_requests",
    HISTORY_DICTIONARY_REQUESTS_COLLECTION,
  ];

  const queryResults = await Promise.all([
    ...uidCollections.map((collectionName) =>
      collectQueryRefsByUid(`${semesterRoot}/${collectionName}`, uid),
    ),
    ...legacyUidCollections.map((collectionName) =>
      collectQueryRefsByUid(collectionName, uid),
    ),
  ]);
  queryResults.flat().forEach((ref) => refsByPath.set(ref.path, ref));

  const pointWalletRef = db.doc(getPointWalletPath(year, semester, uid));
  refsByPath.set(pointWalletRef.path, pointWalletRef);

  const notificationInboxRef = db.doc(
    getNotificationInboxPath(year, semester, uid),
  );
  refsByPath.set(notificationInboxRef.path, notificationInboxRef);
  const notificationItems = await db
    .collection(getNotificationItemsPath(year, semester, uid))
    .get();
  addQueryDocRefs(refsByPath, notificationItems);

  return Array.from(refsByPath.values());
};

const savePerformanceScoreAnswerSheetRequests = async (
  year,
  semester,
  input,
) => {
  const actorUid = sanitizeNotificationText(input.actorUid, 160);
  const requestReason = sanitizeNotificationText(input.reason, 300);
  const targetDetails = sanitizeNotificationText(input.targetDetails, 240);
  const profile = input.profile || {};
  const records = Array.isArray(input.records) ? input.records : [];
  if (!actorUid || !requestReason || records.length === 0) {
    return { requestIds: [], scoreIds: [] };
  }

  const refs = records.map((record) => {
    const scoreId = sanitizeNotificationText(record?.id, 160);
    const requestId = buildPerformanceScoreAnswerSheetRequestId(
      year,
      semester,
      actorUid,
      scoreId,
    );
    return {
      requestId,
      scoreId,
      record,
      ref: db.doc(
        getPerformanceScoreAnswerSheetRequestPath(year, semester, requestId),
      ),
    };
  });
  const existingSnaps = await Promise.all(refs.map((item) => item.ref.get()));
  const batch = db.batch();
  const savedItems = [];
  let skippedPendingCount = 0;

  refs.forEach((item, index) => {
    const data = item.record?.data || {};
    const existing = existingSnaps[index];
    const existingStatus = sanitizeNotificationText(
      existing.data()?.status,
      40,
    );
    if (existing.exists && existingStatus === "pending") {
      skippedPendingCount += 1;
      return;
    }
    const scoreKind = normalizePerformanceScoreKind(data.scoreKind);
    const scoreKindLabel = getPerformanceScoreKindLabel(scoreKind);
    const studentName = sanitizeNotificationText(
      profile.studentName ||
        profile.name ||
        profile.displayName ||
        data.studentName,
      40,
      "학생",
    );
    const grade = sanitizeNotificationText(
      profile.studentGrade || profile.grade || data.grade,
      12,
    );
    const className = sanitizeNotificationText(
      profile.studentClass || profile.class || data.class,
      12,
    );
    const number = sanitizeNotificationText(
      profile.studentNumber || profile.number || data.number,
      12,
    );
    const totalScore = toNullablePerformanceScoreNumber(data.totalScore);
    const totalMaxScore = toNullablePerformanceScoreNumber(data.totalMaxScore);
    const payload = {
      scoreKind,
      uid: actorUid,
      studentName,
      grade,
      class: className,
      number,
      scoreId: sanitizeNotificationText(item.record?.id, 160),
      rosterId: sanitizeNotificationText(data.rosterId || item.record?.id, 160),
      scoreTitle: sanitizeNotificationText(data.title, 120, scoreKindLabel),
      subject: sanitizeNotificationText(data.subject, 80),
      academicYear: year,
      semester,
      totalScore,
      totalMaxScore,
      scoreLabel: formatPerformanceScoreLabel(totalScore, totalMaxScore),
      targetDetails,
      reason: requestReason,
      status: "pending",
      reviewedAt: null,
      reviewedBy: "",
      reviewMemo: "",
      requestBatchId: sanitizeNotificationText(input.requestBatchId, 80),
      uploadedBy: sanitizeNotificationText(data.uploadedBy, 160),
      uploadedByEmail: sanitizeNotificationText(data.uploadedByEmail, 160),
      updatedAt: FieldValue.serverTimestamp(),
      requestedAt: FieldValue.serverTimestamp(),
    };
    if (!existing.exists) {
      payload.createdAt = FieldValue.serverTimestamp();
    }
    batch.set(item.ref, payload, { merge: true });
    savedItems.push(item);
  });

  if (savedItems.length > 0) {
    await batch.commit();
  }
  return {
    requestIds: savedItems.map((item) => item.requestId),
    scoreIds: savedItems.map((item) => item.scoreId).filter(Boolean),
    skippedPendingCount,
  };
};

const createPerformanceScoreAnswerSheetRequestedNotifications = async (
  year,
  semester,
  input,
) => {
  const actorUid = sanitizeNotificationText(input.actorUid, 160);
  const scoreIds = uniqueNonEmptyStrings(input.scoreIds, 20);
  const sortedScoreIds = [...scoreIds].sort();
  const requestReason = sanitizeNotificationText(input.reason, 300);
  const targetDetails = sanitizeNotificationText(input.targetDetails, 240);
  if (!actorUid || scoreIds.length === 0) return [];

  const profile = input.profile || {};
  const records = Array.isArray(input.records) ? input.records : [];
  const firstRecord = records[0]?.data || {};
  const scoreKind = normalizePerformanceScoreKind(firstRecord.scoreKind);
  const scoreKindLabel = getPerformanceScoreKindLabel(scoreKind);
  const studentName = sanitizeNotificationText(
    profile.name || firstRecord.studentName,
    40,
    "학생",
  );
  const grade = sanitizeNotificationText(
    profile.grade || firstRecord.grade,
    12,
  );
  const className = sanitizeNotificationText(
    profile.class || firstRecord.class,
    12,
  );
  const number = sanitizeNotificationText(
    profile.number || firstRecord.number,
    12,
  );
  const scoreTitles = uniqueNonEmptyStrings(
    records.map((record) =>
      sanitizeNotificationText(record?.data?.title, 80, scoreKindLabel),
    ),
    20,
  );
  const titleLabel =
    scoreTitles.length > 1
      ? `${scoreTitles[0]} 외 ${scoreTitles.length - 1}건`
      : scoreTitles[0] || scoreKindLabel;
  const studentScopeLabel = [
    grade && `${grade}학년`,
    className && `${className}반`,
    number && `${number}번`,
  ]
    .filter(Boolean)
    .join(" ");
  const requestHash = crypto
    .createHash("sha1")
    .update(
      `${year}:${semester}:${actorUid}:${sortedScoreIds.join("|")}:answer_sheet`,
    )
    .digest("hex");
  const requestBatchId = sanitizeNotificationText(
    input.requestBatchId,
    80,
    requestHash,
  );
  const recipients = await resolvePerformanceScoreNotificationRecipientUids(
    records.map((record) => record?.data?.uploadedBy),
  );

  return createUserNotifications(year, semester, recipients, {
    type: "performance_score_answer_sheet_requested",
    title: "답안지 확인 요청",
    body: `${studentName} 학생이 ${titleLabel} 답안지 확인을 요청했습니다.${targetDetails ? ` 대상: ${targetDetails}.` : ""} 사유: ${requestReason}`,
    targetUrl:
      scoreKind === WRITTEN_EXAM_SCORE_KIND
        ? "/teacher/exam?tab=written-essay&panel=answer-sheet-requests"
        : "/teacher/exam?tab=performance&panel=answer-sheet-requests",
    entityType: "performance_score_answer_sheet_request",
    entityId: requestHash,
    actorUid,
    priority: "high",
    dedupeKey: `performance_score_answer_sheet_requested:${year}:${semester}:${actorUid}:${sortedScoreIds.join("|")}:${requestBatchId}`,
    templateValues: {
      studentName,
      studentScope: studentScopeLabel,
      scoreTitle: titleLabel,
      scoreCount: scoreIds.length,
      reason: requestReason,
      targetDetails,
      scoreKind,
    },
  });
};

const normalizeLessonCorePointResetIdentity = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[\s._-]+/g, "")
    .trim();

const isLessonCorePointResetTestStudent = (profile = {}, uid = "") => {
  const candidates = [
    uid,
    profile.email,
    profile.studentName,
    profile.name,
    profile.displayName,
    profile.nickname,
    profile.customName,
  ];
  return candidates.some((candidate) => {
    const raw = String(candidate ?? "").trim();
    const normalized = normalizeLessonCorePointResetIdentity(raw);
    return (
      raw.includes(LESSON_CORE_POINT_RESET_TEST_LABEL) ||
      normalized.includes("bangtest")
    );
  });
};

const collectLessonCorePointResetUpdates = async (year, semester, uid) => {
  const progressRootRef = db.doc(
    `${getSemesterRoot(year, semester)}/lesson_progress/${uid}`,
  );
  const [progressRootSnap, progressUnitsSnap] = await Promise.all([
    progressRootRef.get(),
    progressRootRef.collection("units").get(),
  ]);
  const updates = [];
  let resetRoot = false;
  let resetUnitCount = 0;
  let removedCorePointFindCount = 0;

  if (progressRootSnap.exists) {
    const rootData = progressRootSnap.data() || {};
    const hasRootCorePointState =
      Object.prototype.hasOwnProperty.call(
        rootData,
        "corePointRewardClaimed",
      ) ||
      Object.prototype.hasOwnProperty.call(rootData, "corePointCompletedAt") ||
      Object.prototype.hasOwnProperty.call(rootData, "corePointFoundCount") ||
      Object.prototype.hasOwnProperty.call(rootData, "corePointTotalCount");
    if (hasRootCorePointState) {
      updates.push({
        ref: progressRootRef,
        data: {
          corePointRewardClaimed: FieldValue.delete(),
          corePointCompletedAt: FieldValue.delete(),
          corePointFoundCount: FieldValue.delete(),
          corePointTotalCount: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        },
      });
      resetRoot = true;
    }
  }

  progressUnitsSnap.docs.forEach((unitDoc) => {
    const data = unitDoc.data() || {};
    const hasCorePointFinds = Object.prototype.hasOwnProperty.call(
      data,
      "corePointFinds",
    );
    const hasCorePointCompletedAt = Object.prototype.hasOwnProperty.call(
      data,
      "corePointCompletedAt",
    );
    if (!hasCorePointFinds && !hasCorePointCompletedAt) return;
    if (Array.isArray(data.corePointFinds)) {
      removedCorePointFindCount += data.corePointFinds.length;
    }
    updates.push({
      ref: unitDoc.ref,
      data: {
        corePointFinds: FieldValue.delete(),
        corePointCompletedAt: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
    resetUnitCount += 1;
  });

  return {
    updates,
    resetRoot,
    resetUnitCount,
    removedCorePointFindCount,
  };
};

const collectKnownUserStudentDataRefs = async (uid) => {
  const refsByPath = new Map();
  const userCollections = [
    "academic_records",
    "performance_score_consents",
    "attendance",
    "history_dictionary_words",
  ];
  const snapshots = await Promise.all(
    userCollections.map((collectionName) =>
      db.collection(`users/${uid}/${collectionName}`).get(),
    ),
  );
  snapshots.forEach((snapshot) => addQueryDocRefs(refsByPath, snapshot));
  const dictionaryRefs = await require("./historyDictionaryPrivacy").collectCanonicalDictionaryUserRefs(db, uid);
  dictionaryRefs.forEach(ref => refsByPath.set(ref.path, ref));
  return Array.from(refsByPath.values());
};

const sanitizeStudentProfileText = (value, maxLength, fallback = "") => {
  const normalized = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return (normalized || fallback).slice(0, maxLength);
};

const buildStudentGradeClassLabel = ({ grade, classValue, number }) => {
  const parts = [];
  if (grade) parts.push(`${grade}학년`);
  if (classValue) parts.push(`${classValue}반`);
  if (number) parts.push(`${number}번`);
  return parts.join(" ");
};

const buildStudentProfileUpdatePatches = (input = {}) => {
  const grade = sanitizeStudentProfileText(
    input.grade ?? input.studentGrade,
    12,
  );
  const classValue = sanitizeStudentProfileText(
    input.class ?? input.classValue ?? input.studentClass,
    12,
  );
  const number = sanitizeStudentProfileText(
    input.number ?? input.studentNumber,
    12,
  );
  const name = sanitizeStudentProfileText(input.name ?? input.studentName, 80);
  const email = sanitizeStudentProfileText(input.email, 160).toLowerCase();
  const gradeClass = buildStudentGradeClassLabel({ grade, classValue, number });
  const updatedAt = FieldValue.serverTimestamp();

  return {
    grade,
    classValue,
    number,
    name,
    email,
    gradeClass,
    userPatch: {
      grade,
      class: classValue,
      number,
      name,
      studentGrade: grade,
      studentClass: classValue,
      studentNumber: number,
      studentName: name,
      gradeClass,
      email,
      updatedAt,
    },
    scorePatch: {
      grade,
      class: classValue,
      number,
      studentName: name,
      uid: sanitizeStudentProfileText(input.uid, 160),
      updatedAt,
    },
    genericPatch: {
      grade,
      class: classValue,
      number,
      name,
      email,
      studentName: name,
      studentGrade: grade,
      studentClass: classValue,
      studentNumber: number,
      gradeClass,
      updatedAt,
    },
  };
};

const collectExistingRefs = async (refs) => {
  const uniqueRefs = Array.from(
    new Map(refs.filter(Boolean).map((ref) => [ref.path, ref])).values(),
  );
  const existingRefs = [];
  for (let index = 0; index < uniqueRefs.length; index += 100) {
    const snapshots = await Promise.all(
      uniqueRefs
        .slice(index, index + 100)
        .map((ref) => ref.get().catch(() => null)),
    );
    snapshots.forEach((snapshot, snapshotIndex) => {
      if (snapshot?.exists) {
        existingRefs.push(uniqueRefs[index + snapshotIndex]);
      }
    });
  }
  return existingRefs;
};

const updateStudentInPerformanceScoreRosters = async (
  year,
  semester,
  uid,
  profilePatch,
) => {
  const rosterSnapshot = await db
    .collection(
      `${getSemesterRoot(year, semester)}/${PERFORMANCE_SCORE_ROSTERS_COLLECTION}`,
    )
    .get();
  let updatedRosterCount = 0;
  let updatedRosterRowCount = 0;
  let batch = db.batch();
  let writeCount = 0;
  const commitBatch = async () => {
    if (writeCount === 0) return;
    await batch.commit();
    batch = db.batch();
    writeCount = 0;
  };

  for (const rosterDoc of rosterSnapshot.docs) {
    const data = rosterDoc.data() || {};
    const rows = Array.isArray(data.rows) ? data.rows : [];
    let changed = false;
    const nextRows = rows.map((row) => {
      if (String(row?.uid || "").trim() !== uid) return row;
      changed = true;
      updatedRosterRowCount += 1;
      return {
        ...row,
        grade: profilePatch.grade,
        class: profilePatch.classValue,
        number: profilePatch.number,
        studentName: profilePatch.name,
      };
    });
    if (!changed) continue;
    const meta = buildPerformanceRosterRowsMeta(data, nextRows);
    batch.update(rosterDoc.ref, {
      rows: nextRows,
      classes: meta.classes,
      targetClass: meta.targetClass,
      rowCount: meta.rowCount,
      matchedCount: meta.matchedCount,
      unmatchedCount: meta.unmatchedCount,
      updatedAt: FieldValue.serverTimestamp(),
    });
    writeCount += 1;
    updatedRosterCount += 1;
    if (writeCount >= 400) {
      await commitBatch();
    }
  }

  await commitBatch();
  return { updatedRosterCount, updatedRosterRowCount };
};

const collectStudentProfileSnapshotRefs = async (year, semester, uid) => {
  const semesterRoot = getSemesterRoot(year, semester);
  const refsByPath = new Map();
  const scopedCollections = [
    PERFORMANCE_SCORE_OBJECTIONS_COLLECTION,
    HISTORY_DICTIONARY_REQUESTS_COLLECTION,
    "point_transactions",
    "point_orders",
    "quiz_results",
    "quiz_submissions",
    "history_classroom_results",
    "history_classroom_exemptions",
    "history_classroom_exemption_requests",
  ];
  const legacyCollections = [
    "quiz_results",
    "quiz_submissions",
    "history_classroom_results",
    "history_classroom_exemptions",
    "history_classroom_exemption_requests",
    HISTORY_DICTIONARY_REQUESTS_COLLECTION,
  ];
  const userCollections = ["academic_records", "history_dictionary_words"];

  const [
    scopedRefs,
    legacyRefs,
    userSnapshots,
    performanceScoreRefs,
    existingDirectRefs,
  ] = await Promise.all([
    Promise.all(
      scopedCollections.map((collectionName) =>
        collectQueryRefsByUid(`${semesterRoot}/${collectionName}`, uid),
      ),
    ),
    Promise.all(
      legacyCollections.map((collectionName) =>
        collectQueryRefsByUid(collectionName, uid),
      ),
    ),
    Promise.all(
      userCollections.map((collectionName) =>
        db.collection(`users/${uid}/${collectionName}`).get(),
      ),
    ),
    collectStudentPerformanceScoreDocRefs(uid),
    collectExistingRefs([db.doc(getPointWalletPath(year, semester, uid))]),
  ]);

  scopedRefs.flat().forEach((ref) => refsByPath.set(ref.path, ref));
  legacyRefs.flat().forEach((ref) => refsByPath.set(ref.path, ref));
  userSnapshots.forEach((snapshot) => addQueryDocRefs(refsByPath, snapshot));
  const dictionaryWords = await db.collection(`${semesterRoot}/dictionary_students/${uid}/history_dictionary_words`).get();
  dictionaryWords.docs.forEach(document => {
    if (document.data()?.uid === uid) refsByPath.set(document.ref.path, document.ref);
  });
  performanceScoreRefs.forEach((ref) => refsByPath.set(ref.path, ref));
  existingDirectRefs.forEach((ref) => refsByPath.set(ref.path, ref));

  return Array.from(refsByPath.values());
};

exports.deleteStudentData = onCall(
  { region: REGION, timeoutSeconds: 300, memory: "512MiB" },
  async (request) => {
    const manager = await assertStudentDataManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data || {});
    const targetUid = String(
      request.data?.uid ||
        request.data?.studentUid ||
        request.data?.targetUid ||
        "",
    ).trim();
    if (!targetUid) {
      throw new HttpsError("invalid-argument", "Student uid is required.");
    }

    const userRef = db.doc(`users/${targetUid}`);
    const userSnap = await userRef.get();
    const targetProfile = userSnap.exists ? userSnap.data() || {} : {};
    const targetEmail = String(targetProfile.email || "")
      .trim()
      .toLowerCase();
    const preserveUserDocument =
      String(targetProfile.role || "").trim() === "teacher" ||
      targetEmail === ADMIN_EMAIL;

    const [performanceScoreRefs, semesterRefs, knownUserRefs, rosterCleanup] =
      await Promise.all([
        collectStudentPerformanceScoreRefs(targetUid),
        collectCurrentSemesterStudentRefs(year, semester, targetUid),
        collectKnownUserStudentDataRefs(targetUid),
        removeStudentFromPerformanceScoreRosters(year, semester, targetUid),
      ]);

    const deletedRelatedDocCount = await commitDeleteRefsInChunks([
      ...performanceScoreRefs,
      ...semesterRefs,
      ...knownUserRefs,
    ]);

    let userDocumentDeleted = false;
    let userProfileCleared = false;
    let authUserDeleted = false;
    let authUserDeleteError = "";
    if (preserveUserDocument) {
      await userRef.set(getStudentProfileClearPatch(), { merge: true });
      userProfileCleared = true;
    } else if (userSnap.exists) {
      await userRef.delete();
      userDocumentDeleted = true;
      const authCleanup = await deleteAuthUserIfExists(targetUid);
      authUserDeleted = authCleanup.authUserDeleted;
      authUserDeleteError = authCleanup.authUserDeleteError;
    }

    console.info("Student data deleted.", {
      actorUid: manager.uid,
      targetUid,
      year,
      semester,
      preserveUserDocument,
      deletedRelatedDocCount,
      authUserDeleted,
      authUserDeleteError,
      ...rosterCleanup,
    });

    return {
      uid: targetUid,
      year,
      semester,
      userDocumentDeleted,
      userProfileCleared,
      authUserDeleted,
      authUserDeleteError,
      deletedRelatedDocCount,
      ...rosterCleanup,
    };
  },
);

exports.resetLessonCorePointProgress = onCall(
  { region: REGION, timeoutSeconds: 180, memory: "512MiB" },
  async (request) => {
    const manager = await assertStudentDataManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data || {});
    const targetUid = String(
      request.data?.uid ||
        request.data?.studentUid ||
        request.data?.targetUid ||
        "",
    ).trim();
    if (!targetUid) {
      throw new HttpsError("invalid-argument", "Student uid is required.");
    }

    const userRef = db.doc(`users/${targetUid}`);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      throw new HttpsError(
        "not-found",
        "Student user document does not exist.",
      );
    }

    const targetProfile = userSnap.data() || {};
    if (!isLessonCorePointResetTestStudent(targetProfile, targetUid)) {
      throw new HttpsError(
        "failed-precondition",
        "Lesson core point reset is only allowed for the Bang test account.",
      );
    }

    const { updates, resetRoot, resetUnitCount, removedCorePointFindCount } =
      await collectLessonCorePointResetUpdates(year, semester, targetUid);

    for (let index = 0; index < updates.length; index += 400) {
      const batch = db.batch();
      updates.slice(index, index + 400).forEach((entry) => {
        batch.update(entry.ref, entry.data);
      });
      await batch.commit();
    }

    console.info("Lesson core point progress reset.", {
      actorUid: manager.uid,
      targetUid,
      year,
      semester,
      resetRoot,
      resetUnitCount,
      removedCorePointFindCount,
    });

    return {
      uid: targetUid,
      year,
      semester,
      resetRoot,
      resetUnitCount,
      removedCorePointFindCount,
    };
  },
);

exports.updateStudentData = onCall(
  { region: REGION, timeoutSeconds: 180, memory: "512MiB" },
  async (request) => {
    const manager = await assertStudentDataManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data || {});
    const targetUid = String(
      request.data?.uid ||
        request.data?.studentUid ||
        request.data?.targetUid ||
        "",
    ).trim();
    if (!targetUid) {
      throw new HttpsError("invalid-argument", "Student uid is required.");
    }

    const userRef = db.doc(`users/${targetUid}`);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      throw new HttpsError(
        "not-found",
        "Student user document does not exist.",
      );
    }

    const targetProfile = userSnap.data() || {};
    const profilePatch = buildStudentProfileUpdatePatches({
      ...request.data,
      uid: targetUid,
      email: request.data?.email ?? targetProfile.email,
    });

    const rosterSync = await commandGatewayStore.runTransaction(async (transaction) => {
      // No pre-check outside this boundary: a concurrent approval/move must
      // conflict with this read before ANY legacy profile or roster write.
      await studentEnrollmentProfile.assertLegacyProfileWritable({ transaction,
        semesterId: `${year}-${semester}`, studentUid: targetUid });
      const currentUser = await transaction.get(userRef.path);
      if (!currentUser.exists) throw new HttpsError("not-found", "Student user document does not exist.");
      const rosters = await transaction.query(`${getSemesterRoot(year, semester)}/${PERFORMANCE_SCORE_ROSTERS_COLLECTION}`, { limit: 301 });
      if (rosters.length > 300) throw new HttpsError("failed-precondition", "학생 명부 동기화 범위가 너무 큽니다.");
      const patches = [];
      let updatedRosterRowCount = 0;
      for (const roster of rosters) {
        const rows = Array.isArray(roster.data?.rows) ? roster.data.rows : [];
        let changed = false;
        const nextRows = rows.map((row) => {
          if (String(row?.uid || "").trim() !== targetUid) return row;
          changed = true; updatedRosterRowCount++;
          return { ...row, grade: profilePatch.grade, class: profilePatch.classValue,
            number: profilePatch.number, studentName: profilePatch.name };
        });
        if (changed) {
          const meta = buildPerformanceRosterRowsMeta(roster.data, nextRows);
          patches.push({ path: roster.path, data: { rows: nextRows, classes: meta.classes, targetClass: meta.targetClass,
            rowCount: meta.rowCount, matchedCount: meta.matchedCount, unmatchedCount: meta.unmatchedCount,
            updatedAt: FieldValue.serverTimestamp() } });
        }
      }
      // Current editable legacy roster labels remain synchronized. Financial
      // originals, academic records, quiz attempts and published grades remain
      // immutable, including their original name/class snapshots.
      transaction.set(userRef.path, profilePatch.userPatch, { merge: true });
      for (const patch of patches) transaction.set(patch.path, patch.data, { merge: true });
      return { updatedRosterCount: patches.length, updatedRosterRowCount };
    });
    const updatedRelatedDocCount = 1 + rosterSync.updatedRosterCount;

    console.info("Student data updated.", {
      actorUid: manager.uid,
      targetUid,
      year,
      semester,
      updatedRelatedDocCount,
      ...rosterSync,
    });

    return {
      uid: targetUid,
      year,
      semester,
      updatedRelatedDocCount,
      ...rosterSync,
    };
  },
);

const normalizeMockExamRound = (value) => {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  const numeric = raw.match(/\d+/)?.[0];
  const normalized = numeric ? `round_${Number(numeric)}` : raw;
  return /^round_([1-9]\d*)$/.test(normalized) ? normalized : "round_1";
};

const getMockExamRoundFromCategory = (category) => {
  const raw = String(category || "").trim();
  const prefix = "exam_prep__";
  if (!raw.startsWith(prefix)) return "";
  const round = raw.slice(prefix.length);
  return /^round_([1-9]\d*)$/.test(round) ? round : "";
};

const isMockExamCategory = (category) => {
  const raw = String(category || "").trim();
  return raw === "exam_prep" || Boolean(getMockExamRoundFromCategory(raw));
};

const normalizeMockExamCategory = (category) =>
  isMockExamCategory(category) ? "exam_prep" : String(category || "").trim();

const getResultMockExamRound = (data) =>
  getMockExamRoundFromCategory(data?.category) ||
  normalizeMockExamRound(data?.examRound);

const quizAttemptMatchesExamRound = (data, category, examRound) => {
  if (!isMockExamCategory(category)) return true;
  if (!examRound) return true;
  return getResultMockExamRound(data) === examRound;
};

const collectMatchingQuizAttemptDocsByClass = async ({
  collectionRef,
  unitId,
  category,
  examRound,
  className,
  normalizedClassId,
}) => {
  const snapshots = await Promise.all(
    ["class", "studentClass"].map((classField) =>
      collectionRef
        .where(classField, "==", className)
        .get()
        .catch((error) => {
          console.warn("Failed to query quiz attempts by class field.", {
            collectionPath: collectionRef.path,
            classField,
            className,
            errorMessage: String(error?.message || "query-failed"),
          });
          return null;
        }),
    ),
  );
  const docsByPath = new Map();
  snapshots.forEach((snapshot) => {
    snapshot?.forEach((docSnap) => {
      docsByPath.set(docSnap.ref.path, docSnap);
    });
  });

  return Array.from(docsByPath.values()).filter((docSnap) => {
    const data = docSnap.data() || {};
    return (
      String(data.unitId || "").trim() === unitId &&
      normalizeMockExamCategory(data.category) === category &&
      quizAttemptMatchesExamRound(data, category, examRound) &&
      quizAttemptMatchesClass(data, normalizedClassId)
    );
  });
};

const runWithConcurrency = async (items, limit, worker) => {
  const safeItems = Array.isArray(items) ? items : [];
  const safeLimit = Math.max(1, Number(limit) || 1);
  const results = new Array(safeItems.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(safeLimit, safeItems.length) },
    async () => {
      while (nextIndex < safeItems.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        results[currentIndex] = await worker(
          safeItems[currentIndex],
          currentIndex,
        );
      }
    },
  );
  await Promise.all(workers);
  return results;
};

const collectMatchingQuizAttemptDocsByUidChunks = async ({
  collectionRef,
  studentUids,
  unitId,
  category,
  examRound,
}) => {
  const uidList = Array.from(
    new Set(
      Array.from(studentUids || [])
        .map((uid) => String(uid || "").trim())
        .filter(Boolean),
    ),
  );
  if (!uidList.length) return [];

  const uidChunks = [];
  for (let index = 0; index < uidList.length; index += 10) {
    uidChunks.push(uidList.slice(index, index + 10));
  }

  const snapshots = await runWithConcurrency(uidChunks, 4, (uidChunk) =>
    collectionRef
      .where("uid", "in", uidChunk)
      .get()
      .catch((error) => {
        console.warn("Failed to query quiz attempts by uid chunk.", {
          collectionPath: collectionRef.path,
          uidCount: uidChunk.length,
          errorMessage: String(error?.message || "query-failed"),
        });
        return null;
      }),
  );

  const docsByPath = new Map();
  const uidSet = new Set(uidList);
  snapshots.forEach((snapshot) => {
    snapshot?.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const uid = String(data.uid || "").trim();
      if (
        !uidSet.has(uid) ||
        String(data.unitId || "").trim() !== unitId ||
        normalizeMockExamCategory(data.category) !== category ||
        !quizAttemptMatchesExamRound(data, category, examRound)
      ) {
        return;
      }
      docsByPath.set(docSnap.ref.path, docSnap);
    });
  });

  return Array.from(docsByPath.values());
};

const filterExistingRefs = async (refs) => {
  const uniqueRefs = Array.from(
    new Map(refs.filter(Boolean).map((ref) => [ref.path, ref])).values(),
  );
  const existingRefs = [];
  for (let index = 0; index < uniqueRefs.length; index += 100) {
    const snapshotBatch = await Promise.all(
      uniqueRefs
        .slice(index, index + 100)
        .map((ref) => ref.get().catch(() => null)),
    );
    snapshotBatch.forEach((snapshot, snapshotIndex) => {
      if (!snapshot?.exists) return;
      existingRefs.push(uniqueRefs[index + snapshotIndex]);
    });
  }
  return existingRefs;
};

const resetAssessmentAttemptsByClassHandler = onCall(
  { region: REGION, timeoutSeconds: 180 },
  async (request) => {
    const { uid, email } = await assertQuizManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    if (uid && email) {
      throw new HttpsError(
        "failed-precondition",
        "This legacy reset endpoint was retired by W6A.",
        {
          reason: "ASSESSMENT_LEGACY_RESET_RETIRED",
          replacement: "resetAssessmentAttemptsByClassV2",
        },
      );
    }
    const { year, semester } = assertYearSemester(request.data || {});
    const unitId = String(request.data?.unitId || "").trim();
    const category = String(request.data?.category || "").trim();
    const classId = String(request.data?.classId || "").trim();
    const examRound =
      isMockExamCategory(category) && request.data?.examRound
        ? normalizeMockExamRound(request.data.examRound)
        : "";

    if (!unitId || !category || !classId) {
      throw new HttpsError(
        "invalid-argument",
        "unitId, category, and classId are required.",
      );
    }

    const [grade, className] = classId
      .split("-")
      .map((value) => normalizeSchoolToken(value));
    const normalizedClassId = buildQuizClassId(grade, className);
    if (!normalizedClassId) {
      throw new HttpsError(
        "invalid-argument",
        "classId must follow the {grade}-{class} format.",
      );
    }

    const semesterRoot = getSemesterRoot(year, semester);
    const auditRef = db.collection(`${semesterRoot}/quiz_reset_audits`).doc();
    await auditRef.set({
      actorUid: uid,
      actorEmail: email,
      unitId,
      category,
      ...(examRound ? { examRound } : {}),
      requestedClassId: classId,
      resolvedClassId: normalizedClassId,
      status: "started",
      startedAt: FieldValue.serverTimestamp(),
    });

    try {
      const userQueryCombos = [
        ["studentGrade", "studentClass"],
        ["studentGrade", "class"],
        ["grade", "studentClass"],
        ["grade", "class"],
      ];
      const userSnapshots = await Promise.all(
        userQueryCombos.map(([gradeField, classField]) =>
          db
            .collection("users")
            .where(gradeField, "==", grade)
            .where(classField, "==", className)
            .get()
            .catch(() => null),
        ),
      );

      const studentUids = new Set();
      userSnapshots.forEach((snapshot) => {
        snapshot?.forEach((docSnap) => {
          const profile = docSnap.data() || {};
          if (!isQuizStudentProfile(profile)) return;
          const profileClassId = buildQuizClassId(
            profile.studentGrade || profile.grade,
            profile.studentClass || profile.class,
          );
          if (profileClassId === normalizedClassId) {
            studentUids.add(docSnap.id);
          }
        });
      });

      const quizResultsCollection = db.collection(
        `${semesterRoot}/quiz_results`,
      );
      const quizSubmissionsCollection = db.collection(
        `${semesterRoot}/quiz_submissions`,
      );
      const resultRefs = [];
      const submissionRefs = [];
      const pointTransactionRefs = [];
      const affectedStudentUids = new Set();

      const [
        classResultDocs,
        classSubmissionDocs,
        uidResultDocs,
        uidSubmissionDocs,
      ] = await Promise.all([
        collectMatchingQuizAttemptDocsByClass({
          collectionRef: quizResultsCollection,
          unitId,
          category,
          examRound,
          className,
          normalizedClassId,
        }),
        collectMatchingQuizAttemptDocsByClass({
          collectionRef: quizSubmissionsCollection,
          unitId,
          category,
          examRound,
          className,
          normalizedClassId,
        }),
        collectMatchingQuizAttemptDocsByUidChunks({
          collectionRef: quizResultsCollection,
          studentUids,
          unitId,
          category,
          examRound,
        }),
        collectMatchingQuizAttemptDocsByUidChunks({
          collectionRef: quizSubmissionsCollection,
          studentUids,
          unitId,
          category,
          examRound,
        }),
      ]);

      [...uidResultDocs, ...classResultDocs].forEach((docSnap) => {
        const data = docSnap.data() || {};
        const studentUid = String(data.uid || "").trim();
        if (!studentUid) return;
        resultRefs.push(docSnap.ref);
        affectedStudentUids.add(studentUid);

        const sourceId = `quiz-result-${docSnap.id}`;
        pointTransactionRefs.push(
          db.doc(
            `${getPointCollectionPath(year, semester, "point_transactions")}/${buildActivityTransactionId(studentUid, "quiz", sourceId)}`,
          ),
        );
        pointTransactionRefs.push(
          db.doc(
            `${getPointCollectionPath(year, semester, "point_transactions")}/${buildActivityTransactionId(studentUid, "quiz_bonus", sourceId)}`,
          ),
        );
      });

      [...uidSubmissionDocs, ...classSubmissionDocs].forEach((docSnap) => {
        const data = docSnap.data() || {};
        const studentUid = String(data.uid || "").trim();
        if (!studentUid) return;
        submissionRefs.push(docSnap.ref);
        affectedStudentUids.add(studentUid);
      });

      const existingPointTransactionRefsPromise =
        filterExistingRefs(pointTransactionRefs);
      const [
        deletedQuizResultCount,
        deletedSubmissionCount,
        existingPointTransactionRefs,
      ] = await Promise.all([
        commitDeleteRefsInChunks(resultRefs),
        commitDeleteRefsInChunks(submissionRefs),
        existingPointTransactionRefsPromise,
      ]);
      const deletedPointTransactionCount = await commitDeleteRefsInChunks(
        existingPointTransactionRefs,
      );

      const affectedStudentList = Array.from(affectedStudentUids);
      const pointPolicy = await db.runTransaction((transaction) =>
        loadPolicy(transaction, year, semester),
      );
      const walletRebuildErrors = [];
      await runWithConcurrency(affectedStudentList, 6, async (studentUid) => {
        try {
          await rebuildQuizResetWallet({
            year,
            semester,
            uid: studentUid,
            rankPolicy: pointPolicy.rankPolicy,
          });
        } catch (error) {
          walletRebuildErrors.push({
            uid: studentUid,
            errorMessage: String(
              error?.message || "wallet-rebuild-failed",
            ).slice(0, 160),
          });
          console.error("Failed to rebuild wallet after quiz reset.", {
            uid: studentUid,
            year,
            semester,
            error,
          });
        }
      });
      const recalculatedWalletCount =
        affectedStudentList.length - walletRebuildErrors.length;

      if (deletedPointTransactionCount > 0) {
        await markWisHallOfFameDirtySafely(year, semester);
      }

      await auditRef.set(
        {
          status: "completed",
          targetStudentCount: studentUids.size,
          affectedStudentCount: affectedStudentList.length,
          deletedQuizResultCount,
          deletedSubmissionCount,
          deletedPointTransactionCount,
          recalculatedWalletCount,
          walletRebuildErrorCount: walletRebuildErrors.length,
          walletRebuildErrors: walletRebuildErrors.slice(0, 20),
          completedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      console.info("Assessment attempts reset for class.", {
        actorUid: uid,
        year,
        semester,
        unitId,
        category,
        ...(examRound ? { examRound } : {}),
        classId: normalizedClassId,
        targetStudentCount: studentUids.size,
        affectedStudentCount: affectedStudentList.length,
        deletedQuizResultCount,
        deletedSubmissionCount,
        deletedPointTransactionCount,
        recalculatedWalletCount,
        walletRebuildErrorCount: walletRebuildErrors.length,
      });

      return {
        classId: normalizedClassId,
        ...(examRound ? { examRound } : {}),
        targetStudentCount: studentUids.size,
        affectedStudentCount: affectedStudentList.length,
        deletedQuizResultCount,
        deletedSubmissionCount,
        deletedPointTransactionCount,
        recalculatedWalletCount,
        walletRebuildErrorCount: walletRebuildErrors.length,
      };
    } catch (error) {
      await auditRef
        .set(
          {
            status: "failed",
            errorMessage: String(error?.message || "reset-failed").slice(
              0,
              240,
            ),
            completedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        )
        .catch(() => undefined);
      throw error;
    }
  },
);

exports.resetAssessmentAttemptsByClass = resetAssessmentAttemptsByClassHandler;
exports.resetQuizAttemptsForClass = resetAssessmentAttemptsByClassHandler;

const buildWalletBase = (uid, profile) => ({
  uid,
  studentName: String(
    profile.studentName ||
      profile.name ||
      profile.displayName ||
      profile.customName ||
      profile.nickname ||
      "",
  ).trim(),
  grade: String(profile.studentGrade || profile.grade || "").trim(),
  class: String(profile.studentClass || profile.class || "").trim(),
  number: String(profile.studentNumber || profile.number || "").trim(),
});

const ensureWallet = async (transaction, year, semester, uid, profile) => {
  const walletRef = db.doc(getPointWalletPath(year, semester, uid));
  const walletSnap = await transaction.get(walletRef);
  if (walletSnap.exists) {
    return {
      ref: walletRef,
      wallet: walletSnap.data(),
    };
  }

  const wallet = {
    ...buildWalletBase(uid, profile),
    balance: 0,
    earnedTotal: 0,
    rankEarnedTotal: 0,
    spentTotal: 0,
    adjustedTotal: 0,
    rankSnapshot: null,
    lastTransactionAt: null,
  };
  return {
    ref: walletRef,
    wallet,
  };
};

const loadPolicy = async (transaction, year, semester) => {
  const policyRef = db.doc(getPointPolicyPath(year, semester));
  const policySnap = await transaction.get(policyRef);
  if (!policySnap.exists) {
    return getDefaultPointPolicy();
  }

  return normalizePointPolicy(policySnap.data() || {});
};

const createTransactionPayload = ({
  uid,
  type,
  activityType,
  delta,
  balanceAfter,
  sourceId,
  sourceLabel,
  policyId,
  createdBy,
  targetMonth,
  targetDate,
}) => ({
  uid,
  type,
  activityType: activityType || type,
  delta,
  balanceAfter,
  sourceId,
  sourceLabel: String(sourceLabel || "").trim(),
  policyId: String(policyId || ""),
  createdBy,
  targetMonth: String(targetMonth || "").trim(),
  targetDate: String(targetDate || "").trim(),
  createdAt: FieldValue.serverTimestamp(),
});

const getLessonCorePointTimestampMs = (value) => {
  if (!value) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (Number(value.seconds || 0) || Number(value.nanoseconds || 0)) {
    return (
      Number(value.seconds || 0) * 1000 +
      Math.floor(Number(value.nanoseconds || 0) / 1000000)
    );
  }
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : 0;
};

const getLessonUpdatedAtMs = (lesson = {}) =>
  Math.max(
    getLessonCorePointTimestampMs(lesson.updatedAt),
    getLessonCorePointTimestampMs(lesson.createdAt),
  );

const getLatestLessonsByUnitIdForCorePoints = (lessons = []) => {
  const latestByUnitId = new Map();
  [...lessons]
    .sort(
      (left, right) => getLessonUpdatedAtMs(right) - getLessonUpdatedAtMs(left),
    )
    .forEach((lesson) => {
      const unitId = String(lesson?.unitId || "").trim();
      if (!unitId || latestByUnitId.has(unitId)) return;
      latestByUnitId.set(unitId, lesson);
    });
  return Array.from(latestByUnitId.values());
};

const isStudentVisibleLessonForCorePoints = (lesson = {}, classId = "") =>
  lesson.isVisibleToStudents !== false && !lesson.deletedAt &&
  (lesson.assignedClassIds === undefined ||
    (Array.isArray(lesson.assignedClassIds) &&
      (lesson.assignedClassIds.length === 0 || lesson.assignedClassIds.includes(classId))));

const normalizeLessonCorePointIds = (lesson = {}) => {
  const rawHighlights = Array.isArray(lesson.worksheetExamHighlights)
    ? lesson.worksheetExamHighlights
    : [];
  return rawHighlights
    .map((item, index) => {
      const widthRatio = Math.max(0, Number(item?.widthRatio || 0));
      const heightRatio = Math.max(0, Number(item?.heightRatio || 0));
      if (widthRatio <= 0 || heightRatio <= 0) return "";
      return String(item?.id || "").trim() || `exam-highlight-${index + 1}`;
    })
    .filter(Boolean);
};

const readEffectiveVisibleLessonCorePointCatalog = async (
  transaction,
  year,
  semester,
  classId,
) => {
  const scopedSnapshot = await transaction.get(
    db.collection(`${getSemesterRoot(year, semester)}/lessons`),
  );
  const scopedLessons = getLatestLessonsByUnitIdForCorePoints(
    scopedSnapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...(docSnap.data() || {}),
    })),
  );
  return scopedLessons
    .filter((lesson) => isStudentVisibleLessonForCorePoints(lesson, classId))
    .map((lesson) => ({
      unitId: String(lesson.unitId || "").trim(),
      title: String(lesson.title || "").trim(),
      corePointIds: normalizeLessonCorePointIds(lesson),
    }))
    .filter((lesson) => lesson.unitId && lesson.corePointIds.length > 0);
};

const getLessonCorePointCompletion = async (
  transaction,
  year,
  semester,
  uid,
  classId,
) => {
  const catalog = await readEffectiveVisibleLessonCorePointCatalog(
    transaction,
    year,
    semester,
    classId,
  );
  const progressSnapshot = await transaction.get(
    db.collection(
      `${getSemesterRoot(year, semester)}/lesson_progress/${uid}/units`,
    ),
  );
  const progressByUnitId = new Map(
    progressSnapshot.docs.map((docSnap) => [docSnap.id, docSnap.data() || {}]),
  );
  let totalCount = 0;
  let foundCount = 0;
  const missingUnits = [];

  catalog.forEach((lesson) => {
    const corePointIdSet = new Set(lesson.corePointIds);
    const progress = progressByUnitId.get(lesson.unitId) || {};
    const foundIds = Array.isArray(progress.corePointFinds)
      ? progress.corePointFinds
          .map((value) => String(value || "").trim())
          .filter((value) => value && corePointIdSet.has(value))
      : [];
    const uniqueFoundCount = new Set(foundIds).size;
    totalCount += lesson.corePointIds.length;
    foundCount += uniqueFoundCount;
    const missingCount = Math.max(
      0,
      lesson.corePointIds.length - uniqueFoundCount,
    );
    if (missingCount > 0) {
      missingUnits.push({
        unitId: lesson.unitId,
        title: lesson.title,
        missingCount,
      });
    }
  });

  return {
    totalCount,
    foundCount: Math.min(foundCount, totalCount),
    remainingCount: Math.max(0, totalCount - foundCount),
    complete: totalCount > 0 && foundCount >= totalCount,
    unitCount: catalog.length,
    missingUnits,
    catalogHash: commandGateway.sha256(
      commandGateway.canonicalize(
        catalog.map((lesson) => ({
          unitId: lesson.unitId,
          corePointIds: lesson.corePointIds,
        })),
      ),
    ),
  };
};

const LESSON_CORE_POINT_COMMAND_TYPES = Object.freeze({
  RECORD_FIND: "recordLessonCorePointFind",
  CLAIM_REWARD: "claimLessonCorePointReward",
});
const LESSON_CORE_POINT_REWARD_AMOUNT = 500;
const LESSON_CORE_POINT_REWARD_SOURCE_ID = "lesson-core-points-all";
const LESSON_CORE_POINT_RECENT_LEDGER_LIMIT = 100;
const LESSON_CORE_POINT_COMMAND_ID_PATTERN =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9A-HJKMNP-TV-Z]{26})$/i;

const normalizeLessonCorePointCommandText = (value, label, maxLength) => {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    !value ||
    value.length > maxLength ||
    value.includes("/")
  ) {
    throw new HttpsError("invalid-argument", `${label} is invalid.`, {
      reason: "LESSON_CORE_POINT_PAYLOAD_INVALID",
      field: label,
    });
  }
  return value;
};

const normalizeLessonCorePointCommand = (data) => {
  const commandId = String(data?.commandId || "").trim();
  const commandType = String(data?.commandType || "").trim();
  if (!LESSON_CORE_POINT_COMMAND_ID_PATTERN.test(commandId)) {
    throw new HttpsError("invalid-argument", "commandId is invalid.", {
      reason: "LESSON_CORE_POINT_COMMAND_ID_INVALID",
    });
  }
  if (!Object.values(LESSON_CORE_POINT_COMMAND_TYPES).includes(commandType)) {
    throw new HttpsError(
      "invalid-argument",
      "Unsupported lesson core point command.",
      {
        reason: "LESSON_CORE_POINT_COMMAND_UNSUPPORTED",
      },
    );
  }
  const rawPayload = data?.payload;
  if (
    !rawPayload ||
    typeof rawPayload !== "object" ||
    Array.isArray(rawPayload)
  ) {
    throw new HttpsError("invalid-argument", "payload is invalid.", {
      reason: "LESSON_CORE_POINT_PAYLOAD_INVALID",
    });
  }
  const allowedKeys =
    commandType === LESSON_CORE_POINT_COMMAND_TYPES.RECORD_FIND
      ? ["year", "semester", "unitId", "corePointId"]
      : ["year", "semester"];
  const unsupportedKeys = Object.keys(rawPayload).filter(
    (key) => !allowedKeys.includes(key),
  );
  if (unsupportedKeys.length > 0) {
    throw new HttpsError(
      "invalid-argument",
      "payload contains unsupported fields.",
      {
        reason: "LESSON_CORE_POINT_PAYLOAD_INVALID",
        fields: unsupportedKeys,
      },
    );
  }
  const year = String(rawPayload.year || "").trim();
  const semester = String(rawPayload.semester || "").trim();
  if (!/^\d{4}$/.test(year) || !/^[12]$/.test(semester)) {
    throw new HttpsError("invalid-argument", "Year and semester are invalid.", {
      reason: "LESSON_CORE_POINT_SEMESTER_INVALID",
    });
  }
  const payload = {
    year,
    semester,
    ...(commandType === LESSON_CORE_POINT_COMMAND_TYPES.RECORD_FIND
      ? {
          unitId: normalizeLessonCorePointCommandText(
            rawPayload.unitId,
            "unitId",
            180,
          ),
          corePointId: normalizeLessonCorePointCommandText(
            rawPayload.corePointId,
            "corePointId",
            180,
          ),
        }
      : {}),
  };
  return {
    commandId: commandId.toLowerCase(),
    commandType,
    payload,
    payloadHash: commandGateway.sha256(commandGateway.canonicalize(payload)),
  };
};

const serializeLessonCorePointCommandSession = (identity) => {
  const revision = String(identity?.session?.sessionRevision || "");
  return {
    ref: identity?.sessionRef?.path || null,
    authTime: Number(identity?.authTime || 0),
    authorityMode: String(identity?.authorityMode || ""),
    authorityGeneration: String(identity?.session?.authorityGeneration || ""),
    protocolVersion: Number(identity?.session?.protocolVersion || 0),
    revisionHash: revision ? commandGateway.sha256(revision) : null,
  };
};

const assertLessonCorePointStudent = async (request) => {
  const uid = assertAuth(request);
  const email = getAuthEmail(request);
  if (!email || email === ADMIN_EMAIL || !SCHOOL_EMAIL_PATTERN.test(email)) {
    throw new HttpsError(
      "permission-denied",
      "A student account is required.",
      {
        reason: "LESSON_CORE_POINT_STUDENT_REQUIRED",
      },
    );
  }
  const identity = await sessionAuthority.assertActiveApplicationSession(
    request,
    {
      recentAuth: false,
      highRisk: false,
    },
  );
  const profileSnapshot = await db.doc(`users/${uid}`).get();
  const profile = profileSnapshot.exists ? profileSnapshot.data() || {} : {};
  if (String(profile.role || "student").trim() !== "student") {
    throw new HttpsError(
      "permission-denied",
      "A student account is required.",
      {
        reason: "LESSON_CORE_POINT_STUDENT_REQUIRED",
      },
    );
  }
  return { uid, email, identity };
};

const assertLessonCorePointActiveScope = ({
  manifestSnapshot,
  pointerSnapshot,
  semesterId,
}) => {
  const manifest = manifestSnapshot.exists ? manifestSnapshot.data() || {} : {};
  const pointer = pointerSnapshot.exists ? pointerSnapshot.data() || {} : {};
  const pointerSemesterId = String(
    pointer.semesterId || pointer.activeSemesterId || "",
  ).trim();
  if (
    !manifestSnapshot.exists ||
    manifest.semesterId !== semesterId ||
    manifest.status !== "ACTIVE" ||
    manifest.readOnly === true ||
    !pointerSnapshot.exists ||
    Number(pointer.revision || 0) !== Number(manifest.revision || 0)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Lesson progress requires the active semester.",
      {
        reason: "LESSON_CORE_POINT_SEMESTER_NOT_ACTIVE",
      },
    );
  }
  if (pointerSemesterId !== semesterId) {
    throw new HttpsError(
      "failed-precondition",
      "Lesson progress requires the active semester.",
      {
        reason: "LESSON_CORE_POINT_SEMESTER_NOT_ACTIVE",
      },
    );
  }
  return manifest;
};

const resolveLessonCorePointActiveEnrollmentId = ({
  slotSnapshot,
  semesterId,
  uid,
}) => {
  const slot = slotSnapshot.exists ? slotSnapshot.data() || {} : {};
  const enrollmentId = String(slot.activeEnrollmentId || "").trim();
  if (
    !slotSnapshot.exists ||
    slot.semesterId !== semesterId ||
    slot.studentUid !== uid ||
    slot.status !== "ACTIVE" ||
    !enrollmentId ||
    enrollmentId.includes("/")
  ) {
    throw new HttpsError(
      "permission-denied",
      "An active enrollment is required.",
      {
        reason: "LESSON_CORE_POINT_ACTIVE_ENROLLMENT_REQUIRED",
      },
    );
  }
  return enrollmentId;
};

const assertLessonCorePointActiveEnrollment = ({
  enrollmentSnapshot,
  enrollmentId,
  semesterId,
  uid,
}) => {
  const enrollment = enrollmentSnapshot.exists
    ? enrollmentSnapshot.data() || {}
    : {};
  if (
    !enrollmentSnapshot.exists ||
    enrollment.enrollmentId !== enrollmentId ||
    enrollment.semesterId !== semesterId ||
    enrollment.studentUid !== uid ||
    enrollment.enrollmentStatus !== "ACTIVE" ||
    enrollment.readOnly === true ||
    typeof enrollment.classId !== "string" ||
    !enrollment.classId || enrollment.classId.includes("/")
  ) {
    throw new HttpsError(
      "permission-denied",
      "An active enrollment is required.",
      {
        reason: "LESSON_CORE_POINT_ACTIVE_ENROLLMENT_REQUIRED",
      },
    );
  }
  return enrollment;
};

const writeLessonCorePointCommandReceipt = ({
  transaction,
  receiptRef,
  auditRef,
  receiptId,
  command,
  actor,
  session,
  business,
  timestamp,
}) => {
  const target = business.target;
  const result = business.result;
  transaction.create(receiptRef, {
    schemaVersion: 1,
    commandId: command.commandId,
    commandType: command.commandType,
    status: "SUCCEEDED",
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: "student",
    actorCapability: `lesson:${command.commandType}`,
    target,
    payloadHash: command.payloadHash,
    payloadHashAlgorithm: "sha256",
    sourceHash: business.sourceHash,
    session,
    audit: {
      eventId: receiptId,
      ref: auditRef.path,
      eventType: "COMMAND_SUCCEEDED",
    },
    createdAt: timestamp,
    completedAt: timestamp,
    result,
    error: null,
    retryable: false,
    checkpoint: "COMMITTED",
  });
  transaction.create(auditRef, {
    schemaVersion: 1,
    eventId: receiptId,
    eventType: "COMMAND_SUCCEEDED",
    receiptRef: receiptRef.path,
    commandId: command.commandId,
    commandType: command.commandType,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: "student",
    actorCapability: `lesson:${command.commandType}`,
    target,
    payloadHash: command.payloadHash,
    sourceHash: business.sourceHash,
    result,
    createdAt: timestamp,
  });
};

const executeLessonCorePointBusinessCommand = async ({
  transaction,
  command,
  actor,
  receiptId,
  timestamp,
}) => {
  const { year, semester } = command.payload;
  const semesterId = `${year}-${semester}`;
  const manifestRef = db.doc(
    `${semesterCore.SEMESTER_MANIFEST_COLLECTION}/${semesterId}`,
  );
  const pointerRef = db.doc(semesterCore.ACTIVE_SEMESTER_POINTER_PATH);
  const enrollmentSlotRef = db.doc(
    `${archiveEnrollment.ENROLLMENT_SLOT_COLLECTION}/${archiveEnrollment.buildEnrollmentSlotId(
      semesterId,
      actor.uid,
    )}`,
  );
  const [manifestSnapshot, pointerSnapshot, enrollmentSlotSnapshot] =
    await Promise.all([
      transaction.get(manifestRef),
      transaction.get(pointerRef),
      transaction.get(enrollmentSlotRef),
    ]);
  assertLessonCorePointActiveScope({
    manifestSnapshot,
    pointerSnapshot,
    semesterId,
  });
  const activeEnrollmentId = resolveLessonCorePointActiveEnrollmentId({
    slotSnapshot: enrollmentSlotSnapshot,
    semesterId,
    uid: actor.uid,
  });
  const activeEnrollmentSnapshot = await transaction.get(
    db.doc(
      `${archiveEnrollment.SEMESTER_ENROLLMENT_COLLECTION}/${activeEnrollmentId}`,
    ),
  );
  const activeEnrollment = assertLessonCorePointActiveEnrollment({
    enrollmentSnapshot: activeEnrollmentSnapshot,
    enrollmentId: activeEnrollmentId,
    semesterId,
    uid: actor.uid,
  });
  const classroomSnapshot = await transaction.get(db.doc(
    `${archiveEnrollment.SEMESTER_CLASS_COLLECTION}/${activeEnrollment.classId}`,
  ));
  const classroom = classroomSnapshot.exists ? classroomSnapshot.data() || {} : {};
  if (classroom.classId !== activeEnrollment.classId || classroom.semesterId !== semesterId ||
    classroom.status !== "ACTIVE" || classroom.readOnly === true) {
    throw new HttpsError("permission-denied", "An active class is required.", {
      reason: "LESSON_CORE_POINT_ACTIVE_CLASS_REQUIRED",
    });
  }

  if (command.commandType === LESSON_CORE_POINT_COMMAND_TYPES.RECORD_FIND) {
    const catalog = await readEffectiveVisibleLessonCorePointCatalog(
      transaction,
      year,
      semester,
      activeEnrollment.classId,
    );
    const lesson = catalog.find(
      (item) => item.unitId === command.payload.unitId,
    );
    if (!lesson || !lesson.corePointIds.includes(command.payload.corePointId)) {
      throw new HttpsError(
        "failed-precondition",
        "The core point is not part of the current lesson.",
        {
          reason: "LESSON_CORE_POINT_NOT_CANONICAL",
        },
      );
    }
    const progressRef = db.doc(
      `${getSemesterRoot(year, semester)}/lesson_progress/${actor.uid}/units/${lesson.unitId}`,
    );
    const progressSnapshot = await transaction.get(progressRef);
    const progress = progressSnapshot.exists
      ? progressSnapshot.data() || {}
      : {};
    if (
      progressSnapshot.exists &&
      progress.userId &&
      progress.userId !== actor.uid
    ) {
      throw new HttpsError(
        "permission-denied",
        "Lesson progress ownership is invalid.",
        {
          reason: "LESSON_CORE_POINT_OWNER_MISMATCH",
        },
      );
    }
    const allowedIds = new Set(lesson.corePointIds);
    const currentIds = Array.isArray(progress.corePointFinds)
      ? [
          ...new Set(
            progress.corePointFinds
              .map((value) => String(value || "").trim())
              .filter((value) => value && allowedIds.has(value)),
          ),
        ]
      : [];
    const alreadyFound = currentIds.includes(command.payload.corePointId);
    const nextIds = alreadyFound
      ? currentIds
      : lesson.corePointIds.filter((id) =>
          new Set([...currentIds, command.payload.corePointId]).has(id),
        );
    const currentRevision = Number(progress.revision || 0);
    if (!alreadyFound) {
      transaction.set(
        progressRef,
        {
          userId: actor.uid,
          studentUid: actor.uid,
          enrollmentId: activeEnrollment.enrollmentId,
          unitId: lesson.unitId,
          corePointFinds: nextIds,
          revision: currentRevision + 1,
          updatedAt: timestamp,
          ...(nextIds.length >= lesson.corePointIds.length
            ? { corePointCompletedAt: timestamp }
            : {}),
        },
        { merge: true },
      );
    }
    return {
      target: {
        kind: "lesson-core-point-progress",
        id: `${actor.uid}:${lesson.unitId}`,
        refs: [progressRef.path],
      },
      sourceHash: commandGateway.sha256(
        commandGateway.canonicalize({
          unitId: lesson.unitId,
          corePointIds: lesson.corePointIds,
        }),
      ),
      result: {
        unitId: lesson.unitId,
        corePointId: command.payload.corePointId,
        duplicate: alreadyFound,
        foundCount: nextIds.length,
        totalCount: lesson.corePointIds.length,
        progressRevision: alreadyFound ? currentRevision : currentRevision + 1,
        settled: true,
      },
    };
  }

  const accountId = wisEconomy.accountIdFor(semesterId, actor.uid);
  await require("./wisMigrationFence").assertNativeWisWriteAllowed(db, transaction, semesterId);
  const economyRef = db.doc(
    `${wisEconomy.WIS_ECONOMY_COLLECTION}/${semesterId}`,
  );
  const accountRef = db.doc(
    `${wisEconomy.WIS_ACCOUNT_COLLECTION}/${accountId}`,
  );
  const balanceRef = db.doc(
    `${wisEconomy.WIS_BALANCE_COLLECTION}/${accountId}`,
  );
  const rankingRef = db.doc(
    `${wisEconomy.WIS_RANKING_COLLECTION}/${accountId}`,
  );
  const ledgerEntryId = `wisled_${commandGateway.sha256(
    [semesterId, accountId, "GRANT", LESSON_CORE_POINT_REWARD_SOURCE_ID].join(
      "\n",
    ),
  )}`;
  const ledgerRef = db.doc(
    `${wisEconomy.WIS_LEDGER_COLLECTION}/${ledgerEntryId}`,
  );
  const progressRootRef = db.doc(
    `${getSemesterRoot(year, semester)}/lesson_progress/${actor.uid}`,
  );
  const legacyTransactionRef = db.doc(
    `${getPointCollectionPath(year, semester, "point_transactions")}/${buildActivityTransactionId(
      actor.uid,
      "lesson_core_points",
      LESSON_CORE_POINT_REWARD_SOURCE_ID,
    )}`,
  );
  const [
    economySnapshot,
    accountSnapshot,
    ledgerSnapshot,
    progressRootSnapshot,
    legacyTransactionSnapshot,
  ] = await transaction.getAll(
    economyRef,
    accountRef,
    ledgerRef,
    progressRootRef,
    legacyTransactionRef,
  );
  const economy = economySnapshot.exists ? economySnapshot.data() || {} : {};
  const account = accountSnapshot.exists ? accountSnapshot.data() || {} : {};
  if (
    !economySnapshot.exists ||
    economy.status !== "ACTIVE_OPEN" ||
    economy.readOnly === true
  ) {
    throw new HttpsError(
      "failed-precondition",
      "The Wis economy is not open.",
      {
        reason: "LESSON_CORE_POINT_WIS_NOT_OPEN",
      },
    );
  }
  if (
    !accountSnapshot.exists ||
    account.accountId !== accountId ||
    account.semesterId !== semesterId ||
    account.studentUid !== actor.uid ||
    account.status !== "ACTIVE" ||
    account.readOnly === true
  ) {
    throw new HttpsError(
      "failed-precondition",
      "An active Wis account is required.",
      {
        reason: "LESSON_CORE_POINT_WIS_ACCOUNT_INVALID",
      },
    );
  }
  const completion = await getLessonCorePointCompletion(
    transaction,
    year,
    semester,
    actor.uid,
    activeEnrollment.classId,
  );
  if (!completion.complete) {
    throw new HttpsError(
      "failed-precondition",
      "All lesson core points must be found first.",
      {
        reason:
          completion.totalCount > 0
            ? "LESSON_CORE_POINTS_REMAINING"
            : "LESSON_CORE_POINTS_EMPTY",
        totalCount: completion.totalCount,
        foundCount: completion.foundCount,
        remainingCount: completion.remainingCount,
      },
    );
  }
  const legacySettled =
    legacyTransactionSnapshot.exists ||
    progressRootSnapshot.data()?.corePointRewardClaimed === true;
  const duplicate = ledgerSnapshot.exists || legacySettled;
  const currentBalance = Number(account.balance || 0);
  const currentEarnedTotal = Number(account.earnedTotal || 0);
  const currentRankEarnedTotal = Number(account.rankEarnedTotal || 0);
  const currentSpentTotal = Number(account.spentTotal || 0);
  const currentAdjustedTotal = Number(account.adjustedTotal || 0);
  let nextBalance = currentBalance;
  let nextEarnedTotal = currentEarnedTotal;
  let nextRankEarnedTotal = currentRankEarnedTotal;
  let nextAdjustedTotal = currentAdjustedTotal;
  let accountRevision = Number(account.revision || 0);
  if (!duplicate) {
    nextBalance = currentBalance + LESSON_CORE_POINT_REWARD_AMOUNT;
    nextEarnedTotal = currentEarnedTotal + LESSON_CORE_POINT_REWARD_AMOUNT;
    nextRankEarnedTotal =
      currentRankEarnedTotal + LESSON_CORE_POINT_REWARD_AMOUNT;
    nextAdjustedTotal = currentAdjustedTotal + LESSON_CORE_POINT_REWARD_AMOUNT;
    accountRevision += 1;
    const ledgerEntry = {
      schemaVersion: wisEconomy.WIS_SCHEMA_VERSION,
      policyVersion: wisEconomy.WIS_POLICY_VERSION,
      ledgerEntryId,
      semesterId,
      accountId,
      studentUid: actor.uid,
      type: "GRANT",
      delta: LESSON_CORE_POINT_REWARD_AMOUNT,
      balanceBefore: currentBalance,
      balanceAfter: nextBalance,
      sourceId: LESSON_CORE_POINT_REWARD_SOURCE_ID,
      reason: "전체 수업자료 핵심포인트 완주",
      actorUid: "system:lesson-core-point-reward",
      actorRole: "system",
      initiatedByUid: actor.uid,
      commandId: command.commandId,
      receiptId,
      createdAt: Timestamp.now(),
    };
    transaction.set(
      accountRef,
      {
        revision: accountRevision,
        balance: nextBalance,
        earnedTotal: nextEarnedTotal,
        rankEarnedTotal: nextRankEarnedTotal,
        spentTotal: currentSpentTotal,
        adjustedTotal: nextAdjustedTotal,
        recentLedgerEntries: [
          ledgerEntry,
          ...(Array.isArray(account.recentLedgerEntries)
            ? account.recentLedgerEntries
            : []),
        ].slice(0, LESSON_CORE_POINT_RECENT_LEDGER_LIMIT),
        updatedAt: timestamp,
        updatedBy: "system:lesson-core-point-reward",
      },
      { merge: true },
    );
    transaction.set(
      balanceRef,
      {
        schemaVersion: wisEconomy.WIS_SCHEMA_VERSION,
        policyVersion: wisEconomy.WIS_POLICY_VERSION,
        accountId,
        semesterId,
        studentUid: actor.uid,
        balance: nextBalance,
        earnedTotal: nextEarnedTotal,
        rankEarnedTotal: nextRankEarnedTotal,
        spentTotal: currentSpentTotal,
        adjustedTotal: nextAdjustedTotal,
        ledgerRevision: accountRevision,
        updatedAt: timestamp,
      },
      { merge: true },
    );
    transaction.set(
      rankingRef,
      {
        schemaVersion: wisEconomy.WIS_SCHEMA_VERSION,
        policyVersion: wisEconomy.WIS_POLICY_VERSION,
        accountId,
        semesterId,
        studentUid: actor.uid,
        displayName: account.displayName || "학생",
        balance: nextBalance,
        rankEarnedTotal: nextRankEarnedTotal,
        ledgerRevision: accountRevision,
        updatedAt: timestamp,
      },
      { merge: true },
    );
    transaction.create(ledgerRef, ledgerEntry);
    transaction.set(
      economyRef,
      {
        ledgerEntryCount: Number(economy.ledgerEntryCount || 0) + 1,
        updatedAt: timestamp,
        updatedBy: "system:lesson-core-point-reward",
      },
      { merge: true },
    );
  }
  transaction.set(
    progressRootRef,
    {
      userId: actor.uid,
      corePointRewardClaimed: true,
      corePointCompletedAt:
        progressRootSnapshot.data()?.corePointCompletedAt || timestamp,
      corePointFoundCount: completion.foundCount,
      corePointTotalCount: completion.totalCount,
      updatedAt: timestamp,
    },
    { merge: true },
  );
  return {
    target: {
      kind: "lesson-core-point-reward",
      id: ledgerEntryId,
      refs: [
        accountRef.path,
        balanceRef.path,
        rankingRef.path,
        ledgerRef.path,
        progressRootRef.path,
      ],
    },
    sourceHash: commandGateway.sha256(
      commandGateway.canonicalize({
        catalogHash: completion.catalogHash,
        foundCount: completion.foundCount,
        totalCount: completion.totalCount,
        sourceId: LESSON_CORE_POINT_REWARD_SOURCE_ID,
      }),
    ),
    result: {
      awarded: !duplicate,
      duplicate,
      settled: true,
      amount: duplicate ? 0 : LESSON_CORE_POINT_REWARD_AMOUNT,
      totalAwarded: duplicate ? 0 : LESSON_CORE_POINT_REWARD_AMOUNT,
      balance: nextBalance,
      accountRevision,
      ledgerEntryId,
      sourceId: LESSON_CORE_POINT_REWARD_SOURCE_ID,
      blockedMessage: duplicate
        ? "핵심포인트 완주 보상은 이미 반영되었습니다."
        : "",
      corePointTotalCount: completion.totalCount,
      corePointFoundCount: completion.foundCount,
      corePointRemainingCount: completion.remainingCount,
    },
  };
};

exports.executeLessonCorePointCommand = onCall(
  { region: REGION },
  async (request) => {
    const actor = await assertLessonCorePointStudent(request);
    const command = normalizeLessonCorePointCommand(request.data);
    const configured = await getCurrentConfiguredYearSemester();
    if (
      !configured ||
      configured.year !== command.payload.year ||
      configured.semester !== command.payload.semester
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Lesson progress requires the active semester.",
        {
          reason: "LESSON_CORE_POINT_SEMESTER_NOT_ACTIVE",
        },
      );
    }
    const injectResponseLoss =
      request.data?._testDropResponseAfterCommit === true;
    const injectAbortBeforeCommit =
      request.data?._testAbortBeforeCommit === true;
    const projectId = commandGateway.resolveProjectId();
    if (
      (injectResponseLoss || injectAbortBeforeCommit) &&
      !String(projectId).startsWith("demo-westory-session-")
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Command fault injection is not available.",
        {
          reason: "TEST_FAULT_INJECTION_FORBIDDEN",
        },
      );
    }
    const receiptId = commandGateway.buildReceiptId(
      actor.uid,
      command.commandType,
      command.commandId,
    );
    const receiptRef = db.doc(
      `${commandGateway.RECEIPT_COLLECTION}/${receiptId}`,
    );
    const auditRef = db.doc(`${commandGateway.AUDIT_COLLECTION}/${receiptId}`);
    const response = await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(receiptRef);
      if (existing.exists) {
        const receipt = existing.data() || {};
        if (receipt.payloadHash !== command.payloadHash) {
          throw new HttpsError(
            "already-exists",
            "commandId was used with another payload.",
            {
              reason: "LESSON_CORE_POINT_COMMAND_ID_CONFLICT",
            },
          );
        }
        return {
          commandId: command.commandId,
          commandType: command.commandType,
          status: receipt.status || "SUCCEEDED",
          replayed: true,
          result: receipt.result || null,
        };
      }
      const timestamp = FieldValue.serverTimestamp();
      const business = await executeLessonCorePointBusinessCommand({
        transaction,
        command,
        actor,
        receiptId,
        timestamp,
      });
      writeLessonCorePointCommandReceipt({
        transaction,
        receiptRef,
        auditRef,
        receiptId,
        command,
        actor,
        session: serializeLessonCorePointCommandSession(actor.identity),
        business,
        timestamp,
      });
      if (injectAbortBeforeCommit) {
        throw new HttpsError(
          "aborted",
          "The test transaction was intentionally aborted.",
          {
            reason: "TEST_COMMIT_ABORT",
          },
        );
      }
      return {
        commandId: command.commandId,
        commandType: command.commandType,
        status: "SUCCEEDED",
        replayed: false,
        result: business.result,
      };
    });
    if (response.result?.awarded) {
      await markWisHallOfFameDirtySafely(
        command.payload.year,
        command.payload.semester,
      );
    }
    if (injectResponseLoss && response.replayed === false) {
      throw new HttpsError(
        "unavailable",
        "The test response was intentionally dropped.",
        {
          reason: "TEST_RESPONSE_LOSS",
        },
      );
    }
    return response;
  },
);

const extractActivityDocumentId = (sourceId, prefix) => {
  const normalizedSourceId = String(sourceId || "").trim();
  const normalizedPrefix = `${prefix}-`;
  return normalizedSourceId.startsWith(normalizedPrefix)
    ? normalizedSourceId.slice(normalizedPrefix.length).trim()
    : "";
};

const loadQuizActivityScore = async (
  transaction,
  year,
  semester,
  uid,
  sourceId,
) => {
  const quizResultId = extractActivityDocumentId(sourceId, "quiz-result");
  if (quizResultId) {
    const quizResultRef = db.doc(
      `${getSemesterRoot(year, semester)}/quiz_results/${quizResultId}`,
    );
    const quizResultSnap = await transaction.get(quizResultRef);
    if (!quizResultSnap.exists) {
      return null;
    }
    const data = quizResultSnap.data() || {};
    if (String(data.uid || "").trim() !== uid) {
      throw new HttpsError(
        "permission-denied",
        "Quiz result does not belong to the caller.",
      );
    }
    return toNonNegativeNumber(data.score, 0);
  }

  const historyResultId = extractActivityDocumentId(
    sourceId,
    "history-classroom",
  );
  if (historyResultId) {
    const historyResultRef = db.doc(
      `${getSemesterRoot(year, semester)}/history_classroom_results/${historyResultId}`,
    );
    let historyResultSnap = await transaction.get(historyResultRef);
    if (!historyResultSnap.exists) {
      const legacyHistoryResultRef = db.doc(
        `history_classroom_results/${historyResultId}`,
      );
      historyResultSnap = await transaction.get(legacyHistoryResultRef);
    }
    if (!historyResultSnap.exists) {
      return null;
    }
    const data = historyResultSnap.data() || {};
    if (String(data.uid || "").trim() !== uid) {
      throw new HttpsError(
        "permission-denied",
        "History classroom result does not belong to the caller.",
      );
    }
    return toNonNegativeNumber(data.percent, 0);
  }

  return null;
};

const getTransactionCreatedAtMs = (docOrData) => {
  const createdAt =
    typeof docOrData?.data === "function"
      ? docOrData.data()?.createdAt
      : docOrData?.createdAt;
  return (
    Number(createdAt?.seconds || 0) * 1000 +
    Math.floor(Number(createdAt?.nanoseconds || 0) / 1000000)
  );
};

const listActivityTransactionsByType = async (
  transaction,
  year,
  semester,
  uid,
  type,
) => {
  const activityQuery = db
    .collection(getPointCollectionPath(year, semester, "point_transactions"))
    .where("uid", "==", uid)
    .where("type", "==", type);
  const activitySnapshot = await transaction.get(activityQuery);
  return sortPointTransactionDocsDesc(activitySnapshot.docs);
};

const safeDecodeURIComponent = (value) => {
  try {
    return decodeURIComponent(String(value || "").trim());
  } catch {
    return String(value || "").trim();
  }
};

const parseThinkCloudRewardSource = (sourceId) => {
  const parts = String(sourceId || "")
    .trim()
    .split(":");
  if (parts.length !== 3 || parts[0] !== "think-cloud") {
    return null;
  }

  const sessionId = String(parts[1] || "").trim();
  const responseId = String(parts[2] || "").trim();
  if (!sessionId || !responseId) {
    return null;
  }

  return {
    sessionId,
    responseId,
  };
};

const assertThinkCloudRewardSource = async (
  transaction,
  year,
  semester,
  uid,
  sourceId,
) => {
  const parsedSource = parseThinkCloudRewardSource(sourceId);
  if (!parsedSource) {
    throw new HttpsError(
      "invalid-argument",
      "Invalid think cloud reward source.",
    );
  }

  const responseRef = db.doc(
    `${getSemesterRoot(year, semester)}/think_cloud_sessions/${parsedSource.sessionId}/responses/${parsedSource.responseId}`,
  );
  const responseSnap = await transaction.get(responseRef);
  if (!responseSnap.exists) {
    throw new HttpsError("not-found", "Think cloud response does not exist.");
  }

  const responseData = responseSnap.data() || {};
  if (String(responseData.uid || "").trim() !== uid) {
    throw new HttpsError(
      "permission-denied",
      "Think cloud response does not belong to the caller.",
    );
  }

  return parsedSource;
};

const parseMapTagRewardSource = (sourceId) => {
  const parts = String(sourceId || "")
    .trim()
    .split(":");
  if (parts.length !== 4 || parts[0] !== "map-tag") {
    return null;
  }

  const mapId = safeDecodeURIComponent(parts[1]);
  const tag = safeDecodeURIComponent(parts[2]);
  const nonce = String(parts[3] || "").trim();
  if (!mapId || !tag || !nonce) {
    return null;
  }

  return {
    mapId,
    tag,
    nonce,
  };
};

const collectMapResourceTags = (resource) => {
  const rawTags = [];
  if (Array.isArray(resource?.pdfTagSections)) {
    resource.pdfTagSections.forEach((section) => {
      if (Array.isArray(section?.tags)) {
        rawTags.push(...section.tags);
      }
    });
  }
  if (Array.isArray(resource?.pdfRegions)) {
    resource.pdfRegions.forEach((region) => {
      if (Array.isArray(region?.tags)) {
        rawTags.push(...region.tags);
      }
    });
  }

  return new Set(
    rawTags.map((tag) => String(tag || "").trim()).filter(Boolean),
  );
};

const assertMapTagRewardSource = async (
  transaction,
  year,
  semester,
  sourceId,
) => {
  const parsedSource = parseMapTagRewardSource(sourceId);
  if (!parsedSource) {
    throw new HttpsError("invalid-argument", "Invalid map tag reward source.");
  }

  const scopedResourceRef = db.doc(
    `${getSemesterRoot(year, semester)}/map_resources/${parsedSource.mapId}`,
  );
  let resourceSnap = await transaction.get(scopedResourceRef);
  if (!resourceSnap.exists) {
    const legacyResourceRef = db.doc(`map_resources/${parsedSource.mapId}`);
    resourceSnap = await transaction.get(legacyResourceRef);
  }
  if (!resourceSnap.exists) {
    throw new HttpsError("not-found", "Map resource does not exist.");
  }

  const availableTags = collectMapResourceTags(resourceSnap.data() || {});
  if (!availableTags.has(parsedSource.tag)) {
    throw new HttpsError(
      "invalid-argument",
      "Map tag does not exist in the selected resource.",
    );
  }

  return parsedSource;
};

const resolveActivityReward = ({
  policy,
  activityType,
  sourceId,
  sourceLabel,
  todayKey,
  monthKey,
  score,
  includeAttendanceMonthlyBonus = false,
  attendanceMilestoneReached = null,
}) => {
  const normalizedPolicy = normalizePointPolicy(policy);
  if (!normalizedPolicy.autoRewardEnabled) {
    return {
      baseAmount: 0,
      bonusAmount: 0,
      totalAmount: 0,
      items: [],
    };
  }

  const baseAmount =
    activityType === "attendance"
      ? normalizedPolicy.attendanceDaily
      : activityType === "quiz"
        ? normalizedPolicy.quizSolve
        : activityType === "lesson"
          ? normalizedPolicy.lessonView
          : activityType === "lesson_core_points"
            ? normalizedPolicy.rewardPolicy.lessonCorePoints.enabled
              ? normalizedPolicy.rewardPolicy.lessonCorePoints.amount
              : 0
            : activityType === "think_cloud"
              ? normalizedPolicy.rewardPolicy.thinkCloud.enabled
                ? normalizedPolicy.rewardPolicy.thinkCloud.amount
                : 0
              : activityType === "map_tag"
                ? normalizedPolicy.rewardPolicy.mapTag.enabled
                  ? normalizedPolicy.rewardPolicy.mapTag.amount
                  : 0
                : normalizedPolicy.rewardPolicy.historyClassroom.enabled
                  ? normalizedPolicy.rewardPolicy.historyClassroom.amount
                  : 0;
  const normalizedSourceLabel = String(sourceLabel || "").trim();
  const items = [];

  if (baseAmount > 0) {
    items.push({
      type: activityType,
      amount: baseAmount,
      sourceId,
      sourceLabel:
        normalizedSourceLabel ||
        (activityType === "attendance"
          ? `${todayKey} 출석 체크`
          : activityType === "quiz"
            ? "문제 풀이"
            : activityType === "lesson"
              ? "수업 자료 확인"
              : activityType === "lesson_core_points"
                ? "핵심포인트 완주"
                : activityType === "think_cloud"
                  ? "생각모아 참여"
                  : activityType === "map_tag"
                    ? "지도 태그 탐색"
                    : "역사교실 제출 완료"),
      targetMonth: activityType === "attendance" ? monthKey : "",
      targetDate: activityType === "attendance" ? todayKey : "",
    });
  }

  if (
    activityType === "attendance" &&
    includeAttendanceMonthlyBonus &&
    normalizedPolicy.attendanceMonthlyBonus > 0
  ) {
    items.push({
      type: "attendance_monthly_bonus",
      amount: normalizedPolicy.attendanceMonthlyBonus,
      sourceId: monthKey,
      sourceLabel: `${monthKey} 월간 개근 보너스`,
      targetMonth: monthKey,
      targetDate: todayKey,
    });
  }

  if (
    activityType === "attendance" &&
    attendanceMilestoneReached &&
    normalizedPolicy.rewardPolicy.attendanceMilestoneBonus.enabled
  ) {
    const milestoneKey = String(attendanceMilestoneReached);
    const milestoneAmount = Number(
      normalizedPolicy.rewardPolicy.attendanceMilestoneBonus.amounts?.[
        milestoneKey
      ] || 0,
    );
    if (milestoneAmount > 0) {
      items.push({
        type: "attendance_milestone_bonus",
        amount: milestoneAmount,
        sourceId: `attendance-milestone-${attendanceMilestoneReached}`,
        sourceLabel: `출석 ${attendanceMilestoneReached}회 달성 보너스`,
        targetMonth: monthKey,
        targetDate: todayKey,
      });
    }
  }

  if (
    activityType === "quiz" &&
    normalizedPolicy.quizBonusEnabled &&
    normalizedPolicy.quizBonusAmount > 0 &&
    Number(score || 0) >= normalizedPolicy.quizBonusThreshold
  ) {
    items.push({
      type: "quiz_bonus",
      amount: normalizedPolicy.quizBonusAmount,
      sourceId,
      sourceLabel:
        normalizedPolicy.quizBonusThreshold >= 100
          ? "문제 풀이 만점 보너스"
          : `문제 풀이 ${normalizedPolicy.quizBonusThreshold}점 이상 보너스`,
      targetMonth: "",
      targetDate: "",
    });
  }

  if (
    activityType === "history_classroom" &&
    normalizedPolicy.rewardPolicy.historyClassroomBonus.enabled &&
    normalizedPolicy.rewardPolicy.historyClassroomBonus.amount > 0 &&
    Number(score || 0) >=
      normalizedPolicy.rewardPolicy.historyClassroomBonus.thresholdScore
  ) {
    items.push({
      type: "history_classroom_bonus",
      amount: normalizedPolicy.rewardPolicy.historyClassroomBonus.amount,
      sourceId,
      sourceLabel:
        normalizedPolicy.rewardPolicy.historyClassroomBonus.thresholdScore >=
        100
          ? "역사교실 성과 보너스"
          : `역사교실 정답률 ${normalizedPolicy.rewardPolicy.historyClassroomBonus.thresholdScore}% 이상 보너스`,
      targetMonth: "",
      targetDate: "",
    });
  }

  const totalAmount = items.reduce(
    (total, item) => total + Number(item.amount || 0),
    0,
  );
  return {
    baseAmount,
    bonusAmount: Math.max(0, totalAmount - Math.max(0, baseAmount)),
    totalAmount,
    items,
  };
};

const sortPointTransactionDocsDesc = (docs) =>
  [...docs].sort((a, b) => {
    const aCreatedAt = a.data()?.createdAt || null;
    const bCreatedAt = b.data()?.createdAt || null;
    const secondGap =
      Number(bCreatedAt?.seconds || 0) - Number(aCreatedAt?.seconds || 0);
    if (secondGap !== 0) return secondGap;
    return (
      Number(bCreatedAt?.nanoseconds || 0) -
      Number(aCreatedAt?.nanoseconds || 0)
    );
  });

const normalizeQuizCorrectionAnswer = (value) =>
  String(value ?? "")
    .replace(/\s+/g, "")
    .trim();

const quizDetailMatchesQuestion = (detail, questionDocId, questionId) => {
  const detailQuestionId = String(detail?.id ?? detail?.qid ?? "").trim();
  if (!detailQuestionId) return false;
  return detailQuestionId === questionDocId || detailQuestionId === questionId;
};

const commitQuizCorrectionWrites = async (writes) => {
  for (let index = 0; index < writes.length; index += 400) {
    const batch = db.batch();
    writes.slice(index, index + 400).forEach(({ ref, payload }) => {
      batch.set(ref, payload, { merge: true });
    });
    await batch.commit();
  }
};

const awardQuizCorrectionBonus = async ({
  year,
  semester,
  uid,
  resultId,
  score,
}) => {
  const sourceId = `quiz-result-${resultId}`;
  let profile = {};
  try {
    ({ profile } = await ensureStudentProfile(uid));
  } catch (error) {
    console.warn(
      "Awarding quiz correction bonus without an active user profile.",
      {
        uid,
        resultId,
        errorMessage: String(error?.message || "profile-missing"),
      },
    );
  }

  return db.runTransaction(async (transaction) => {
    const policy = await loadPolicy(transaction, year, semester);
    if (
      !policy.quizBonusEnabled ||
      Number(policy.quizBonusAmount || 0) <= 0 ||
      Number(score || 0) < Number(policy.quizBonusThreshold || 100)
    ) {
      return { awarded: false, amount: 0, duplicate: false };
    }

    const transactionId = buildActivityTransactionId(
      uid,
      "quiz_bonus",
      sourceId,
    );
    const txRef = db.doc(
      `${getPointCollectionPath(year, semester, "point_transactions")}/${transactionId}`,
    );
    const existingTx = await transaction.get(txRef);
    if (existingTx.exists) {
      return { awarded: false, amount: 0, duplicate: true, transactionId };
    }

    const { ref: walletRef, wallet } = await ensureWallet(
      transaction,
      year,
      semester,
      uid,
      profile,
    );
    const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
      transaction,
      year,
      semester,
      uid,
      wallet,
    );
    const amount = Number(policy.quizBonusAmount || 0);
    const nextBalance = Number(wallet.balance || 0) + amount;
    const nextEarnedTotal = Number(wallet.earnedTotal || 0) + amount;
    const nextRankEarnedTotal = currentRankEarnedTotal + amount;

    transaction.set(
      walletRef,
      {
        ...buildWalletBase(uid, profile),
        balance: nextBalance,
        earnedTotal: nextEarnedTotal,
        ...buildWalletRankState(nextRankEarnedTotal, policy.rankPolicy),
        spentTotal: Number(wallet.spentTotal || 0),
        adjustedTotal: Number(wallet.adjustedTotal || 0),
        lastTransactionAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.set(
      txRef,
      createTransactionPayload({
        uid,
        type: "quiz_bonus",
        delta: amount,
        balanceAfter: nextBalance,
        sourceId,
        sourceLabel: "Quiz correction bonus",
        policyId: "current",
        createdBy: "system:quiz-correction",
      }),
    );

    return { awarded: true, amount, duplicate: false, transactionId };
  });
};

exports.recalculateQuizResultsAfterQuestionCorrection = onCall(
  { region: REGION, timeoutSeconds: 180, memory: "512MiB" },
  async (request) => {
    const { uid } = await assertQuizManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    if (uid) {
      throw new HttpsError(
        "failed-precondition",
        "Submitted assessment results are immutable in W6A.",
        {
          reason: "ASSESSMENT_RESULT_RECALCULATION_RETIRED",
          replacement: "publish a new assessment definition revision",
        },
      );
    }
    const { year, semester } = assertYearSemester(request.data || {});
    const questionDocId = String(request.data?.questionDocId || "").trim();
    const questionId = String(request.data?.questionId || "").trim();

    if (!questionDocId && !questionId) {
      throw new HttpsError(
        "invalid-argument",
        "questionDocId or questionId is required.",
      );
    }

    const questionRef = questionDocId
      ? db.doc(
          `${getSemesterRoot(year, semester)}/quiz_questions/${questionDocId}`,
        )
      : null;
    const questionSnap = questionRef ? await questionRef.get() : null;
    if (questionRef && !questionSnap.exists) {
      throw new HttpsError("not-found", "Question does not exist.");
    }

    const question = questionSnap?.data?.() || {};
    const nextAnswer = normalizeQuizCorrectionAnswer(question.answer);
    if (!nextAnswer) {
      throw new HttpsError("failed-precondition", "Question answer is empty.");
    }

    const quizResultsSnap = await db
      .collection(`${getSemesterRoot(year, semester)}/quiz_results`)
      .get();
    const writes = [];
    const bonusTargets = [];
    let improvedAnswerCount = 0;

    quizResultsSnap.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const details = Array.isArray(data.details) ? data.details : [];
      if (!details.length) return;

      let changed = false;
      const nextDetails = details.map((detail) => {
        if (!quizDetailMatchesQuestion(detail, questionDocId, questionId)) {
          return detail;
        }
        if (detail?.correct === true) return detail;

        const studentAnswer = normalizeQuizCorrectionAnswer(
          detail?.u ?? detail?.userAnswer ?? detail?.answer,
        );
        if (!studentAnswer || studentAnswer !== nextAnswer) return detail;

        changed = true;
        improvedAnswerCount += 1;
        return {
          ...detail,
          correct: true,
          correctedByAnswerKey: true,
        };
      });

      if (!changed) return;

      const totalCount = nextDetails.length;
      const correctCount = nextDetails.filter(
        (detail) => detail?.correct === true,
      ).length;
      const previousScore = Math.max(0, Number(data.score || 0));
      const nextScore = totalCount
        ? Math.round((correctCount / totalCount) * 100)
        : 0;
      const resultUid = String(data.uid || "").trim();

      writes.push({
        ref: docSnap.ref,
        payload: {
          details: nextDetails,
          score: nextScore,
          correctedAt: FieldValue.serverTimestamp(),
          correctedBy: uid,
          correctionMeta: {
            questionDocId,
            questionId,
            previousScore,
            nextScore,
            reason: "answer_key_correction",
          },
        },
      });

      if (resultUid && nextScore > previousScore) {
        bonusTargets.push({
          uid: resultUid,
          resultId: docSnap.id,
          score: nextScore,
        });
      }
    });

    await commitQuizCorrectionWrites(writes);

    let bonusAwardedCount = 0;
    let bonusAmount = 0;
    for (const target of bonusTargets) {
      const bonusResult = await awardQuizCorrectionBonus({
        year,
        semester,
        uid: target.uid,
        resultId: target.resultId,
        score: target.score,
      });
      if (bonusResult.awarded) {
        bonusAwardedCount += 1;
        bonusAmount += Number(bonusResult.amount || 0);
      }
    }

    if (bonusAwardedCount > 0) {
      await markWisHallOfFameDirtySafely(year, semester);
    }

    return {
      scannedResultCount: quizResultsSnap.size,
      updatedResultCount: writes.length,
      improvedAnswerCount,
      bonusAwardedCount,
      bonusAmount,
      hallOfFameDirty: bonusAwardedCount > 0,
    };
  },
);

exports.ensureWisHallOfFame = onCall({ region: REGION }, async (request) => {
  await assertAllowedWestoryUser(request);
  throw new HttpsError(
    "failed-precondition",
    "이전 위스 명예의 전당 갱신 경로는 종료되었습니다.",
    {
      reason: "CLIENT_UPDATE_REQUIRED",
      replacement: "rebuildWisProjection",
    },
  );

  /* istanbul ignore next -- 이전 번들 진단을 위해 한 Wave 동안 보존한 비활성 구현 */
  const forceRefresh = request.data?.force === true;
  const { year, semester } = await resolveHallOfFameTargetYearSemester(
    request.data,
    {
      preferConfiguredCurrent: forceRefresh,
      source: forceRefresh ? "manual" : "ensure",
    },
  );
  const snapshotRef = db.doc(getWisHallOfFamePath(year, semester));
  const snapshot = await snapshotRef.get();
  const data = snapshot.exists ? snapshot.data() || {} : null;

  if (forceRefresh) {
    await assertHallOfFameManager(request);
    return refreshWisHallOfFameOrThrowHttps(year, semester, {
      source: "manual",
    });
  }

  return {
    ensured: false,
    available: snapshot.exists,
    stale: isWisHallOfFameSnapshotStale(data),
    snapshotKey: String(data?.snapshotKey || "").trim(),
    snapshotVersion: Number(
      data?.snapshotVersion || WIS_HALL_OF_FAME_SNAPSHOT_VERSION,
    ),
  };
});

exports.markNotificationsRead = onCall({ region: REGION }, async (request) => {
  const { uid } = await assertAllowedWestoryUser(request);
  const { year, semester } = assertYearSemester(request.data);
  const inboxRef = db.doc(getNotificationInboxPath(year, semester, uid));
  const unreadSnap = await db
    .collection(getNotificationItemsPath(year, semester, uid))
    .where("readAt", "==", null)
    .limit(100)
    .get();

  const batch = db.batch();
  unreadSnap.docs.forEach((docSnap) => {
    batch.set(
      docSnap.ref,
      { readAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  });
  batch.set(
    inboxRef,
    {
      uid,
      unreadCount: 0,
      lastReadAt: FieldValue.serverTimestamp(),
      lastBroadcastReadAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  await batch.commit();

  return { updatedCount: unreadSnap.size };
});

exports.clearNotifications = onCall({ region: REGION }, async (request) => {
  const { uid } = await assertAllowedWestoryUser(request);
  const { year, semester } = assertYearSemester(request.data);
  const inboxRef = db.doc(getNotificationInboxPath(year, semester, uid));
  let deletedCount = 0;

  while (true) {
    const snap = await db
      .collection(getNotificationItemsPath(year, semester, uid))
      .limit(450)
      .get();
    if (snap.empty) break;

    const batch = db.batch();
    snap.docs.forEach((docSnap) => {
      batch.delete(docSnap.ref);
      deletedCount += 1;
    });
    batch.set(
      inboxRef,
      {
        uid,
        unreadCount: 0,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    await batch.commit();
  }

  await inboxRef.set(
    {
      uid,
      unreadCount: 0,
      lastBroadcastReadAt: FieldValue.serverTimestamp(),
      broadcastClearedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  return { deletedCount };
});

const deleteNotificationQueryBatch = async (querySnapshot) => {
  if (querySnapshot.empty) return 0;
  const batch = db.batch();
  querySnapshot.docs.forEach((docSnap) => batch.delete(docSnap.ref));
  await batch.commit();
  return querySnapshot.size;
};

const cleanupSemesterNotifications = async (year, semester, cutoff) => {
  const inboxRefs = await db
    .collection(getPointCollectionPath(year, semester, "notification_inboxes"))
    .listDocuments();
  let deletedCount = 0;

  for (const inboxRef of inboxRefs) {
    while (true) {
      const oldItems = await inboxRef
        .collection("items")
        .where("createdAt", "<", cutoff)
        .limit(400)
        .get();
      const deleted = await deleteNotificationQueryBatch(oldItems);
      deletedCount += deleted;
      if (!deleted) break;
    }
  }

  while (true) {
    const oldBroadcasts = await db
      .collection(getBroadcastNotificationsPath(year, semester))
      .where("createdAt", "<", cutoff)
      .limit(400)
      .get();
    const deleted = await deleteNotificationQueryBatch(oldBroadcasts);
    deletedCount += deleted;
    if (!deleted) break;
  }

  return deletedCount;
};

exports.cleanupOldNotifications = onSchedule(
  {
    region: REGION,
    schedule: "25 3 * * *",
    timeZone: "Asia/Seoul",
  },
  async () => {
    const configSnap = await db.doc("site_settings/config").get();
    const config = configSnap.data() || {};
    const year = String(config.year || "").trim();
    const semester = String(config.semester || "").trim();
    if (!year || !semester) {
      console.warn(
        "Skipped notification cleanup because site_settings/config is missing year/semester.",
      );
      return;
    }

    const cutoff = Timestamp.fromMillis(
      Date.now() - NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    const deletedCount = await cleanupSemesterNotifications(
      year,
      semester,
      cutoff,
    );
    console.info(`Cleaned up ${deletedCount} old notification documents.`);
  },
);

exports.createManagedNotifications = onCall(
  { region: REGION },
  async (request) => {
    const { year, semester } = assertYearSemester(request.data);
    const recipientMode = String(
      request.data?.recipientMode || "explicit",
    ).trim();
    const type = sanitizeNotificationText(
      request.data?.type,
      80,
      "system_notice",
    );
    const allowedTypes = new Set([
      "history_classroom_assigned",
      "lesson_worksheet_published",
      "privacy_policy_updated",
      "performance_score_signature_rejected",
      "question_replied",
      "system_notice",
    ]);
    if (!allowedTypes.has(type)) {
      throw new HttpsError(
        "invalid-argument",
        "Unsupported notification type.",
      );
    }
    const isPerformanceScoreSignatureRejected =
      type === "performance_score_signature_rejected";
    const manager = isPerformanceScoreSignatureRejected
      ? await assertPerformanceScoreManager(request)
      : await assertNotificationManager(request);
    if (isPerformanceScoreSignatureRejected) {
      const recipientUids = uniqueNonEmptyStrings(
        request.data?.recipientUids,
        2,
      );
      if (recipientMode !== "explicit" || recipientUids.length !== 1) {
        throw new HttpsError(
          "invalid-argument",
          "Performance score signature rejection notifications require exactly one explicit student recipient.",
        );
      }
    }

    if (recipientMode === "all_students") {
      const result = await createBroadcastNotification(year, semester, {
        type,
        title: request.data?.title,
        body: request.data?.body,
        targetUrl: request.data?.targetUrl,
        entityType: request.data?.entityType,
        entityId: request.data?.entityId,
        priority: request.data?.priority,
        dedupeKey: request.data?.dedupeKey,
        actorUid: manager.uid,
        templateValues: request.data?.templateValues,
      });
      return {
        createdCount: result.created ? 1 : 0,
        recipientCount: 1,
        broadcast: true,
      };
    }

    const recipientUids = uniqueNonEmptyStrings(
      request.data?.recipientUids,
      300,
    );
    if (!recipientUids.length) {
      return { createdCount: 0, recipientCount: 0 };
    }

    const results = await createUserNotifications(
      year,
      semester,
      recipientUids,
      {
        type,
        title: request.data?.title,
        body: request.data?.body,
        targetUrl: request.data?.targetUrl,
        entityType: request.data?.entityType,
        entityId: request.data?.entityId,
        priority: request.data?.priority,
        dedupeKey: request.data?.dedupeKey,
        actorUid: manager.uid,
        templateValues: request.data?.templateValues,
      },
    );

    return {
      createdCount: results.filter((result) => result.created).length,
      recipientCount: recipientUids.length,
    };
  },
);

const normalizeHistoryClassroomAnswerText = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLocaleLowerCase("ko-KR");

const normalizeHistoryClassroomAnswersForWrite = (answers) => {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(answers)
      .map(([key, value]) => [String(key || "").trim(), String(value ?? "")])
      .filter(([key]) => key)
      .slice(0, 200),
  );
};

const normalizeHistoryClassroomBlanksForScoring = (blanks) =>
  Array.isArray(blanks)
    ? blanks
        .map((blank, index) => ({
          id: String(blank?.id || `blank-${index + 1}`).trim(),
          page: Math.max(1, Number(blank?.page) || 1),
          answer: String(blank?.answer ?? "").trim(),
        }))
        .filter((blank) => blank.id)
    : [];

const collectHistoryClassroomAssignedUidsForFunction = (assignment) =>
  Array.from(
    new Set([
      ...(Array.isArray(assignment?.targetStudentUids)
        ? assignment.targetStudentUids
            .map((uid) => String(uid || "").trim())
            .filter(Boolean)
        : []),
      ...(String(assignment?.targetStudentUid || "").trim()
        ? [String(assignment.targetStudentUid || "").trim()]
        : []),
      ...(assignment?.targetStudentAccessMap &&
      typeof assignment.targetStudentAccessMap === "object"
        ? Object.entries(assignment.targetStudentAccessMap)
            .filter(([, allowed]) => allowed === true)
            .map(([uid]) => String(uid || "").trim())
            .filter(Boolean)
        : []),
    ]),
  );

const buildHistoryClassroomServerScore = (assignment, answers) => {
  const blanks = normalizeHistoryClassroomBlanksForScoring(assignment?.blanks);
  const checks = blanks.map((blank, index) => {
    const studentAnswer = String(answers[blank.id] ?? "");
    const correctAnswer = String(blank.answer ?? "");
    return {
      blankId: blank.id,
      blankNumber: index + 1,
      page: blank.page,
      studentAnswer,
      correctAnswer,
      correct:
        normalizeHistoryClassroomAnswerText(studentAnswer) ===
        normalizeHistoryClassroomAnswerText(correctAnswer),
    };
  });
  const score = checks.filter((check) => check.correct).length;
  const total = checks.length;
  return {
    checks,
    score,
    total,
    percent: total > 0 ? Math.round((score / total) * 100) : 0,
  };
};

const loadHistoryClassroomAssignmentForSubmit = async (
  year,
  semester,
  assignmentId,
) => {
  const semesterRef = db.doc(
    `${getSemesterRoot(year, semester)}/history_classrooms/${assignmentId}`,
  );
  let snap = await semesterRef.get();
  if (!snap.exists) {
    snap = await db.doc(`history_classrooms/${assignmentId}`).get();
  }
  if (!snap.exists) {
    throw new HttpsError(
      "not-found",
      "History classroom assignment does not exist.",
    );
  }
  return {
    id: snap.id,
    data: snap.data() || {},
  };
};

const getHistoryClassroomExemptionCollectionPath = (year, semester) =>
  `${getSemesterRoot(year, semester)}/history_classroom_exemptions`;

const getHistoryClassroomExemptionRequestCollectionPath = (year, semester) =>
  `${getSemesterRoot(year, semester)}/history_classroom_exemption_requests`;

const sanitizeHistoryClassroomText = (value, maxLength, fallback = "") =>
  sanitizeNotificationText(value, maxLength, fallback);

const getHistoryClassroomProfileSnapshot = (uid, profile = {}) => ({
  uid,
  studentName: sanitizeHistoryClassroomText(profile.name, 40, "학생"),
  studentGrade: sanitizeHistoryClassroomText(
    profile.studentGrade || profile.grade,
    8,
  ),
  studentClass: sanitizeHistoryClassroomText(
    profile.studentClass || profile.class,
    8,
  ),
  studentNumber: sanitizeHistoryClassroomText(
    profile.studentNumber || profile.number,
    8,
  ),
});

const assertHistoryClassroomStudent = async (request) => {
  const { uid, email } = await assertAllowedWestoryUser(request);
  const { profile } = await getUserProfile(uid);
  if (String(profile?.role || "").trim() !== "student") {
    throw new HttpsError(
      "permission-denied",
      "student permission is required.",
    );
  }
  return { uid, email, profile };
};

const assertHistoryClassroomAssignmentForStudent = (assignmentData, uid) => {
  if (assignmentData.deletedAt) {
    throw new HttpsError(
      "failed-precondition",
      "History classroom assignment was deleted.",
    );
  }
  if (assignmentData.isPublished !== true) {
    throw new HttpsError(
      "failed-precondition",
      "History classroom assignment is not published.",
    );
  }
  if (
    !collectHistoryClassroomAssignedUidsForFunction(assignmentData).includes(
      uid,
    )
  ) {
    throw new HttpsError(
      "permission-denied",
      "History classroom assignment is not assigned to the caller.",
    );
  }
};

const resolveClassScopeFromHistoryClassroomInput = (data = {}) => {
  const scope =
    data.classScope && typeof data.classScope === "object"
      ? data.classScope
      : {};
  const requestedClassId = String(data.classId || scope.classId || "").trim();
  let grade = String(
    data.targetGrade || data.grade || scope.targetGrade || scope.grade || "",
  ).trim();
  let className = String(
    data.targetClass ||
      data.className ||
      data.class ||
      scope.targetClass ||
      scope.className ||
      scope.class ||
      "",
  ).trim();

  if (requestedClassId && (!grade || !className)) {
    const [classIdGrade, classIdClass] = requestedClassId
      .split("-")
      .map((value) => normalizeSchoolToken(value));
    grade = grade || classIdGrade || "";
    className = className || classIdClass || "";
  }

  const normalizedClassId = buildQuizClassId(grade, className);
  if (!normalizedClassId) return null;
  const [normalizedGrade, normalizedClassName] = normalizedClassId.split("-");
  return {
    grade: normalizedGrade,
    className: normalizedClassName,
    classId: normalizedClassId,
  };
};

const resolveHistoryClassroomExemptionRecipientProfiles = async (data = {}) => {
  const isGrantableStudentProfile = (profile = {}) => {
    const role = String(profile?.role || "").trim();
    return role !== "teacher" && role !== "staff";
  };
  const explicitUids = uniqueNonEmptyStrings(
    data.recipientUids || data.studentUids || data.targetUids,
    300,
  );
  if (explicitUids.length) {
    const entries = [];
    for (let index = 0; index < explicitUids.length; index += 50) {
      const batch = await Promise.all(
        explicitUids.slice(index, index + 50).map(async (uid) => {
          const { profile } = await getUserProfile(uid);
          return { uid, profile };
        }),
      );
      entries.push(...batch);
    }
    return entries.filter(({ profile }) => isGrantableStudentProfile(profile));
  }

  const classScope = resolveClassScopeFromHistoryClassroomInput(data);
  if (!classScope) {
    throw new HttpsError(
      "invalid-argument",
      "recipientUids or class scope is required.",
    );
  }

  const userQueryCombos = [
    ["studentGrade", "studentClass"],
    ["studentGrade", "class"],
    ["grade", "studentClass"],
    ["grade", "class"],
  ];
  const snapshots = await Promise.all(
    userQueryCombos.map(([gradeField, classField]) =>
      db
        .collection("users")
        .where(gradeField, "==", classScope.grade)
        .where(classField, "==", classScope.className)
        .get()
        .catch(() => null),
    ),
  );
  const profilesByUid = new Map();
  snapshots.forEach((snapshot) => {
    snapshot?.forEach((docSnap) => {
      const profile = docSnap.data() || {};
      if (!isGrantableStudentProfile(profile)) return;
      const profileClassId = buildQuizClassId(
        profile.studentGrade || profile.grade,
        profile.studentClass || profile.class,
      );
      if (profileClassId === classScope.classId) {
        profilesByUid.set(docSnap.id, { uid: docSnap.id, profile });
      }
    });
  });
  return Array.from(profilesByUid.values()).slice(0, 300);
};

const createHistoryClassroomExemptionRequestedNotifications = async (
  year,
  semester,
  input,
) => {
  const requestId = sanitizeHistoryClassroomText(input.requestId, 160);
  if (!requestId) return [];

  const recipients = await resolveTeacherNotificationRecipientUids();
  const studentName = sanitizeHistoryClassroomText(
    input.studentName,
    40,
    "학생",
  );
  const assignmentTitle = sanitizeHistoryClassroomText(
    input.assignmentTitle,
    80,
    "역사교실",
  );

  return createUserNotifications(year, semester, recipients, {
    type: "history_classroom_exemption_requested",
    title: "역사교실 면제권 사용 요청",
    body: `${studentName} 학생이 ${assignmentTitle} 면제권 사용을 요청했습니다.`,
    targetUrl: `/teacher/quiz/history-classroom?panel=exemption-requests&requestId=${encodeURIComponent(requestId)}`,
    entityType: "history_classroom_exemption_request",
    entityId: requestId,
    actorUid: input.actorUid,
    priority: "high",
    dedupeKey: `history_classroom_exemption_requested:${year}:${semester}:${requestId}`,
    templateValues: {
      studentName,
      assignmentTitle,
    },
  });
};

const createHistoryClassroomExemptionReviewedNotification = async (
  year,
  semester,
  input,
) => {
  const requestId = sanitizeHistoryClassroomText(input.requestId, 160);
  const recipientUid = sanitizeHistoryClassroomText(input.recipientUid, 160);
  if (!requestId || !recipientUid) return { created: false, recipientUid };

  const approved = input.approved === true;
  const assignmentTitle = sanitizeHistoryClassroomText(
    input.assignmentTitle,
    80,
    "역사교실",
  );
  const statusLabel = approved ? "승인" : "반려";

  return createUserNotification(year, semester, recipientUid, {
    type: "history_classroom_exemption_reviewed",
    title: "역사교실 면제권 처리",
    body: `${assignmentTitle} 면제권 사용 요청이 ${statusLabel} 처리되었습니다.`,
    targetUrl: "/student/history-classroom",
    entityType: "history_classroom_exemption_request",
    entityId: requestId,
    actorUid: input.actorUid,
    priority: approved ? "normal" : "high",
    dedupeKey: `history_classroom_exemption_reviewed:${year}:${semester}:${requestId}:${approved ? "approved" : "rejected"}`,
    templateValues: {
      assignmentTitle,
      statusLabel,
    },
  });
};

const createHistoryClassroomExemptionGrantedNotifications = async (
  year,
  semester,
  grants,
) => {
  const grantItems = Array.isArray(grants) ? grants : [];
  const results = [];

  await runInChunks(grantItems, 20, async (grant) => {
    const uid = sanitizeHistoryClassroomText(grant?.uid, 160);
    const exemptionId = sanitizeHistoryClassroomText(grant?.exemptionId, 160);
    if (!uid || !exemptionId) return;

    const reason = sanitizeHistoryClassroomText(grant?.reason, 160);
    const scopeLabel = sanitizeHistoryClassroomText(grant?.grantScopeLabel, 40);
    const body = reason
      ? `역사교실 면제권이 부여되었습니다. 사유: ${reason}`
      : "역사교실 면제권이 부여되었습니다.";

    const [result] = await createUserNotifications(year, semester, [uid], {
      type: "history_classroom_exemption_granted",
      title: "역사교실 면제권이 부여되었습니다",
      body,
      targetUrl: "/student/history-classroom",
      entityType: "history_classroom_exemption",
      entityId: exemptionId,
      actorUid: grant?.actorUid,
      priority: "normal",
      dedupeKey: `history_classroom_exemption_granted:${year}:${semester}:${exemptionId}`,
      templateValues: {
        reason,
        scopeLabel,
      },
    });
    if (result) results.push(result);
  });

  return results;
};

exports.grantHistoryClassroomExemptions = onCall(
  { region: REGION },
  async (request) => {
    const manager = await assertQuizManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data);
    const reason = sanitizeHistoryClassroomText(request.data?.reason, 240);
    if (!reason) {
      throw new HttpsError("invalid-argument", "reason is required.");
    }

    const recipients = await resolveHistoryClassroomExemptionRecipientProfiles(
      request.data || {},
    );
    if (!recipients.length) {
      throw new HttpsError("not-found", "No student recipients were found.");
    }

    const grantScope =
      String(request.data?.mode || "").trim() === "class" ? "class" : "student";
    const classScope =
      grantScope === "class"
        ? resolveClassScopeFromHistoryClassroomInput(request.data || {})
        : null;
    const grantScopeLabel = classScope
      ? `${classScope.grade}-${classScope.className}`
      : "";
    const collectionPath = getHistoryClassroomExemptionCollectionPath(
      year,
      semester,
    );
    const batch = db.batch();
    const exemptionIds = [];
    const notificationGrants = [];
    recipients.forEach(({ uid, profile }) => {
      const exemptionRef = db.collection(collectionPath).doc();
      const snapshot = getHistoryClassroomProfileSnapshot(uid, profile);
      exemptionIds.push(exemptionRef.id);
      notificationGrants.push({
        uid,
        exemptionId: exemptionRef.id,
        reason,
        grantScopeLabel,
        actorUid: manager.uid,
      });
      batch.set(exemptionRef, {
        ...snapshot,
        reason,
        grantScope,
        grantScopeLabel,
        status: "available",
        grantedByUid: manager.uid,
        grantedAt: FieldValue.serverTimestamp(),
        assignmentId: "",
        exemptionRequestId: "",
        pendingRequestId: "",
        requestedAssignmentId: "",
        usedAt: null,
        usedByUid: "",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    await batch.commit();
    const notificationResults =
      await createHistoryClassroomExemptionGrantedNotifications(
        year,
        semester,
        notificationGrants,
      );

    return {
      createdCount: exemptionIds.length,
      recipientCount: recipients.length,
      notificationCreatedCount: notificationResults.filter(
        (result) => result.created,
      ).length,
      exemptionIds,
      collectionPath,
    };
  },
);

exports.revokeHistoryClassroomExemptions = onCall(
  { region: REGION },
  async (request) => {
    const manager = await assertQuizManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data);
    const exemptionIds = uniqueNonEmptyStrings(request.data?.exemptionIds, 50);
    if (!exemptionIds.length) {
      throw new HttpsError("invalid-argument", "exemptionIds are required.");
    }

    const collectionPath = getHistoryClassroomExemptionCollectionPath(
      year,
      semester,
    );
    const refs = exemptionIds.map((id) => db.doc(`${collectionPath}/${id}`));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap) => {
      if (!snap.exists) {
        throw new HttpsError(
          "not-found",
          "History classroom exemption does not exist.",
        );
      }
      const data = snap.data() || {};
      const status = String(data.status || "").trim() || "available";
      if (status !== "available" && status !== "active") {
        throw new HttpsError(
          "failed-precondition",
          "Only available history classroom exemptions can be revoked.",
        );
      }
    });

    const batch = db.batch();
    refs.forEach((ref) => {
      batch.update(ref, {
        status: "revoked",
        revokedAt: FieldValue.serverTimestamp(),
        revokedByUid: manager.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    await batch.commit();

    return {
      revokedCount: refs.length,
      exemptionIds,
    };
  },
);

exports.createHistoryClassroomExemptionRequest = onCall(
  { region: REGION },
  async (request) => {
    const { uid, profile } = await assertHistoryClassroomStudent(request);
    const { year, semester } = assertYearSemester(request.data);
    const assignmentId = sanitizeHistoryClassroomText(
      request.data?.assignmentId,
      160,
    );
    const exemptionId = sanitizeHistoryClassroomText(
      request.data?.exemptionId,
      160,
    );
    const memo = sanitizeHistoryClassroomText(request.data?.memo, 240);

    if (!assignmentId || !exemptionId) {
      throw new HttpsError(
        "invalid-argument",
        "assignmentId and exemptionId are required.",
      );
    }

    const assignment = await loadHistoryClassroomAssignmentForSubmit(
      year,
      semester,
      assignmentId,
    );
    const assignmentData = assignment.data;
    assertHistoryClassroomAssignmentForStudent(assignmentData, uid);

    const exemptionRef = db.doc(
      `${getHistoryClassroomExemptionCollectionPath(year, semester)}/${exemptionId}`,
    );
    const requestId = buildHistoryClassroomExemptionRequestId(
      year,
      semester,
      uid,
      assignment.id,
      exemptionId,
    );
    const requestRef = db.doc(
      `${getHistoryClassroomExemptionRequestCollectionPath(year, semester)}/${requestId}`,
    );
    const studentSnapshot = getHistoryClassroomProfileSnapshot(uid, profile);
    const assignmentTitle = sanitizeHistoryClassroomText(
      assignmentData.title,
      80,
      "역사교실",
    );

    const result = await db.runTransaction(async (transaction) => {
      const [exemptionSnap, requestSnap] = await Promise.all([
        transaction.get(exemptionRef),
        transaction.get(requestRef),
      ]);
      if (!exemptionSnap.exists) {
        throw new HttpsError(
          "not-found",
          "History classroom exemption does not exist.",
        );
      }
      const exemption = exemptionSnap.data() || {};
      if (String(exemption.uid || "").trim() !== uid) {
        throw new HttpsError(
          "permission-denied",
          "History classroom exemption belongs to another user.",
        );
      }
      const exemptionStatus =
        String(exemption.status || "").trim() || "available";
      if (requestSnap.exists) {
        const existing = requestSnap.data() || {};
        const existingStatus =
          String(existing.status || "").trim() || "requested";
        if (existingStatus === "requested") {
          return {
            requestId,
            exemptionId,
            assignmentId: assignment.id,
            created: false,
            duplicate: true,
            status: existingStatus,
            studentName: studentSnapshot.studentName,
            assignmentTitle,
          };
        }
        if (existingStatus === "approved") {
          throw new HttpsError(
            "failed-precondition",
            "History classroom exemption request was already approved.",
          );
        }
      }
      if (exemptionStatus !== "available") {
        throw new HttpsError(
          "failed-precondition",
          "History classroom exemption is not available.",
        );
      }

      transaction.set(requestRef, {
        uid,
        ...studentSnapshot,
        assignmentId: assignment.id,
        assignmentTitle,
        exemptionId,
        exemptionReason: sanitizeHistoryClassroomText(exemption.reason, 240),
        memo,
        status: "requested",
        year,
        semester,
        resultId: "",
        reviewedByUid: "",
        reviewReason: "",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        reviewedAt: null,
      });
      transaction.set(
        exemptionRef,
        {
          status: "requested",
          pendingRequestId: requestId,
          requestedAssignmentId: assignment.id,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      return {
        requestId,
        exemptionId,
        assignmentId: assignment.id,
        created: true,
        duplicate: false,
        status: "requested",
        studentName: studentSnapshot.studentName,
        assignmentTitle,
      };
    });

    if (result.created) {
      await createHistoryClassroomExemptionRequestedNotifications(
        year,
        semester,
        {
          requestId: result.requestId,
          studentName: result.studentName,
          assignmentTitle: result.assignmentTitle,
          actorUid: uid,
        },
      );
    }

    return result;
  },
);

exports.reviewHistoryClassroomExemptionRequest = onCall(
  { region: REGION },
  async (request) => {
    const manager = await assertQuizManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data);
    const requestId = sanitizeHistoryClassroomText(
      request.data?.requestId,
      160,
    );
    const approved =
      request.data?.approved === true ||
      String(request.data?.decision || request.data?.status || "").trim() ===
        "approved";
    const rejected =
      request.data?.approved === false ||
      String(request.data?.decision || request.data?.status || "").trim() ===
        "rejected";
    const reviewReason = sanitizeHistoryClassroomText(
      request.data?.reviewReason || request.data?.reason,
      240,
    );

    if (!requestId) {
      throw new HttpsError("invalid-argument", "requestId is required.");
    }
    if (!approved && !rejected) {
      throw new HttpsError(
        "invalid-argument",
        "approved true or false is required.",
      );
    }

    const requestRef = db.doc(
      `${getHistoryClassroomExemptionRequestCollectionPath(year, semester)}/${requestId}`,
    );
    const result = await db.runTransaction(async (transaction) => {
      const requestSnap = await transaction.get(requestRef);
      if (!requestSnap.exists) {
        throw new HttpsError(
          "not-found",
          "History classroom exemption request does not exist.",
        );
      }

      const exemptionRequest = {
        id: requestSnap.id,
        ...(requestSnap.data() || {}),
      };
      const currentStatus = String(exemptionRequest.status || "").trim();
      const nextStatus = approved ? "approved" : "rejected";
      if (currentStatus === nextStatus) {
        return {
          requestId,
          status: currentStatus,
          approved,
          duplicate: true,
          uid: String(exemptionRequest.uid || "").trim(),
          assignmentTitle: sanitizeHistoryClassroomText(
            exemptionRequest.assignmentTitle,
            80,
            "역사교실",
          ),
          resultId: String(exemptionRequest.resultId || "").trim(),
        };
      }
      if (currentStatus !== "requested") {
        throw new HttpsError(
          "failed-precondition",
          "History classroom exemption request is not reviewable.",
        );
      }

      const targetUid = String(exemptionRequest.uid || "").trim();
      const assignmentId = String(exemptionRequest.assignmentId || "").trim();
      const exemptionId = String(exemptionRequest.exemptionId || "").trim();
      if (!targetUid || !assignmentId || !exemptionId) {
        throw new HttpsError(
          "failed-precondition",
          "History classroom exemption request is incomplete.",
        );
      }

      const exemptionRef = db.doc(
        `${getHistoryClassroomExemptionCollectionPath(year, semester)}/${exemptionId}`,
      );
      const assignmentRef = db.doc(
        `${getSemesterRoot(year, semester)}/history_classrooms/${assignmentId}`,
      );
      const [exemptionSnap, semesterAssignmentSnap] = await Promise.all([
        transaction.get(exemptionRef),
        transaction.get(assignmentRef),
      ]);
      let assignmentSnap = semesterAssignmentSnap;
      if (!assignmentSnap.exists) {
        assignmentSnap = await transaction.get(
          db.doc(`history_classrooms/${assignmentId}`),
        );
      }
      if (!exemptionSnap.exists) {
        throw new HttpsError(
          "not-found",
          "History classroom exemption does not exist.",
        );
      }
      const exemption = exemptionSnap.data() || {};
      if (String(exemption.uid || "").trim() !== targetUid) {
        throw new HttpsError(
          "failed-precondition",
          "History classroom exemption owner does not match request.",
        );
      }
      if (!assignmentSnap.exists) {
        throw new HttpsError(
          "not-found",
          "History classroom assignment does not exist.",
        );
      }

      const assignmentData = assignmentSnap.data() || {};
      const assignmentTitle = sanitizeHistoryClassroomText(
        assignmentData.title || exemptionRequest.assignmentTitle,
        80,
        "역사교실",
      );
      const resultId = approved
        ? buildHistoryClassroomExemptionResultId(requestId)
        : String(exemptionRequest.resultId || "").trim();

      transaction.set(
        requestRef,
        {
          status: nextStatus,
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedByUid: manager.uid,
          reviewReason,
          resultId: approved ? resultId : "",
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      if (approved) {
        const exemptionStatus =
          String(exemption.status || "").trim() || "available";
        if (exemptionStatus === "used") {
          throw new HttpsError(
            "failed-precondition",
            "History classroom exemption was already used.",
          );
        }
        const resultRef = db.doc(
          `${getSemesterRoot(year, semester)}/history_classroom_results/${resultId}`,
        );
        transaction.set(
          exemptionRef,
          {
            status: "used",
            assignmentId,
            exemptionRequestId: requestId,
            usedAt: FieldValue.serverTimestamp(),
            usedByUid: targetUid,
            pendingRequestId: "",
            requestedAssignmentId: "",
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        transaction.set(
          resultRef,
          {
            assignmentId,
            assignmentTitle,
            uid: targetUid,
            studentName: sanitizeHistoryClassroomText(
              exemptionRequest.studentName,
              40,
              "학생",
            ),
            studentGrade: sanitizeHistoryClassroomText(
              exemptionRequest.studentGrade,
              8,
            ),
            studentClass: sanitizeHistoryClassroomText(
              exemptionRequest.studentClass,
              8,
            ),
            studentNumber: sanitizeHistoryClassroomText(
              exemptionRequest.studentNumber,
              8,
            ),
            answers: {},
            score: 0,
            total: 0,
            percent: 100,
            passThresholdPercent: Math.min(
              100,
              Math.max(0, Number(assignmentData.passThresholdPercent) || 80),
            ),
            passed: true,
            status: "passed",
            answerChecks: [],
            cancellationReason: "",
            completionSource: "exemption",
            exemptionId,
            exemptionRequestId: requestId,
            approvedByUid: manager.uid,
            approvedAt: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
          },
          { merge: false },
        );
      } else {
        transaction.set(
          exemptionRef,
          {
            status: "available",
            pendingRequestId: "",
            requestedAssignmentId: "",
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }

      return {
        requestId,
        status: nextStatus,
        approved,
        duplicate: false,
        uid: targetUid,
        assignmentTitle,
        resultId,
      };
    });

    if (!result.duplicate) {
      await createHistoryClassroomExemptionReviewedNotification(
        year,
        semester,
        {
          requestId: result.requestId,
          recipientUid: result.uid,
          assignmentTitle: result.assignmentTitle,
          approved: result.approved,
          actorUid: manager.uid,
        },
      );
    }

    return result;
  },
);

exports.submitHistoryClassroomResult = onCall(
  { region: REGION },
  async (request) => {
    const { uid } = await assertAllowedWestoryUser(request);
    if (uid) {
      throw new HttpsError(
        "failed-precondition",
        "This legacy submission endpoint was retired by W6A.",
        {
          reason: "ASSESSMENT_LEGACY_SUBMISSION_RETIRED",
          replacement: "submitAssessmentAttempt",
        },
      );
    }
    const { year, semester } = assertYearSemester(request.data);
    const assignmentId = String(request.data?.assignmentId || "").trim();
    const requestedResultId = String(request.data?.resultId || "").trim();
    const requestedStatus = String(request.data?.status || "").trim();
    const cancellationReason = String(request.data?.cancellationReason || "")
      .trim()
      .slice(0, 120);

    if (!assignmentId) {
      throw new HttpsError("invalid-argument", "Assignment id is required.");
    }
    if (
      requestedStatus &&
      !["passed", "failed", "cancelled"].includes(requestedStatus)
    ) {
      throw new HttpsError("invalid-argument", "Invalid result status.");
    }

    const assignment = await loadHistoryClassroomAssignmentForSubmit(
      year,
      semester,
      assignmentId,
    );
    const assignmentData = assignment.data;
    if (assignmentData.deletedAt) {
      throw new HttpsError(
        "failed-precondition",
        "History classroom assignment was deleted.",
      );
    }
    if (assignmentData.isPublished !== true) {
      throw new HttpsError(
        "failed-precondition",
        "History classroom assignment is not published.",
      );
    }
    if (
      !collectHistoryClassroomAssignedUidsForFunction(assignmentData).includes(
        uid,
      )
    ) {
      throw new HttpsError(
        "permission-denied",
        "History classroom assignment is not assigned to the caller.",
      );
    }

    const answers = normalizeHistoryClassroomAnswersForWrite(
      request.data?.answers,
    );
    const scoreSummary = buildHistoryClassroomServerScore(
      assignmentData,
      answers,
    );
    const { profile } = await getUserProfile(uid);
    const passThresholdPercent = Math.min(
      100,
      Math.max(0, Number(assignmentData.passThresholdPercent) || 80),
    );
    const passed =
      requestedStatus === "cancelled"
        ? false
        : scoreSummary.percent >= passThresholdPercent;
    const status =
      requestedStatus === "cancelled"
        ? "cancelled"
        : passed
          ? "passed"
          : "failed";

    const resultCollectionPath = `${getSemesterRoot(year, semester)}/history_classroom_results`;
    const resultRef = requestedResultId
      ? db.doc(`${resultCollectionPath}/${requestedResultId}`)
      : db.collection(resultCollectionPath).doc();
    const resultSnap = await resultRef.get();
    if (
      resultSnap.exists &&
      String(resultSnap.data()?.uid || "").trim() !== uid
    ) {
      throw new HttpsError(
        "permission-denied",
        "History classroom result id belongs to another user.",
      );
    }

    const resultPayload = {
      assignmentId: assignment.id,
      assignmentTitle: String(assignmentData.title || "").trim(),
      uid,
      studentName: String(profile.name || "").trim(),
      studentGrade: String(profile.grade || "").trim(),
      studentClass: String(profile.class || "").trim(),
      studentNumber: String(profile.number || "").trim(),
      answers,
      score: scoreSummary.score,
      total: scoreSummary.total,
      percent: scoreSummary.percent,
      passThresholdPercent,
      passed,
      status,
      answerChecks: scoreSummary.checks,
      cancellationReason,
      createdAt: FieldValue.serverTimestamp(),
    };

    await resultRef.set(resultPayload, { merge: false });

    let notificationCreatedCount = 0;
    let notificationRecipientCount = 0;
    if (passed) {
      try {
        const notificationResults =
          await createHistoryClassroomPassedNotifications(year, semester, {
            resultId: resultRef.id,
            assignmentTitle: resultPayload.assignmentTitle,
            studentName: resultPayload.studentName,
            percent: scoreSummary.percent,
            actorUid: uid,
          });
        notificationCreatedCount = notificationResults.filter(
          (result) => result.created,
        ).length;
        notificationRecipientCount = notificationResults.length;
      } catch (notificationError) {
        console.error(
          "Failed to create history classroom passed notifications:",
          notificationError,
        );
      }
    }

    return {
      resultId: resultRef.id,
      resultCollectionPath,
      score: scoreSummary.score,
      total: scoreSummary.total,
      percent: scoreSummary.percent,
      passed,
      status,
      answerChecks: scoreSummary.checks,
      notificationCreatedCount,
      notificationRecipientCount,
    };
  },
);

exports.notifyHistoryClassroomSubmitted = onCall(
  { region: REGION },
  async (request) => {
    const { uid } = await assertAllowedWestoryUser(request);
    const { year, semester } = assertYearSemester(request.data);
    const assignmentId = sanitizeNotificationText(
      request.data?.assignmentId,
      160,
    );
    const resultId = sanitizeNotificationText(request.data?.resultId, 160);
    const assignmentTitle = sanitizeNotificationText(
      request.data?.assignmentTitle,
      80,
      "역사교실",
    );
    const percent = Math.max(
      0,
      Math.min(100, Number(request.data?.percent || 0)),
    );
    if (!assignmentId || !resultId) {
      throw new HttpsError(
        "invalid-argument",
        "assignmentId and resultId are required.",
      );
    }

    const { profile: profileForNotification } = await getUserProfile(uid);
    const savedResult = await loadHistoryClassroomResultForNotification(
      year,
      semester,
      resultId,
    );
    if (!savedResult) {
      throw new HttpsError(
        "not-found",
        "History classroom result does not exist.",
      );
    }

    const savedResultData = savedResult.data;
    const resultUid = String(savedResultData.uid || "").trim();
    if (resultUid !== uid) {
      throw new HttpsError(
        "permission-denied",
        "History classroom result belongs to another user.",
      );
    }
    if (String(savedResultData.assignmentId || "").trim() !== assignmentId) {
      throw new HttpsError(
        "invalid-argument",
        "History classroom result does not match assignment id.",
      );
    }
    if (
      savedResultData.passed !== true &&
      String(savedResultData.status || "").trim() !== "passed"
    ) {
      return {
        createdCount: 0,
        recipientCount: 0,
        skipped: true,
        reason: "result_not_passed",
      };
    }

    const notificationResults = await createHistoryClassroomPassedNotifications(
      year,
      semester,
      {
        resultId,
        assignmentTitle: savedResultData.assignmentTitle || assignmentTitle,
        studentName: savedResultData.studentName || profileForNotification.name,
        percent: Number(savedResultData.percent || percent),
        actorUid: uid,
      },
    );

    return {
      createdCount: notificationResults.filter((result) => result.created)
        .length,
      recipientCount: notificationResults.length,
    };
  },
);

exports.notifyPerformanceScoreObjectionRequested = onCall(
  { region: REGION },
  async (request) => {
    const { uid } = await assertAllowedWestoryUser(request);
    if (uid) {
      throw new HttpsError(
        "failed-precondition",
        "Legacy performance score requests are retired in W6B.",
        {
          reason: "CLIENT_UPDATE_REQUIRED",
          replacement: "requestGradeReview via executeCommand",
        },
      );
    }
    const { year, semester } = assertYearSemester(request.data);
    const scoreIds = uniqueNonEmptyStrings(request.data?.scoreIds, 20)
      .map((scoreId) => sanitizeNotificationText(scoreId, 160))
      .filter(Boolean);
    const reason = sanitizeNotificationText(request.data?.reason, 300);
    const targetDetails = sanitizeNotificationText(
      request.data?.targetDetails,
      240,
    );
    const requestedScoreKind = normalizePerformanceScoreKind(
      request.data?.scoreKind,
    );
    if (scoreIds.length === 0) {
      throw new HttpsError("invalid-argument", "scoreIds are required.");
    }
    if (!reason) {
      throw new HttpsError("invalid-argument", "reason is required.");
    }

    const { profile } = await getUserProfile(uid);
    if (String(profile?.role || "").trim() !== "student") {
      throw new HttpsError(
        "permission-denied",
        "Only students can request performance score objections.",
      );
    }

    const records = await Promise.all(
      scoreIds.map((scoreId) =>
        loadStudentPerformanceScoreForNotification(
          uid,
          year,
          semester,
          scoreId,
          {
            scoreKind: requestedScoreKind,
          },
        ),
      ),
    );
    const objectionSaveResult = await savePerformanceScoreObjections(
      year,
      semester,
      {
        actorUid: uid,
        profile,
        records,
        reason,
        targetDetails,
      },
    );
    const savedScoreIds = new Set(objectionSaveResult.scoreIds);
    const savedRecords = records.filter((record) =>
      savedScoreIds.has(record.id),
    );
    if (savedRecords.length === 0) {
      return {
        objectionIds: [],
        objectionSavedCount: 0,
        objectionSkippedProcessedCount:
          objectionSaveResult.skippedProcessedCount,
        createdCount: 0,
        skippedCount: 0,
        recipientCount: 0,
      };
    }
    const notificationResults =
      await createPerformanceScoreObjectionRequestedNotifications(
        year,
        semester,
        {
          actorUid: uid,
          profile,
          scoreIds: objectionSaveResult.scoreIds,
          records: savedRecords,
          reason,
          targetDetails,
        },
      );

    return {
      objectionIds: objectionSaveResult.objectionIds,
      objectionSavedCount: objectionSaveResult.objectionIds.length,
      objectionSkippedProcessedCount: objectionSaveResult.skippedProcessedCount,
      createdCount: notificationResults.filter((result) => result.created)
        .length,
      skippedCount: notificationResults.filter((result) => result.skipped)
        .length,
      recipientCount: notificationResults.length,
    };
  },
);

exports.notifyPerformanceScoreAnswerSheetRequested = onCall(
  { region: REGION },
  async (request) => {
    const { uid } = await assertAllowedWestoryUser(request);
    if (uid) {
      throw new HttpsError(
        "failed-precondition",
        "Legacy answer sheet requests are retired in W6B.",
        {
          reason: "CLIENT_UPDATE_REQUIRED",
          replacement: "requestGradeReview via executeCommand",
        },
      );
    }
    const { year, semester } = assertYearSemester(request.data);
    const scoreIds = uniqueNonEmptyStrings(request.data?.scoreIds, 20)
      .map((scoreId) => sanitizeNotificationText(scoreId, 160))
      .filter(Boolean);
    const reason = sanitizeNotificationText(request.data?.reason, 300);
    const targetDetails = sanitizeNotificationText(
      request.data?.targetDetails,
      240,
    );
    const requestedScoreKind = normalizePerformanceScoreKind(
      request.data?.scoreKind,
    );
    if (scoreIds.length === 0) {
      throw new HttpsError("invalid-argument", "scoreIds are required.");
    }
    if (!reason || reason.length < 10) {
      throw new HttpsError(
        "invalid-argument",
        "A detailed reason is required.",
      );
    }

    const { profile } = await getUserProfile(uid);
    if (String(profile?.role || "").trim() !== "student") {
      throw new HttpsError(
        "permission-denied",
        "Only students can request answer sheet checks.",
      );
    }

    const records = await Promise.all(
      scoreIds.map((scoreId) =>
        loadStudentPerformanceScoreForNotification(
          uid,
          year,
          semester,
          scoreId,
          {
            scoreKind: requestedScoreKind,
            allowConfirmed: true,
          },
        ),
      ),
    );
    const requestBatchId =
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : crypto
            .createHash("sha1")
            .update(`${Date.now()}:${uid}:${scoreIds.join("|")}`)
            .digest("hex")
            .slice(0, 32);
    const requestSaveResult = await savePerformanceScoreAnswerSheetRequests(
      year,
      semester,
      {
        actorUid: uid,
        profile,
        records,
        reason,
        targetDetails,
        requestBatchId,
      },
    );
    const savedScoreIds = new Set(requestSaveResult.scoreIds);
    const savedRecords = records.filter((record) =>
      savedScoreIds.has(record.id),
    );
    if (savedRecords.length === 0) {
      return {
        requestIds: [],
        requestSavedCount: 0,
        requestSkippedPendingCount: requestSaveResult.skippedPendingCount,
        createdCount: 0,
        skippedCount: 0,
        recipientCount: 0,
      };
    }
    const notificationResults =
      await createPerformanceScoreAnswerSheetRequestedNotifications(
        year,
        semester,
        {
          actorUid: uid,
          profile,
          scoreIds: requestSaveResult.scoreIds,
          records: savedRecords,
          reason,
          targetDetails,
          requestBatchId,
        },
      );

    return {
      requestIds: requestSaveResult.requestIds,
      requestSavedCount: requestSaveResult.requestIds.length,
      requestSkippedPendingCount: requestSaveResult.skippedPendingCount,
      createdCount: notificationResults.filter((result) => result.created)
        .length,
      skippedCount: notificationResults.filter((result) => result.skipped)
        .length,
      recipientCount: notificationResults.length,
    };
  },
);

exports.reviewPerformanceScoreObjection = onCall(
  { region: REGION },
  async (request) => {
    const manager = await assertPerformanceScoreManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    if (manager.uid) {
      throw new HttpsError(
        "failed-precondition",
        "Legacy performance score review is retired in W6B.",
        {
          reason: "CLIENT_UPDATE_REQUIRED",
          replacement: "correctOfficialGrade via executeCommand",
        },
      );
    }
    const { year, semester } = assertYearSemester(request.data);
    const objectionId = sanitizeNotificationText(
      request.data?.objectionId,
      160,
    );
    const action = String(request.data?.status || "").trim();
    const reviewMemo = sanitizeNotificationText(request.data?.reviewMemo, 240);
    if (!objectionId) {
      throw new HttpsError("invalid-argument", "objectionId is required.");
    }
    if (action !== "accepted" && action !== "rejected") {
      throw new HttpsError(
        "invalid-argument",
        "status must be accepted or rejected.",
      );
    }

    const objectionRef = db.doc(
      getPerformanceScoreObjectionPath(year, semester, objectionId),
    );
    const reviewerName = sanitizeNotificationText(
      manager.profile?.teacherName ||
        manager.profile?.displayName ||
        manager.profile?.name ||
        manager.email,
      80,
      "교사",
    );

    const reviewResult = await db.runTransaction(async (transaction) => {
      const objectionSnap = await transaction.get(objectionRef);
      if (!objectionSnap.exists) {
        throw new HttpsError(
          "not-found",
          "Performance score objection does not exist.",
        );
      }

      const objection = objectionSnap.data() || {};
      const currentStatus = String(objection.status || "pending").trim();
      const recipientUid = sanitizeNotificationText(objection.uid, 160);
      if (!recipientUid) {
        throw new HttpsError(
          "failed-precondition",
          "Objection student uid is missing.",
        );
      }
      const scoreId = sanitizeNotificationText(
        objection.scoreId || objection.rosterId,
        160,
      );
      if (!scoreId) {
        throw new HttpsError(
          "failed-precondition",
          "Objection score id is missing.",
        );
      }

      if (currentStatus !== "pending") {
        if (currentStatus === action) {
          return {
            duplicate: true,
            status: currentStatus,
            recipientUid,
            scoreTitle: objection.scoreTitle,
            scoreKind: normalizePerformanceScoreKind(objection.scoreKind),
            changedScoreLabel: sanitizeNotificationText(
              objection.changedScoreLabel,
              80,
            ),
            reviewMemo: sanitizeNotificationText(objection.reviewMemo, 240),
          };
        }
        throw new HttpsError(
          "failed-precondition",
          "Performance score objection has already been reviewed.",
        );
      }

      let changedTotalScore = null;
      let changedScoreLabel = "";
      if (action === "accepted") {
        changedTotalScore = toNullablePerformanceScoreNumber(
          request.data?.changedTotalScore,
        );
        if (changedTotalScore === null) {
          throw new HttpsError(
            "invalid-argument",
            "changedTotalScore is required when accepting an objection.",
          );
        }
        const scoreRef = db.doc(
          `users/${recipientUid}/${PERFORMANCE_SCORE_USER_COLLECTION}/${scoreId}`,
        );
        const scoreSnap = await transaction.get(scoreRef);
        if (!scoreSnap.exists) {
          throw new HttpsError(
            "failed-precondition",
            "Accepted score must be saved before reviewing an objection.",
          );
        }
        const scoreData = scoreSnap.data() || {};
        if (
          String(scoreData.uid || "").trim() !== recipientUid ||
          String(scoreData.rosterId || scoreId).trim() !== scoreId ||
          String(scoreData.academicYear || "").trim() !== year ||
          String(scoreData.semester || "").trim() !== semester
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Saved performance score does not match this objection.",
          );
        }
        const savedTotalScore = toNullablePerformanceScoreNumber(
          scoreData.totalScore,
        );
        if (savedTotalScore === null || savedTotalScore !== changedTotalScore) {
          throw new HttpsError(
            "failed-precondition",
            "Accepted score must match the saved performance score.",
          );
        }
        const maxScore = toNullablePerformanceScoreNumber(
          scoreData.totalMaxScore ?? objection.totalMaxScore,
        );
        if (
          changedTotalScore < 0 ||
          (maxScore !== null && maxScore > 0 && changedTotalScore > maxScore)
        ) {
          throw new HttpsError(
            "invalid-argument",
            "changedTotalScore is outside the valid score range.",
          );
        }
        changedScoreLabel = formatPerformanceScoreLabel(
          savedTotalScore,
          maxScore,
        );
      }

      transaction.set(
        objectionRef,
        {
          status: action,
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedBy: manager.uid,
          reviewedByName: reviewerName,
          reviewMemo,
          changedTotalScore,
          changedScoreLabel,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      return {
        duplicate: false,
        status: action,
        recipientUid,
        scoreTitle: objection.scoreTitle,
        scoreKind: normalizePerformanceScoreKind(objection.scoreKind),
        changedScoreLabel,
        reviewMemo,
      };
    });

    let notificationCreated = false;
    try {
      const notificationResult =
        await createPerformanceScoreObjectionReviewedNotification(
          year,
          semester,
          {
            objectionId,
            recipientUid: reviewResult.recipientUid,
            scoreTitle: reviewResult.scoreTitle,
            scoreKind: reviewResult.scoreKind,
            status: reviewResult.status,
            changedScoreLabel: reviewResult.changedScoreLabel,
            reviewMemo: reviewResult.reviewMemo,
            actorUid: manager.uid,
          },
        );
      notificationCreated =
        notificationResult.created === true ||
        Boolean(notificationResult.notificationId);
    } catch (error) {
      console.error(
        "Failed to create performance score objection reviewed notification:",
        error,
      );
    }

    return {
      status: reviewResult.status,
      notificationCreated,
      recipientUid: reviewResult.recipientUid,
      duplicate: reviewResult.duplicate === true,
    };
  },
);

exports.saveWisHallOfFameConfig = onCall(
  { region: REGION },
  async (request) => {
    const { uid } = await assertHallOfFameManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    throw new HttpsError(
      "failed-precondition",
      "이전 위스 명예의 전당 설정 경로는 종료되었습니다.",
      {
        reason: "CLIENT_UPDATE_REQUIRED",
        replacement: "rebuildWisProjection",
      },
    );

    /* istanbul ignore next -- 이전 번들 진단을 위해 한 Wave 동안 보존한 비활성 구현 */
    const { year, semester } = await resolveHallOfFameTargetYearSemester(
      request.data,
      {
        preferConfiguredCurrent: true,
        source: "config_save",
      },
    );
    const shouldRefreshSnapshot = false;
    const hallOfFamePatch =
      request.data?.hallOfFame && typeof request.data.hallOfFame === "object"
        ? request.data.hallOfFame
        : {};
    const interfaceRef = db.doc("site_settings/interface_config");
    let normalizedHallOfFame = null;

    try {
      const interfaceSnap = await interfaceRef.get();
      const existing = interfaceSnap.exists ? interfaceSnap.data() || {} : {};
      const existingHallOfFame =
        existing?.hallOfFame && typeof existing.hallOfFame === "object"
          ? existing.hallOfFame
          : {};
      const mergedHallOfFame = {
        ...existingHallOfFame,
        ...hallOfFamePatch,
        positions: {
          ...(existingHallOfFame.positions || {}),
          ...(hallOfFamePatch.positions || {}),
          desktop: {
            ...(existingHallOfFame.positions?.desktop || {}),
            ...(hallOfFamePatch.positions?.desktop || {}),
          },
          mobile: {
            ...(existingHallOfFame.positions?.mobile || {}),
            ...(hallOfFamePatch.positions?.mobile || {}),
          },
        },
        leaderboardPanel: {
          ...(existingHallOfFame.leaderboardPanel || {}),
          ...(hallOfFamePatch.leaderboardPanel || {}),
          desktop: {
            ...(existingHallOfFame.leaderboardPanel?.desktop || {}),
            ...(hallOfFamePatch.leaderboardPanel?.desktop || {}),
          },
          mobile: {
            ...(existingHallOfFame.leaderboardPanel?.mobile || {}),
            ...(hallOfFamePatch.leaderboardPanel?.mobile || {}),
          },
        },
        publicRange: {
          ...(existingHallOfFame.publicRange || {}),
          ...(hallOfFamePatch.publicRange || {}),
        },
        recognitionPopup: {
          ...(existingHallOfFame.recognitionPopup || {}),
          ...(hallOfFamePatch.recognitionPopup || {}),
        },
      };
      normalizedHallOfFame = resolveHallOfFameInterfaceConfig(mergedHallOfFame);

      await interfaceRef.set(
        {
          hallOfFame: normalizedHallOfFame,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: uid,
        },
        { merge: true },
      );
    } catch (error) {
      console.error("Failed to save hall of fame interface config:", error);
      throw new HttpsError(
        "internal",
        "학생 화면 설정 저장 중 서버 오류가 발생했습니다.",
        { stage: "config_save" },
      );
    }

    if (shouldRefreshSnapshot) {
      try {
        await refreshWisHallOfFameOrThrowHttps(year, semester, {
          source: "config_save",
        });
      } catch (error) {
        console.error(
          "Failed to refresh wis hall of fame snapshot after config save:",
          error,
        );
        throw new HttpsError(
          "internal",
          "학생 화면 설정 저장 후 공개 랭킹 새로고침에 실패했습니다.",
          {
            stage: "snapshot_refresh",
            refreshStage: String(error?.details?.stage || "").trim(),
            refreshDetail: String(error?.details?.detail || "").trim(),
          },
        );
      }
    }

    return {
      saved: true,
      hallOfFame: normalizedHallOfFame,
    };
  },
);

exports.refreshWisHallOfFameOnSchedule = onSchedule(
  {
    region: REGION,
    schedule: "0 */4 * * *",
    timeZone: "Asia/Seoul",
  },
  async () => {
    console.log("Skipped retired legacy hall of fame refresh.", {
      reason: "CLIENT_UPDATE_REQUIRED",
      replacement: "rebuildWisProjection",
    });
    return;

    /* istanbul ignore next -- 이전 예약 작업 진단을 위해 한 Wave 동안 보존한 비활성 구현 */
    const currentYearSemester = await resolveHallOfFameTargetYearSemester(
      null,
      {
        preferConfiguredCurrent: true,
        allowMissing: true,
        source: "schedule",
      },
    );
    if (!currentYearSemester) {
      console.warn(
        "Skipped scheduled hall of fame refresh because site_settings/config is missing year/semester.",
      );
      return;
    }

    const { year, semester } = currentYearSemester;
    try {
      const snapshot = await db.doc(getWisHallOfFamePath(year, semester)).get();
      const data = snapshot.exists ? snapshot.data() || {} : null;
      if (!isWisHallOfFameSnapshotStale(data)) {
        console.log(
          "Skipped scheduled hall of fame refresh because snapshot is fresh:",
          {
            year,
            semester,
            snapshotKey: String(data?.snapshotKey || "").trim(),
            snapshotVersion: Number(
              data?.snapshotVersion || WIS_HALL_OF_FAME_SNAPSHOT_VERSION,
            ),
          },
        );
        return;
      }

      const result = await refreshWisHallOfFame(year, semester, {
        source: "schedule",
      });
      console.log("Scheduled hall of fame refresh completed:", {
        year,
        semester,
        ...result,
      });
    } catch (error) {
      const failure = normalizeHallOfFameRefreshError(error);
      console.error("Scheduled hall of fame refresh failed:", {
        year,
        semester,
        stage: failure.stage || "unknown",
        message: failure.message,
        cause: failure.cause || null,
      });
      throw error;
    }
  },
);

exports.rebuildPointWalletRankTotals = onCall(
  { region: REGION, timeoutSeconds: 540, memory: "1GiB" },
  async (request) => {
    throw new HttpsError(
      "failed-precondition",
      "이전 위스 projection 재계산 경로는 종료되었습니다.",
      {
        reason: "CLIENT_UPDATE_REQUIRED",
        replacement: "rebuildWisProjection",
      },
    );
    const manager = await assertPointManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data);
    const dryRun = request.data?.dryRun === true;
    const policySnap = await db.doc(getPointPolicyPath(year, semester)).get();
    const policy = policySnap.exists
      ? normalizePointPolicy(policySnap.data() || {})
      : getDefaultPointPolicy();
    const plan = await buildPointWalletRankBackfillPlan({
      year,
      semester,
      rankPolicy: policy.rankPolicy,
    });
    const changedWalletCount = plan.writes.length;

    if (!dryRun && changedWalletCount > 0) {
      await commitPointWalletBackfillWrites(plan.writes);
      await markWisHallOfFameDirtySafely(year, semester);
    }

    return {
      year,
      semester,
      dryRun,
      scannedWalletCount: plan.scannedWalletCount,
      scannedTransactionCount: plan.scannedTransactionCount,
      processedUidCount: plan.processedUidCount,
      updatedWalletCount: plan.updatedWalletCount,
      createdWalletCount: plan.createdWalletCount,
      changedWalletCount,
      skippedMissingProfileCount: plan.skippedMissingProfileCount,
      hallOfFameDirty: !dryRun && changedWalletCount > 0,
      actorUid: manager.uid,
    };
  },
);

exports.applyPointActivityReward = onCall(
  { region: REGION },
  async (request) => {
    throw new HttpsError(
      "failed-precondition",
      "이전 위스 자동 지급 경로는 종료되었습니다.",
      {
        reason: "CLIENT_UPDATE_REQUIRED",
        replacement: "grantWis",
      },
    );
    const { uid } = await assertAllowedWestoryUser(request);
    const { year, semester } = assertYearSemester(request.data);
    const activityType = String(request.data?.activityType || "").trim();
    const allowedTypes = [
      "attendance",
      "quiz",
      "lesson",
      "lesson_core_points",
      "think_cloud",
      "map_tag",
      "history_classroom",
    ];
    if (!allowedTypes.includes(activityType)) {
      throw new HttpsError(
        "invalid-argument",
        "Unsupported point activity type.",
      );
    }

    const sourceId =
      activityType === "attendance"
        ? getAttendanceSourceId()
        : String(request.data?.sourceId || "").trim();
    if (!sourceId) {
      throw new HttpsError(
        "invalid-argument",
        "Activity sourceId is required.",
      );
    }

    const requestedLabel = String(request.data?.sourceLabel || "").trim();
    const { profile } = await ensureStudentProfile(uid);

    const result = await db.runTransaction(async (transaction) => {
      const { ref: walletRef, wallet } = await ensureWallet(
        transaction,
        year,
        semester,
        uid,
        profile,
      );
      const policy = await loadPolicy(transaction, year, semester);
      const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
        transaction,
        year,
        semester,
        uid,
        wallet,
      );
      const todayKey = getKstDateKey();
      const monthKey = todayKey.slice(0, 7);
      const currentBalance = Number(wallet.balance || 0);
      const currentEarnedTotal = Number(wallet.earnedTotal || 0);
      const activityScore =
        activityType === "quiz" || activityType === "history_classroom"
          ? await loadQuizActivityScore(
              transaction,
              year,
              semester,
              uid,
              sourceId,
            )
          : null;
      const fallbackTransactionId = buildActivityTransactionId(
        uid,
        activityType,
        sourceId,
      );

      if (activityType === "think_cloud") {
        await assertThinkCloudRewardSource(
          transaction,
          year,
          semester,
          uid,
          sourceId,
        );
      }
      if (activityType === "map_tag") {
        await assertMapTagRewardSource(transaction, year, semester, sourceId);
      }

      let lessonCorePointCompletion = null;
      if (activityType === "lesson_core_points") {
        if (sourceId !== LESSON_CORE_POINTS_ALL_SOURCE_ID) {
          return {
            awarded: false,
            duplicate: false,
            amount: 0,
            bonusAwarded: false,
            bonusAmount: 0,
            bonusType: "",
            monthlyBonusAwarded: false,
            monthlyBonusAmount: 0,
            totalAwarded: 0,
            targetMonth: "",
            balance: currentBalance,
            transactionId: fallbackTransactionId,
            sourceId,
            policyId: "current",
            blockedReason: "legacy_unit_scope_disabled",
            blockedMessage:
              "핵심포인트 보상은 전체 수업자료를 모두 찾았을 때만 지급됩니다.",
            claimCount: 0,
            maxClaims: 1,
          };
        }

        lessonCorePointCompletion = await getLessonCorePointCompletion(
          transaction,
          year,
          semester,
          uid,
        );
        if (!lessonCorePointCompletion.complete) {
          return {
            awarded: false,
            duplicate: false,
            amount: 0,
            bonusAwarded: false,
            bonusAmount: 0,
            bonusType: "",
            monthlyBonusAwarded: false,
            monthlyBonusAmount: 0,
            totalAwarded: 0,
            targetMonth: "",
            balance: currentBalance,
            transactionId: fallbackTransactionId,
            sourceId,
            policyId: "current",
            blockedReason:
              lessonCorePointCompletion.totalCount > 0
                ? "core_points_remaining"
                : "no_core_points",
            blockedMessage:
              lessonCorePointCompletion.totalCount > 0
                ? `전체 수업자료에서 남은 핵심포인트 ${lessonCorePointCompletion.remainingCount}개`
                : "아직 찾을 수 있는 핵심포인트가 없습니다.",
            claimCount: lessonCorePointCompletion.foundCount,
            maxClaims: lessonCorePointCompletion.totalCount,
            corePointTotalCount: lessonCorePointCompletion.totalCount,
            corePointFoundCount: lessonCorePointCompletion.foundCount,
            corePointRemainingCount: lessonCorePointCompletion.remainingCount,
          };
        }
      }

      let claimCount = 0;
      if (
        activityType === "think_cloud" ||
        activityType === "map_tag" ||
        activityType === "history_classroom"
      ) {
        const activityHistory = await listActivityTransactionsByType(
          transaction,
          year,
          semester,
          uid,
          activityType,
        );
        const latestActivityDoc = activityHistory[0] || null;
        claimCount = activityHistory.length;
        const rewardRule =
          activityType === "think_cloud"
            ? policy.rewardPolicy.thinkCloud
            : activityType === "map_tag"
              ? policy.rewardPolicy.mapTag
              : policy.rewardPolicy.historyClassroom;
        const maxClaims = Number(rewardRule?.maxClaims || 0);
        if (maxClaims > 0 && claimCount >= maxClaims) {
          return {
            awarded: false,
            duplicate: true,
            amount: 0,
            bonusAwarded: false,
            bonusAmount: 0,
            bonusType: "",
            monthlyBonusAwarded: false,
            monthlyBonusAmount: 0,
            totalAwarded: 0,
            targetMonth: "",
            balance: currentBalance,
            transactionId: fallbackTransactionId,
            sourceId,
            policyId: "current",
            blockedReason: "max_claims_reached",
            blockedMessage: `누적 최대 ${maxClaims}회까지 적립됩니다.`,
            claimCount,
            maxClaims,
          };
        }

        const latestCreatedAtMs = getTransactionCreatedAtMs(latestActivityDoc);
        const cooldownHours = Math.max(
          1,
          Number(rewardRule?.cooldownHours || 24),
        );
        const cooldownMs = cooldownHours * 60 * 60 * 1000;
        const nextEligibleAtMs = latestCreatedAtMs
          ? latestCreatedAtMs + cooldownMs
          : 0;
        if (nextEligibleAtMs && nextEligibleAtMs > Date.now()) {
          return {
            awarded: false,
            duplicate: true,
            amount: 0,
            bonusAwarded: false,
            bonusAmount: 0,
            bonusType: "",
            monthlyBonusAwarded: false,
            monthlyBonusAmount: 0,
            totalAwarded: 0,
            targetMonth: "",
            balance: currentBalance,
            transactionId: fallbackTransactionId,
            sourceId,
            policyId: "current",
            blockedReason: "cooldown_active",
            blockedMessage: `${cooldownHours}시간마다 1회만 적립됩니다.`,
            nextEligibleAt: new Date(nextEligibleAtMs).toISOString(),
            claimCount,
            maxClaims,
          };
        }
      }

      let includeAttendanceMonthlyBonus = false;
      let attendanceMilestoneReached = null;
      if (
        activityType === "attendance" &&
        Number(policy.attendanceMonthlyBonus || 0) > 0 &&
        isLastDayOfMonth()
      ) {
        const attendanceQuery = db
          .collection(
            getPointCollectionPath(year, semester, "point_transactions"),
          )
          .where("uid", "==", uid)
          .where("type", "==", "attendance")
          .where("targetMonth", "==", monthKey);
        const attendanceSnapshot = await transaction.get(attendanceQuery);
        const attendanceDateSet = new Set(
          attendanceSnapshot.docs
            .map((doc) => String(doc.data().targetDate || "").trim())
            .filter(Boolean),
        );
        attendanceDateSet.add(todayKey);
        includeAttendanceMonthlyBonus =
          attendanceDateSet.size >= getDaysInMonthFromMonthKey(monthKey);
      }

      if (
        activityType === "attendance" &&
        policy.rewardPolicy.attendanceMilestoneBonus.enabled
      ) {
        const attendanceScope = `${year}_${semester}`;
        const attendanceDocQuery = db
          .collection(`users/${uid}/attendance`)
          .where("scope", "==", attendanceScope);
        const attendanceDocSnapshot = await transaction.get(attendanceDocQuery);
        const attendanceDateSet = new Set(
          attendanceDocSnapshot.docs
            .map((doc) => String(doc.data()?.date || "").trim())
            .filter(Boolean),
        );
        attendanceDateSet.add(todayKey);
        const attendanceCount = attendanceDateSet.size;
        const milestoneCandidates = [50, 100, 200, 300];
        attendanceMilestoneReached =
          milestoneCandidates.find(
            (milestone) =>
              attendanceCount === milestone &&
              Number(
                policy.rewardPolicy.attendanceMilestoneBonus.amounts?.[
                  String(milestone)
                ] || 0,
              ) > 0,
          ) || null;
        claimCount = attendanceCount;
      }

      const rewardPlan = resolveActivityReward({
        policy,
        activityType,
        sourceId,
        sourceLabel: requestedLabel,
        todayKey,
        monthKey,
        score: activityScore,
        includeAttendanceMonthlyBonus,
        attendanceMilestoneReached,
      });

      const rewardDocs = [];
      for (const item of rewardPlan.items.filter(
        (candidate) => Number(candidate.amount || 0) > 0,
      )) {
        const transactionId = buildActivityTransactionId(
          uid,
          item.type,
          item.sourceId,
        );
        const ref = db.doc(
          `${getPointCollectionPath(year, semester, "point_transactions")}/${transactionId}`,
        );
        const snap = await transaction.get(ref);
        rewardDocs.push({
          item,
          ref,
          snap,
          transactionId,
        });
      }

      const newRewardDocs = rewardDocs.filter(({ snap }) => !snap.exists);
      const baseRewardDoc =
        newRewardDocs.find(({ item }) => item.type === activityType) || null;
      const newBonusDocs = newRewardDocs.filter(
        ({ item }) => item.type !== activityType,
      );
      const awardedBaseAmount = baseRewardDoc
        ? Number(baseRewardDoc.item.amount || 0)
        : 0;
      const bonusAmount = newBonusDocs.reduce(
        (total, { item }) => total + Number(item.amount || 0),
        0,
      );
      const totalAwarded = newRewardDocs.reduce(
        (total, { item }) => total + Number(item.amount || 0),
        0,
      );
      const monthlyBonusAmount = newBonusDocs
        .filter(({ item }) => item.type === "attendance_monthly_bonus")
        .reduce((total, { item }) => total + Number(item.amount || 0), 0);
      const bonusType = newBonusDocs[0]?.item.type || "";
      const resolvedFallbackTransactionId =
        rewardDocs[0]?.transactionId || fallbackTransactionId;

      if (totalAwarded <= 0) {
        if (
          activityType === "lesson_core_points" &&
          rewardDocs.length > 0 &&
          lessonCorePointCompletion?.complete
        ) {
          transaction.set(
            db.doc(`${getSemesterRoot(year, semester)}/lesson_progress/${uid}`),
            {
              userId: uid,
              corePointRewardClaimed: true,
              corePointCompletedAt: FieldValue.serverTimestamp(),
              corePointFoundCount: lessonCorePointCompletion.foundCount,
              corePointTotalCount: lessonCorePointCompletion.totalCount,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }
        return {
          awarded: false,
          duplicate: rewardDocs.length > 0,
          amount: 0,
          bonusAwarded: false,
          bonusAmount: 0,
          bonusType: "",
          monthlyBonusAwarded: false,
          monthlyBonusAmount: 0,
          totalAwarded: 0,
          targetMonth: activityType === "attendance" ? monthKey : "",
          balance: currentBalance,
          transactionId: resolvedFallbackTransactionId,
          sourceId,
          policyId: "current",
          blockedReason: rewardDocs.length > 0 ? "duplicate_source" : "",
          blockedMessage:
            rewardDocs.length > 0 ? "이미 지급된 기록입니다." : "",
          claimCount,
          maxClaims:
            activityType === "think_cloud"
              ? Number(policy.rewardPolicy.thinkCloud.maxClaims || 0)
              : activityType === "map_tag"
                ? Number(policy.rewardPolicy.mapTag.maxClaims || 0)
                : activityType === "lesson_core_points"
                  ? lessonCorePointCompletion?.totalCount || 1
                  : 0,
          corePointTotalCount: lessonCorePointCompletion?.totalCount || 0,
          corePointFoundCount: lessonCorePointCompletion?.foundCount || 0,
          corePointRemainingCount:
            lessonCorePointCompletion?.remainingCount || 0,
        };
      }

      const nextBalance = currentBalance + totalAwarded;
      const nextRankEarnedTotal = currentRankEarnedTotal + totalAwarded;
      const nextEarnedTotal = currentEarnedTotal + totalAwarded;

      transaction.set(
        walletRef,
        {
          ...buildWalletBase(uid, profile),
          balance: nextBalance,
          earnedTotal: nextEarnedTotal,
          ...buildWalletRankState(nextRankEarnedTotal, policy.rankPolicy),
          spentTotal: Number(wallet.spentTotal || 0),
          adjustedTotal: Number(wallet.adjustedTotal || 0),
          lastTransactionAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      let runningBalance = currentBalance;
      newRewardDocs.forEach(({ item, ref }) => {
        runningBalance += Number(item.amount || 0);
        transaction.set(
          ref,
          createTransactionPayload({
            uid,
            type: item.type,
            delta: Number(item.amount || 0),
            balanceAfter: runningBalance,
            sourceId: item.sourceId,
            sourceLabel: item.sourceLabel,
            policyId: "current",
            createdBy: "system:auto",
            targetMonth: item.targetMonth,
            targetDate: item.targetDate,
          }),
        );
      });

      if (
        activityType === "lesson_core_points" &&
        lessonCorePointCompletion?.complete
      ) {
        transaction.set(
          db.doc(`${getSemesterRoot(year, semester)}/lesson_progress/${uid}`),
          {
            userId: uid,
            corePointRewardClaimed: true,
            corePointCompletedAt: FieldValue.serverTimestamp(),
            corePointFoundCount: lessonCorePointCompletion.foundCount,
            corePointTotalCount: lessonCorePointCompletion.totalCount,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }

      return {
        awarded: true,
        duplicate: false,
        amount: awardedBaseAmount,
        bonusAwarded: bonusAmount > 0,
        bonusAmount,
        bonusType,
        monthlyBonusAwarded: monthlyBonusAmount > 0,
        monthlyBonusAmount,
        totalAwarded,
        targetMonth: activityType === "attendance" ? monthKey : "",
        balance: nextBalance,
        transactionId:
          baseRewardDoc?.transactionId ||
          newRewardDocs[0]?.transactionId ||
          resolvedFallbackTransactionId,
        sourceId,
        policyId: "current",
        blockedReason: "",
        blockedMessage: "",
        claimCount:
          activityType === "attendance"
            ? claimCount
            : claimCount + (baseRewardDoc ? 1 : 0),
        maxClaims:
          activityType === "think_cloud"
            ? Number(policy.rewardPolicy.thinkCloud.maxClaims || 0)
            : activityType === "map_tag"
              ? Number(policy.rewardPolicy.mapTag.maxClaims || 0)
              : activityType === "lesson_core_points"
                ? lessonCorePointCompletion?.totalCount || 1
                : 0,
        corePointTotalCount: lessonCorePointCompletion?.totalCount || 0,
        corePointFoundCount: lessonCorePointCompletion?.foundCount || 0,
        corePointRemainingCount: lessonCorePointCompletion?.remainingCount || 0,
      };
    });

    if (result.awarded) {
      await markWisHallOfFameDirtySafely(year, semester);
    }
    return result;
  },
);

exports.createPointPurchaseRequest = onCall(
  { region: REGION },
  async (request) => {
    throw new HttpsError(
      "failed-precondition",
      "이전 위스 구매 경로는 종료되었습니다.",
      {
        reason: "CLIENT_UPDATE_REQUIRED",
        replacement: "placeWisOrder",
      },
    );
    const { uid } = await assertAllowedWestoryUser(request);
    const { year, semester } = assertYearSemester(request.data);
    const productId = String(request.data?.productId || "").trim();
    const requestKey = String(request.data?.requestKey || "").trim();
    const memo = String(request.data?.memo || "").trim();
    if (!productId || !requestKey) {
      throw new HttpsError(
        "invalid-argument",
        "productId and requestKey are required.",
      );
    }

    const { profile } = await ensureStudentProfile(uid);

    const result = await db.runTransaction(async (transaction) => {
      const { ref: walletRef, wallet } = await ensureWallet(
        transaction,
        year,
        semester,
        uid,
        profile,
      );
      const policy = await loadPolicy(transaction, year, semester);
      const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
        transaction,
        year,
        semester,
        uid,
        wallet,
      );
      const productRef = db.doc(
        `${getPointCollectionPath(year, semester, "point_products")}/${productId}`,
      );
      const productSnap = await transaction.get(productRef);
      if (!productSnap.exists) {
        throw new HttpsError("not-found", "Point product does not exist.");
      }

      const product = { id: productSnap.id, ...(productSnap.data() || {}) };
      const productPrice = toNonNegativeNumber(product.price, 0);
      const productStock = Math.max(
        0,
        Math.floor(toFiniteNumber(product.stock, 0)),
      );
      if (product.isActive === false) {
        throw new HttpsError(
          "failed-precondition",
          "Point product is inactive.",
        );
      }
      if (productPrice <= 0) {
        throw new HttpsError(
          "failed-precondition",
          "Point product price must be greater than zero.",
        );
      }
      if (productStock <= 0) {
        throw new HttpsError(
          "failed-precondition",
          "Point product is out of stock.",
        );
      }
      if (Number(wallet.balance || 0) < productPrice) {
        throw new HttpsError(
          "failed-precondition",
          "Insufficient point balance.",
        );
      }

      const orderId = buildPurchaseRequestId(uid, requestKey);
      const orderRef = db.doc(
        `${getPointCollectionPath(year, semester, "point_orders")}/${orderId}`,
      );
      const existingOrder = await transaction.get(orderRef);
      if (existingOrder.exists) {
        return {
          created: false,
          duplicate: true,
          orderId,
          transactionId: `purchase_hold_${orderId}`,
          balance: Number(wallet.balance || 0),
        };
      }

      const nextBalance = Number(wallet.balance || 0) - productPrice;
      transaction.set(
        walletRef,
        {
          ...buildWalletBase(uid, profile),
          balance: nextBalance,
          earnedTotal: Number(wallet.earnedTotal || 0),
          ...buildWalletRankState(currentRankEarnedTotal, policy.rankPolicy),
          spentTotal: Number(wallet.spentTotal || 0) + productPrice,
          adjustedTotal: Number(wallet.adjustedTotal || 0),
          lastTransactionAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      transaction.set(orderRef, {
        uid,
        studentName: String(wallet.studentName || profile.name || "").trim(),
        productId,
        productName: String(product.name || "").trim(),
        priceSnapshot: productPrice,
        status: "requested",
        stockDeducted: false,
        requestedAt: FieldValue.serverTimestamp(),
        reviewedAt: null,
        reviewedBy: "",
        memo,
      });

      const transactionId = `purchase_hold_${orderId}`;
      const txRef = db.doc(
        `${getPointCollectionPath(year, semester, "point_transactions")}/${transactionId}`,
      );
      transaction.set(
        txRef,
        createTransactionPayload({
          uid,
          type: "purchase_hold",
          delta: -productPrice,
          balanceAfter: nextBalance,
          sourceId: orderId,
          sourceLabel: String(product.name || "").trim(),
          policyId: "purchase",
          createdBy: uid,
        }),
      );

      return {
        created: true,
        duplicate: false,
        orderId,
        transactionId,
        balance: nextBalance,
        productName: String(product.name || "").trim(),
        studentName: String(wallet.studentName || profile.name || "").trim(),
      };
    });

    if (result.created) {
      await markWisHallOfFameDirtySafely(year, semester);
      const recipients = await resolvePointManagerRecipientUids();
      await createUserNotifications(year, semester, recipients, {
        type: "point_order_requested",
        title: "상점 구매 요청",
        body: `${result.studentName || "학생"} 학생이 ${result.productName || "상품"} 구매를 요청했습니다.`,
        targetUrl: "/teacher/points?tab=requests",
        entityType: "point_order",
        entityId: result.orderId,
        actorUid: uid,
        priority: "normal",
        dedupeKey: `point_order_requested:${year}:${semester}:${result.orderId}`,
        templateValues: {
          studentName: result.studentName || "학생",
          productName: result.productName || "상품",
        },
      });
    }
    return result;
  },
);

exports.adjustTeacherPoints = onCall(
  { region: REGION },
  createRetiredAdjustTeacherPointsHandler({ assertPointManager }),
);

exports.updateTeacherPointAdjustment = onCall(
  { region: REGION },
  async (request) => {
    throw new HttpsError(
      "failed-precondition",
      "이전 위스 조정 경로는 종료되었습니다.",
      {
        reason: "CLIENT_UPDATE_REQUIRED",
        replacement: "adjustWis",
      },
    );
    await assertPointManager(request, { recentAuth: true, highRisk: true });
    const { year, semester } = assertYearSemester(request.data);
    const transactionId = String(request.data?.transactionId || "").trim();
    const action = String(request.data?.action || "update").trim();
    const requestedDelta = Number(request.data?.nextDelta || 0);

    if (!transactionId) {
      throw new HttpsError("invalid-argument", "transactionId is required.");
    }
    if (!["update", "cancel"].includes(action)) {
      throw new HttpsError("invalid-argument", "Unsupported action.");
    }
    if (
      action === "update" &&
      (!Number.isFinite(requestedDelta) || requestedDelta === 0)
    ) {
      throw new HttpsError(
        "invalid-argument",
        "nextDelta must be a non-zero finite number.",
      );
    }

    const result = await db.runTransaction(async (transaction) => {
      const txRef = db.doc(
        `${getPointCollectionPath(year, semester, "point_transactions")}/${transactionId}`,
      );
      const txSnap = await transaction.get(txRef);
      if (!txSnap.exists) {
        throw new HttpsError("not-found", "Point transaction does not exist.");
      }

      const pointTransaction = { id: txSnap.id, ...(txSnap.data() || {}) };
      if (
        !["manual_adjust", "manual_reclaim"].includes(pointTransaction.type)
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Only manual point adjustments can be edited.",
        );
      }

      const targetUid = String(pointTransaction.uid || "").trim();
      if (!targetUid) {
        throw new HttpsError(
          "failed-precondition",
          "Transaction target uid is missing.",
        );
      }

      const userTransactionQuery = db
        .collection(
          getPointCollectionPath(year, semester, "point_transactions"),
        )
        .where("uid", "==", targetUid);
      const userTransactionSnap = await transaction.get(userTransactionQuery);
      const sortedDocs = sortPointTransactionDocsDesc(userTransactionSnap.docs);
      if (!sortedDocs.length || sortedDocs[0].id !== transactionId) {
        throw new HttpsError(
          "failed-precondition",
          "Only the latest point transaction can be edited or cancelled.",
        );
      }

      const { profile } = await ensureStudentProfile(targetUid);
      const { ref: walletRef, wallet } = await ensureWallet(
        transaction,
        year,
        semester,
        targetUid,
        profile,
      );
      const policy = await loadPolicy(transaction, year, semester);
      const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
        transaction,
        year,
        semester,
        targetUid,
        wallet,
      );
      const previousDelta = Number(pointTransaction.delta || 0);
      const nextDelta = action === "cancel" ? 0 : requestedDelta;
      if (action === "update") {
        if (pointTransaction.type === "manual_adjust" && nextDelta < 0) {
          throw new HttpsError(
            "failed-precondition",
            "Manual grants can only keep a positive delta.",
          );
        }
        if (pointTransaction.type === "manual_reclaim" && nextDelta > 0) {
          throw new HttpsError(
            "failed-precondition",
            "Manual reclaims can only keep a negative delta.",
          );
        }
      }
      const deltaDiff = nextDelta - previousDelta;
      const nextBalance = Number(wallet.balance || 0) + deltaDiff;
      const nextRankEarnedTotal = Math.max(
        0,
        currentRankEarnedTotal +
          Math.max(0, nextDelta) -
          Math.max(0, previousDelta),
      );

      if (!policy.allowNegativeBalance && nextBalance < 0) {
        throw new HttpsError(
          "failed-precondition",
          "Insufficient point balance.",
        );
      }

      const nextLastTransactionAt =
        action === "cancel"
          ? sortedDocs[1]?.data()?.createdAt || null
          : pointTransaction.createdAt || wallet.lastTransactionAt || null;

      transaction.set(
        walletRef,
        {
          ...buildWalletBase(targetUid, profile),
          balance: nextBalance,
          // Edits and cancellations follow the same cumulative-earned rule so
          // positive manual grants can be corrected without double counting.
          earnedTotal: nextRankEarnedTotal,
          ...buildWalletRankState(nextRankEarnedTotal, policy.rankPolicy),
          spentTotal: Number(wallet.spentTotal || 0),
          adjustedTotal: Number(wallet.adjustedTotal || 0) + deltaDiff,
          lastTransactionAt: nextLastTransactionAt,
        },
        { merge: true },
      );

      if (action === "cancel") {
        transaction.delete(txRef);
      } else {
        transaction.set(
          txRef,
          {
            delta: nextDelta,
            balanceAfter: nextBalance,
          },
          { merge: true },
        );
      }

      return {
        walletId: walletRef.id,
        transactionId,
        balance: nextBalance,
        delta: nextDelta,
        cancelled: action === "cancel",
      };
    });

    await markWisHallOfFameDirtySafely(year, semester);
    return result;
  },
);

exports.reviewTeacherPointOrder = onCall(
  { region: REGION },
  async (request) => {
    throw new HttpsError(
      "failed-precondition",
      "이전 위스 주문 검토 경로는 종료되었습니다.",
      {
        reason: "CLIENT_UPDATE_REQUIRED",
        replacement: "reviewWisOrder",
      },
    );
    const manager = await assertPointManager(request, {
      recentAuth: true,
      highRisk: true,
    });
    const { year, semester } = assertYearSemester(request.data);
    const orderId = String(request.data?.orderId || "").trim();
    const nextStatus = String(request.data?.nextStatus || "").trim();
    const memo = String(request.data?.memo || "").trim();

    if (!orderId) {
      throw new HttpsError("invalid-argument", "orderId is required.");
    }
    if (
      !["requested", "approved", "rejected", "fulfilled", "cancelled"].includes(
        nextStatus,
      )
    ) {
      throw new HttpsError("invalid-argument", "Unsupported nextStatus.");
    }

    const result = await db.runTransaction(async (transaction) => {
      const orderRef = db.doc(
        `${getPointCollectionPath(year, semester, "point_orders")}/${orderId}`,
      );
      const orderSnap = await transaction.get(orderRef);
      if (!orderSnap.exists) {
        throw new HttpsError("not-found", "Point order does not exist.");
      }

      const order = { id: orderSnap.id, ...(orderSnap.data() || {}) };
      if (order.status === nextStatus) {
        return {
          orderId,
          transactionId: buildOrderReviewTransactionId(orderId, nextStatus),
          status: nextStatus,
          duplicate: true,
        };
      }

      const canTransition =
        (order.status === "requested" &&
          ["approved", "rejected", "cancelled"].includes(nextStatus)) ||
        (order.status === "approved" &&
          ["requested", "fulfilled", "cancelled"].includes(nextStatus));

      if (!canTransition) {
        throw new HttpsError(
          "failed-precondition",
          "Point order is not in a reviewable state.",
        );
      }

      const { profile } = await ensureStudentProfile(order.uid);
      const { ref: walletRef, wallet } = await ensureWallet(
        transaction,
        year,
        semester,
        order.uid,
        profile,
      );
      const policy = await loadPolicy(transaction, year, semester);
      const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
        transaction,
        year,
        semester,
        order.uid,
        wallet,
      );
      const productRef = db.doc(
        `${getPointCollectionPath(year, semester, "point_products")}/${order.productId}`,
      );
      const productSnap = await transaction.get(productRef);
      const currentProductStock = productSnap.exists
        ? Math.max(0, Math.floor(toFiniteNumber(productSnap.data().stock, 0)))
        : 0;
      const stockDeducted = order.stockDeducted !== false;

      transaction.set(
        orderRef,
        {
          status: nextStatus,
          stockDeducted:
            nextStatus === "approved" || nextStatus === "fulfilled",
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedBy: manager.uid,
          memo: memo || String(order.memo || "").trim(),
        },
        { merge: true },
      );

      const transactionId = buildOrderReviewTransactionId(order.id, nextStatus);
      const txRef = db.doc(
        `${getPointCollectionPath(year, semester, "point_transactions")}/${transactionId}`,
      );

      if (nextStatus === "requested") {
        if (stockDeducted && productSnap.exists) {
          transaction.set(
            productRef,
            {
              stock: currentProductStock + 1,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }

        transaction.set(
          walletRef,
          {
            ...buildWalletBase(order.uid, profile),
            ...buildWalletRankState(currentRankEarnedTotal, policy.rankPolicy),
          },
          { merge: true },
        );

        return {
          orderId: order.id,
          transactionId: "",
          status: nextStatus,
          duplicate: false,
          uid: order.uid,
          productName: String(order.productName || "").trim(),
        };
      }

      if (nextStatus === "rejected" || nextStatus === "cancelled") {
        const restoredBalance =
          Number(wallet.balance || 0) + Number(order.priceSnapshot || 0);
        transaction.set(
          walletRef,
          {
            ...buildWalletBase(order.uid, profile),
            balance: restoredBalance,
            earnedTotal: Number(wallet.earnedTotal || 0),
            ...buildWalletRankState(currentRankEarnedTotal, policy.rankPolicy),
            spentTotal: Math.max(
              0,
              Number(wallet.spentTotal || 0) - Number(order.priceSnapshot || 0),
            ),
            adjustedTotal: Number(wallet.adjustedTotal || 0),
            lastTransactionAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );

        if (stockDeducted && productSnap.exists) {
          transaction.set(
            productRef,
            {
              stock: currentProductStock + 1,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }

        transaction.set(
          txRef,
          createTransactionPayload({
            uid: order.uid,
            type: "purchase_cancel",
            delta: Number(order.priceSnapshot || 0),
            balanceAfter: restoredBalance,
            sourceId: order.id,
            sourceLabel: String(order.productName || "").trim(),
            policyId: "purchase",
            createdBy: manager.uid,
          }),
        );

        return {
          orderId: order.id,
          transactionId,
          status: nextStatus,
          duplicate: false,
          uid: order.uid,
          productName: String(order.productName || "").trim(),
        };
      }

      if (nextStatus === "approved") {
        if (!stockDeducted) {
          if (!productSnap.exists) {
            throw new HttpsError("not-found", "Point product does not exist.");
          }
          if (currentProductStock <= 0) {
            throw new HttpsError(
              "failed-precondition",
              "Point product is out of stock.",
            );
          }
          transaction.set(
            productRef,
            {
              stock: currentProductStock - 1,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
        }
      }

      transaction.set(
        walletRef,
        {
          ...buildWalletBase(order.uid, profile),
          ...buildWalletRankState(currentRankEarnedTotal, policy.rankPolicy),
        },
        { merge: true },
      );

      transaction.set(
        txRef,
        createTransactionPayload({
          uid: order.uid,
          type: "purchase_confirm",
          delta: 0,
          balanceAfter: Number(wallet.balance || 0),
          sourceId: order.id,
          sourceLabel: String(order.productName || "").trim(),
          policyId: "purchase",
          createdBy: manager.uid,
        }),
      );

      return {
        orderId: order.id,
        transactionId,
        status: nextStatus,
        duplicate: false,
        uid: order.uid,
        productName: String(order.productName || "").trim(),
      };
    });

    if (!result.duplicate) {
      await markWisHallOfFameDirtySafely(year, semester);
      const statusLabel =
        {
          requested: "검토 대기",
          approved: "승인",
          rejected: "거절",
          fulfilled: "확정",
          cancelled: "취소",
        }[result.status] || result.status;
      await createUserNotification(year, semester, result.uid, {
        type: "point_order_reviewed",
        title: "상점 구매 처리",
        body: `${result.productName || "상품"} 구매 요청이 ${statusLabel} 처리되었습니다.`,
        targetUrl: "/student/points?tab=orders",
        entityType: "point_order",
        entityId: result.orderId,
        actorUid: manager.uid,
        priority:
          result.status === "rejected" || result.status === "cancelled"
            ? "high"
            : "normal",
        dedupeKey: `point_order_reviewed:${year}:${semester}:${result.orderId}:${result.status}`,
        templateValues: {
          productName: result.productName || "상품",
          statusLabel,
        },
      });
    }
    return result;
  },
);

const getHistoryDictionaryRewardSourceId = (termId) =>
  `history-dictionary:${sanitizeKeyPart(termId)}`;

const getHistoryDictionaryRewardTransactionId = (uid, termId) =>
  buildActivityTransactionId(
    uid,
    "history_dictionary",
    getHistoryDictionaryRewardSourceId(termId),
  );

const getHistoryDictionaryDefinitionQualityLength = (definition) =>
  String(definition || "")
    .replace(/\s+/g, "")
    .trim().length;

const awardHistoryDictionaryRewardIfEligible = async ({
  transaction,
  year,
  semester,
  uid,
  profile,
  termId,
  word,
  definition,
}) => {
  const policy = await loadPolicy(transaction, year, semester);
  const rule = policy.rewardPolicy?.historyDictionary || {};
  const amount = Number(rule.amount || 0);
  const minDefinitionLength = Math.max(
    1,
    Number(rule.minDefinitionLength || 20),
  );
  const qualityLength = getHistoryDictionaryDefinitionQualityLength(definition);
  if (
    !policy.autoRewardEnabled ||
    rule.enabled !== true ||
    amount <= 0 ||
    qualityLength < minDefinitionLength
  ) {
    return {
      awarded: false,
      amount: 0,
      blockedReason:
        qualityLength < minDefinitionLength
          ? "definition_too_short"
          : "policy_disabled",
    };
  }

  const todayKey = getKstDateKey();
  const sourceId = getHistoryDictionaryRewardSourceId(termId);
  const transactionId = getHistoryDictionaryRewardTransactionId(uid, termId);
  const txRef = db.doc(
    `${getPointCollectionPath(year, semester, "point_transactions")}/${transactionId}`,
  );
  const txSnap = await transaction.get(txRef);
  if (txSnap.exists) {
    return {
      awarded: false,
      amount: 0,
      transactionId,
      blockedReason: "duplicate_source",
    };
  }

  const dailySnapshot = await transaction.get(
    db
      .collection(getPointCollectionPath(year, semester, "point_transactions"))
      .where("uid", "==", uid)
      .where("type", "==", "history_dictionary")
      .where("targetDate", "==", todayKey),
  );
  const maxDailyClaims = Math.max(1, Number(rule.maxDailyClaims || 4));
  if (dailySnapshot.size >= maxDailyClaims) {
    return {
      awarded: false,
      amount: 0,
      blockedReason: "daily_max_reached",
      claimCount: dailySnapshot.size,
      maxDailyClaims,
    };
  }

  const { ref: walletRef, wallet } = await ensureWallet(
    transaction,
    year,
    semester,
    uid,
    profile,
  );
  const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
    transaction,
    year,
    semester,
    uid,
    wallet,
  );
  const nextBalance = Number(wallet.balance || 0) + amount;
  const nextRankEarnedTotal = currentRankEarnedTotal + amount;
  const nextEarnedTotal = Number(wallet.earnedTotal || 0) + amount;

  transaction.set(
    walletRef,
    {
      ...buildWalletBase(uid, profile),
      balance: nextBalance,
      earnedTotal: nextEarnedTotal,
      ...buildWalletRankState(nextRankEarnedTotal, policy.rankPolicy),
      spentTotal: Number(wallet.spentTotal || 0),
      adjustedTotal: Number(wallet.adjustedTotal || 0),
      lastTransactionAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  transaction.set(
    txRef,
    createTransactionPayload({
      uid,
      type: "history_dictionary",
      delta: amount,
      balanceAfter: nextBalance,
      sourceId,
      sourceLabel: `역사 사전 단어 등록: ${sanitizeHistoryDictionaryWord(word)}`,
      policyId: "current",
      createdBy: "system:auto",
      targetDate: todayKey,
    }),
  );

  return {
    awarded: true,
    amount,
    transactionId,
    balance: nextBalance,
    claimCount: dailySnapshot.size + 1,
    maxDailyClaims,
  };
};

const reclaimHistoryDictionaryRewardIfNeeded = async ({
  transaction,
  year,
  semester,
  uid,
  profile,
  termId,
  word,
  actorUid,
  reason,
}) => {
  const rewardTransactionId = getHistoryDictionaryRewardTransactionId(
    uid,
    termId,
  );
  const rewardTxRef = db.doc(
    `${getPointCollectionPath(year, semester, "point_transactions")}/${rewardTransactionId}`,
  );
  const rewardTxSnap = await transaction.get(rewardTxRef);
  if (!rewardTxSnap.exists) {
    return { reclaimed: false, amount: 0, blockedReason: "reward_not_found" };
  }

  const rewardTx = rewardTxSnap.data() || {};
  if (rewardTx.reclaimed === true) {
    return { reclaimed: false, amount: 0, blockedReason: "already_reclaimed" };
  }

  const amount = Math.max(0, Number(rewardTx.delta || 0));
  if (amount <= 0) {
    return { reclaimed: false, amount: 0, blockedReason: "empty_reward" };
  }

  const reclaimTxRef = db.doc(
    `${getPointCollectionPath(year, semester, "point_transactions")}/${rewardTransactionId}_reclaim`,
  );
  const reclaimTxSnap = await transaction.get(reclaimTxRef);
  if (reclaimTxSnap.exists) {
    transaction.set(
      rewardTxRef,
      {
        reclaimed: true,
        reclaimedAt: rewardTx.reclaimedAt || FieldValue.serverTimestamp(),
        reclaimedBy: rewardTx.reclaimedBy || actorUid,
        reclaimReason: rewardTx.reclaimReason || reason,
      },
      { merge: true },
    );
    return { reclaimed: false, amount: 0, blockedReason: "reclaim_exists" };
  }

  const policy = await loadPolicy(transaction, year, semester);
  const { ref: walletRef, wallet } = await ensureWallet(
    transaction,
    year,
    semester,
    uid,
    profile,
  );
  const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
    transaction,
    year,
    semester,
    uid,
    wallet,
  );
  const nextBalance = Number(wallet.balance || 0) - amount;
  const nextRankEarnedTotal = Math.max(0, currentRankEarnedTotal - amount);
  const nextEarnedTotal = Math.max(0, Number(wallet.earnedTotal || 0) - amount);

  transaction.set(
    walletRef,
    {
      ...buildWalletBase(uid, profile),
      balance: nextBalance,
      earnedTotal: nextEarnedTotal,
      ...buildWalletRankState(nextRankEarnedTotal, policy.rankPolicy),
      spentTotal: Number(wallet.spentTotal || 0),
      adjustedTotal: Number(wallet.adjustedTotal || 0),
      lastTransactionAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  transaction.set(
    rewardTxRef,
    {
      reclaimed: true,
      reclaimedAt: FieldValue.serverTimestamp(),
      reclaimedBy: actorUid,
      reclaimReason: reason,
    },
    { merge: true },
  );

  transaction.set(
    reclaimTxRef,
    createTransactionPayload({
      uid,
      type: "history_dictionary_reclaim",
      delta: -amount,
      balanceAfter: nextBalance,
      sourceId: String(
        rewardTx.sourceId || getHistoryDictionaryRewardSourceId(termId),
      ),
      sourceLabel: `역사 사전 보상 회수: ${sanitizeHistoryDictionaryWord(word)}`,
      policyId: String(rewardTx.policyId || "current"),
      createdBy: actorUid,
      targetDate: String(rewardTx.targetDate || ""),
    }),
  );

  return {
    reclaimed: true,
    amount,
    transactionId: reclaimTxRef.id,
    balance: nextBalance,
  };
};

const requestHistoryDictionaryTermOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const { uid } = context.identity;
    const { year, semester } = assertYearSemester(request.data);
    const word = sanitizeHistoryDictionaryWord(request.data?.word);
    const normalizedWord = normalizeHistoryDictionaryWord(word);
    const memo = sanitizeHistoryDictionaryText(request.data?.memo, 240);
    const warningAccepted = request.data?.warningAccepted === true;

    if (!word || !normalizedWord) {
      throw new HttpsError("invalid-argument", "A word is required.");
    }
    if (word.length > 40) {
      throw new HttpsError("invalid-argument", "Word is too long.");
    }
    if (!warningAccepted) {
      throw new HttpsError(
        "failed-precondition",
        "Dictionary request warning must be accepted.",
      );
    }

    const { profile } = { profile: context.profile };
    const termId = buildHistoryDictionaryTermId(normalizedWord);
    const requestId = buildHistoryDictionaryRequestId(
      year,
      semester,
      uid,
      normalizedWord,
    );
    const termRef = db.doc(getHistoryDictionaryTermPath(dictionaryScope, termId));
    const requestRef = db.doc(getHistoryDictionaryRequestPath(dictionaryScope, requestId));
    const wordRef = db.doc(getStudentHistoryDictionaryWordPath(dictionaryScope, uid, termId));

    const result = await context.runTransaction(async (transaction) => {
      const [termSnap, requestSnap] = await Promise.all([
        transaction.get(termRef),
        transaction.get(requestRef),
      ]);
      const termData = termSnap.exists ? termSnap.data() || {} : null;
      const hasPublishedTerm =
        termData?.status === "published" &&
        String(termData.definition || "").trim();
      const nextStatus = hasPublishedTerm ? "needs_approval" : "requested";

      if (requestSnap.exists) {
        const existing = requestSnap.data() || {};
        const existingStatus = String(existing.status || "").trim();
        if (existingStatus === "resolved") {
          return {
            requestId,
            termId,
            created: false,
            alreadyResolved: true,
            status: existingStatus,
            matchedTermId: String(
              existing.resolvedTermId || existing.matchedTermId || "",
            ),
          };
        }
        const isPending = ["requested", "needs_approval"].includes(existingStatus);
        if (isPending && ["matchedTermId", "resolvedTermId"].some(
          (key) => existing[key] && existing[key] !== termId,
        )) failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_REQUEST_MISMATCH");
        const status = isPending ? existingStatus : nextStatus;
        const matchedTermId = hasPublishedTerm
          ? termId : isPending ? String(existing.matchedTermId || "") : "";
        transaction.set(
          requestRef,
          {
            word,
            normalizedWord,
            memo,
            status,
            matchedTermId,
            ...(!isPending ? { resolvedTermId: "", resolvedBy: "", resolvedAt: null } : {}),
            updatedAt: context.timestamp,
          },
          { merge: true },
        );
        transaction.set(
          wordRef,
          {
            termId,
            word,
            normalizedWord,
            definition: "",
            studentLevel: "",
            status: "requested",
            requestId,
            requestOriginTermId: termId,
            uid,
            studentName:
              sanitizeHistoryDictionaryText(profile.name, 40) || "학생",
            grade: sanitizeHistoryDictionaryText(profile.grade, 8),
            class: sanitizeHistoryDictionaryText(profile.class, 8),
            number: sanitizeHistoryDictionaryText(profile.number, 8),
            memo,
            year,
            semester,
            updatedAt: context.timestamp,
          },
          { merge: true },
        );
        return {
          requestId,
          termId,
          created: false,
          reopened: !isPending,
          alreadyResolved: false,
          status,
          matchedTermId,
        };
      }

      transaction.set(requestRef, {
        word,
        normalizedWord,
        uid,
        studentName: sanitizeHistoryDictionaryText(profile.name, 40) || "학생",
        grade: sanitizeHistoryDictionaryText(profile.grade, 8),
        class: sanitizeHistoryDictionaryText(profile.class, 8),
        number: sanitizeHistoryDictionaryText(profile.number, 8),
        memo,
        status: nextStatus,
        matchedTermId: hasPublishedTerm ? termId : "",
        resolvedTermId: "",
        resolvedBy: "",
        year,
        semester,
        createdAt: context.timestamp,
        updatedAt: context.timestamp,
        resolvedAt: null,
      });
      transaction.set(
        wordRef,
        {
          termId,
          word,
          normalizedWord,
          definition: "",
          studentLevel: "",
          status: "requested",
          requestId,
          requestOriginTermId: termId,
          uid,
          studentName:
            sanitizeHistoryDictionaryText(profile.name, 40) || "학생",
          grade: sanitizeHistoryDictionaryText(profile.grade, 8),
          class: sanitizeHistoryDictionaryText(profile.class, 8),
          number: sanitizeHistoryDictionaryText(profile.number, 8),
          memo,
          year,
          semester,
          createdAt: context.timestamp,
          updatedAt: context.timestamp,
        },
        { merge: true },
      );
      return {
        requestId,
        termId,
        created: true,
        alreadyResolved: false,
        status: nextStatus,
        matchedTermId: hasPublishedTerm ? termId : "",
      };
    });

    if (result.created || result.reopened) {
      const recipients = context.managerRecipients;
      for (const recipient of recipients) context.queueNotification(recipient, {
        type: "history_dictionary_requested",
        title: "역사 사전 요청",
        body: `${profile.name || "학생"} 학생이 ${word} 뜻풀이를 요청했습니다.`,
        targetUrl: `/teacher/lesson/history-dictionary?panel=requests&requestId=${encodeURIComponent(requestId)}`,
        entityType: "history_dictionary_request",
        entityId: requestId,
        actorUid: uid,
        priority: result.status === "needs_approval" ? "normal" : "high",
        dedupeKey: `history_dictionary_requested:${year}:${semester}:${requestId}`,
        templateValues: {
          studentName: profile.name || "학생",
          word,
        },
      }, "requested");
    }

    return result;
  };
exports.requestHistoryDictionaryTerm = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

const saveStudentHistoryDictionaryWordOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const sourceScope = {
      year: request.data.sourceYear ?? dictionaryScope.year,
      semester: request.data.sourceSemester ?? dictionaryScope.semester,
    };
    const { uid } = context.identity;
    const termId = sanitizeHistoryDictionaryText(request.data?.termId, 80);
    if (!termId) {
      throw new HttpsError("invalid-argument", "termId is required.");
    }

    const termRef = db.doc(getHistoryDictionaryTermPath(sourceScope, termId));
    const wordRef = db.doc(getStudentHistoryDictionaryWordPath(dictionaryScope, uid, termId));
    return context.runTransaction(async (transaction) => {
      const [termSnap, wordSnap] = await Promise.all([
        transaction.get(termRef), transaction.get(wordRef),
      ]);
      if (!termSnap.exists) {
        throw new HttpsError("not-found", "Dictionary term does not exist.");
      }
      const term = termSnap.data() || {};
      if (
        term.status !== "published" ||
        !String(term.definition || "").trim()
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Dictionary term is not published.",
        );
      }

      transaction.set(
        wordRef,
        {
          year: dictionaryScope.year, semester: dictionaryScope.semester, uid,
          termId,
          word: sanitizeHistoryDictionaryWord(term.word),
          normalizedWord: normalizeHistoryDictionaryWord(
            term.normalizedWord || term.word,
          ),
          definition: sanitizeHistoryDictionaryText(term.definition, 1200),
          studentLevel: sanitizeHistoryDictionaryText(term.studentLevel, 80),
          tags: sanitizeHistoryDictionaryTags(term.tags),
          definitionSource: "teacher",
          sourceYear: sourceScope.year,
          sourceSemester: sourceScope.semester,
          status: "saved",
          requestId: "",
          requestOriginTermId: "",
          updatedAt: context.timestamp,
          createdAt: wordSnap.data()?.createdAt || context.timestamp,
        },
        { merge: true },
      );
      return { termId, saved: true, sourceYear: sourceScope.year, sourceSemester: sourceScope.semester };
    });
  };
exports.saveStudentHistoryDictionaryWord = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

const saveStudentHistoryDictionaryEntryOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const { uid } = context.identity;
    const word = sanitizeHistoryDictionaryWord(request.data?.word);
    const normalizedWord = normalizeHistoryDictionaryWord(word);
    const definition = sanitizeHistoryDictionaryText(
      request.data?.definition,
      1200,
    );
    const scoped =
      getOptionalYearSemester(request.data) ||
      (await getCurrentConfiguredYearSemester());

    if (!word || !normalizedWord) {
      throw new HttpsError("invalid-argument", "A word is required.");
    }
    if (!definition || definition.length < 2) {
      throw new HttpsError("invalid-argument", "Definition is required.");
    }

    const termId = buildHistoryDictionaryTermId(normalizedWord);
    const wordRef = db.doc(getStudentHistoryDictionaryWordPath(dictionaryScope, uid, termId));
    const { profile } = { profile: context.profile };
    const result = await context.runTransaction(async (transaction) => {
      const wordSnap = await transaction.get(wordRef);
      let reward = { awarded: false, amount: 0 };
      if (scoped) {
        reward = await context.award({
          transaction,
          year: scoped.year,
          semester: scoped.semester,
          uid,
          profile,
          termId,
          word,
          definition,
        });
      }

      const existingWord = wordSnap.data() || {};
      transaction.set(
        wordRef,
        {
          termId,
          word,
          normalizedWord,
          definition,
          studentLevel: "내가 정리한 뜻풀이",
          status: "saved",
          requestId: "",
          requestOriginTermId: "",
          uid,
          studentName:
            sanitizeHistoryDictionaryText(profile.name, 40) || "학생",
          grade: sanitizeHistoryDictionaryText(profile.grade, 8),
          class: sanitizeHistoryDictionaryText(profile.class, 8),
          number: sanitizeHistoryDictionaryText(profile.number, 8),
          year: scoped?.year || "",
          semester: scoped?.semester || "",
          definitionSource: "student",
          ...context.rewardFields,
          rewardTermId: existingWord.rewardTermId || "",
          rewardTransactionId: existingWord.rewardTransactionId || "",
          rewardAmount: Number(existingWord.rewardAmount || 0),
          rewardAwardedAt: existingWord.rewardAwardedAt || null,
          updatedAt: context.timestamp,
          createdAt: wordSnap.exists
            ? existingWord.createdAt || context.timestamp
            : context.timestamp,
        },
        { merge: true },
      );

      return reward;
    });

    if (result.awarded && scoped) {
      await context.markWisDirty(scoped.year, scoped.semester);
    }

    return {
      termId,
      saved: true,
      reward: result,
    };
  };
exports.saveStudentHistoryDictionaryEntry = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

const deleteStudentHistoryDictionaryWordOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const { uid } = context.identity;
    const termId = sanitizeHistoryDictionaryText(request.data?.termId, 80);
    const scoped =
      getOptionalYearSemester(request.data) ||
      (await getCurrentConfiguredYearSemester());
    if (!termId) {
      throw new HttpsError("invalid-argument", "termId is required.");
    }

    const wordRef = db.doc(getStudentHistoryDictionaryWordPath(dictionaryScope, uid, termId));
    const { profile } = { profile: context.profile };
    const result = await context.runTransaction(async (transaction) => {
      const wordSnap = await transaction.get(wordRef);
      if (!wordSnap.exists) {
        return {
          termId,
          deleted: false,
          reward: {
            reclaimed: false,
            amount: 0,
            blockedReason: "word_not_found",
          },
        };
      }

      const wordData = wordSnap.data() || {};
      let reward = { reclaimed: false, amount: 0 };
      if (scoped) {
        reward = await context.reclaim({
          transaction,
          year: scoped.year,
          semester: scoped.semester,
          uid,
          profile,
          termId: String(wordData.rewardTermId || termId),
          word: wordData.word || termId,
          actorUid: uid,
          reason: "student_deleted_history_dictionary_word",
        });
      }

      transaction.delete(wordRef);
      return {
        termId,
        deleted: true,
        reward,
      };
    });

    if (result.reward?.reclaimed && scoped) {
      await context.markWisDirty(scoped.year, scoped.semester);
    }

    return result;
  };
exports.deleteStudentHistoryDictionaryWord = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

const deleteStudentHistoryDictionaryWordByTeacherOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const manager = context.identity;
    const { year, semester } = assertYearSemester(request.data);
    // Validate raw path components before constructing any Admin reference.
    const target = historyDictionaryDelete.parseTarget(request.data, { year, semester });
    const { uid: targetUid, requestId, termId } = target;
    const reason = sanitizeHistoryDictionaryText(
      request.data?.reason ||
        "teacher_deleted_inappropriate_history_dictionary_word",
      160,
    );
    const wordRef = db.doc(
      getStudentHistoryDictionaryWordPath(dictionaryScope, targetUid, termId),
    );
    const requestRef = requestId
      ? db.doc(getHistoryDictionaryRequestPath(dictionaryScope, requestId))
      : null;
    const result = await context.runTransaction(async (transaction) => {
      const [wordSnap, requestSnap, profileSnap] = await Promise.all([
        transaction.get(wordRef),
        requestRef ? transaction.get(requestRef) : Promise.resolve(null),
        transaction.get(db.doc(`users/${targetUid}`)),
      ]);
      const wordData = wordSnap.exists ? wordSnap.data() || {} : null;
      const profile = profileSnap.exists ? profileSnap.data() || {} : null;
      const plan = historyDictionaryDelete.inspectTarget({
        target, wordData, profile,
        requestData: requestSnap?.exists ? requestSnap.data() || {} : null,
      });
      let reward = { reclaimed: false, amount: 0,
        blockedReason: wordSnap.exists ? "reward_scope_unverified" : "word_not_found" };
      if (plan.noop) return { response: { termId, requestId, deleted: false, reward }, notify: false };

      if (wordSnap.exists) reward = await context.reclaim();

      if (wordSnap.exists) {
        transaction.delete(wordRef);
      }
      if (plan.rejectRequest && requestSnap?.exists) {
        transaction.set(
          requestRef,
          {
            status: "rejected",
            rejectedBy: manager.uid,
            rejectedAt: context.timestamp,
            rejectionReason: reason,
            updatedAt: context.timestamp,
          },
          { merge: true },
        );
      } else if (plan.recoverRequest) {
        transaction.create(
          requestRef,
          {
            word: plan.word,
            normalizedWord: plan.normalizedWord,
            uid: targetUid,
            studentName:
              sanitizeHistoryDictionaryText(profile.name, 40) || "학생",
            grade: sanitizeHistoryDictionaryText(profile.grade, 8),
            class: sanitizeHistoryDictionaryText(profile.class, 8),
            number: sanitizeHistoryDictionaryText(profile.number, 8),
            memo: sanitizeHistoryDictionaryText(wordData.memo, 240)
              || "현재 학생 단어장에서 확인해 반려한 요청입니다.",
            status: "rejected",
            matchedTermId: termId,
            resolvedTermId: "",
            resolvedBy: "",
            rejectedBy: manager.uid,
            rejectedAt: context.timestamp,
            rejectionReason: reason,
            year,
            semester,
            createdAt: wordData.createdAt || context.timestamp,
            updatedAt: context.timestamp,
            resolvedAt: null,
          },
        );
      }

      return {
        response: { termId, requestId, deleted: wordSnap.exists, reward },
        notify: true, word: plan.word,
      };
    });

    if (result.response.reward?.reclaimed) {
      await context.markWisDirty(year, semester);
    }

    if (result.notify) context.queueNotification(targetUid, {
      type: "history_dictionary_rejected",
      title: "역사 사전 단어 삭제",
      body: `"${result.word || "요청한 단어"}" 항목이 선생님 확인 후 삭제되었습니다.`,
      targetUrl: "/student/lesson/history-dictionary",
      entityType: "history_dictionary_request",
      entityId: requestId || termId,
      actorUid: manager.uid,
      priority: "normal",
      dedupeKey: `history_dictionary_rejected:${year}:${semester}:${targetUid}:${termId}:${context.commandId}`,
      templateValues: {
        word: result.word || "요청한 단어",
      },
    }, "rejected");

    return result.response;
  };
exports.deleteStudentHistoryDictionaryWordByTeacher = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

exports.listStudentHistoryDictionaryWordsForTeacher = onCall(
  { region: REGION },
  async (request) => {
    await assertHistoryDictionaryManager(request);
    const scoped = assertYearSemester(request.data);
    const [activePointer, activeManifest] = await db.getAll(
      db.doc("site_settings/semester_active"), db.doc(`semester_manifests/${scoped.year}-${scoped.semester}`),
    );
    if (!activePointer.exists || !activeManifest.exists
      || activePointer.data()?.semesterId !== `${scoped.year}-${scoped.semester}`
      || !Number.isSafeInteger(activePointer.data()?.revision) || activePointer.data().revision < 1
      || activeManifest.data()?.semesterId !== `${scoped.year}-${scoped.semester}`
      || activePointer.data()?.revision !== activeManifest.data()?.revision
      || activeManifest.data()?.status !== "ACTIVE" || activeManifest.data()?.readOnly === true)
      throw new HttpsError("permission-denied", "지난 학기 자료는 관리자 설정의 학기 조회에서 확인해 주세요.");
    const timestampMs = (value) => {
      if (!value) return 0;
      if (typeof value.toMillis === "function") return value.toMillis();
      if (typeof value.toDate === "function") return value.toDate().getTime();
      return Number(value.seconds || 0) * 1000;
    };
    const wordSnapshot = await db.collectionGroup("history_dictionary_words")
      .where("year", "==", scoped.year).where("semester", "==", scoped.semester)
      .where("status", "==", "saved").limit(501).get();
    if (wordSnapshot.size > 500) throw new HttpsError("resource-exhausted", "학생 단어가 많아 조회 범위를 나누어야 합니다.");
    const expectedPrefix = `years/${scoped.year}/semesters/${scoped.semester}/dictionary_students/`;
    const wordGroups = [wordSnapshot.docs.filter(doc => doc.ref.path.startsWith(expectedPrefix)).map(docSnap => ({
      docSnap, profile: {}, uid: docSnap.ref.parent.parent.id,
    }))];

    const words = wordGroups
      .flat()
      .map(({ docSnap, profile, uid }) => {
        const data = docSnap.data() || {};
        if (String(data.status || "") !== "saved") {
          return null;
        }
        const definitionSource = sanitizeHistoryDictionaryText(
          data.definitionSource,
          40,
        );
        if (!["student", "teacher_reviewed"].includes(definitionSource)) {
          return null;
        }
        const dataYear = sanitizeHistoryDictionaryText(data.year, 8);
        const dataSemester = sanitizeHistoryDictionaryText(data.semester, 8);
        if (
          (dataYear !== scoped.year || dataSemester !== scoped.semester)
        ) {
          return null;
        }
        const targetUid = String(data.uid || uid || "").trim();
        if (!targetUid) return null;
        return {
          id: `${targetUid}:${docSnap.id}`,
          uid: targetUid,
          termId: sanitizeHistoryDictionaryText(data.termId || docSnap.id, 80),
          word: sanitizeHistoryDictionaryWord(data.word),
          normalizedWord: normalizeHistoryDictionaryWord(
            data.normalizedWord || data.word,
          ),
          definition: sanitizeHistoryDictionaryText(data.definition, 1200),
          studentLevel: sanitizeHistoryDictionaryText(data.studentLevel, 80),
          tags: sanitizeHistoryDictionaryTags(data.tags),
          status: "saved",
          requestId: sanitizeHistoryDictionaryText(data.requestId, 100),
          studentName:
            sanitizeHistoryDictionaryText(
              data.studentName ||
                data.name ||
                profile.studentName ||
                profile.name ||
                profile.displayName ||
                profile.nickname,
              40,
            ) || "학생",
          grade: sanitizeHistoryDictionaryText(data.grade || profile.grade, 8),
          class: sanitizeHistoryDictionaryText(
            data.class || profile.class || profile.classNumber,
            8,
          ),
          number: sanitizeHistoryDictionaryText(
            data.number || profile.number || profile.studentNumber,
            8,
          ),
          definitionSource,
          memo: sanitizeHistoryDictionaryText(data.memo, 240),
          year: dataYear,
          semester: dataSemester,
          reviewedBy: sanitizeHistoryDictionaryText(data.reviewedBy, 80),
          rewardTermId: sanitizeHistoryDictionaryText(data.rewardTermId, 80),
          rewardTransactionId: sanitizeHistoryDictionaryText(
            data.rewardTransactionId,
            120,
          ),
          rewardAmount: Number(data.rewardAmount || 0),
          writeVersion: historyDictionaryCommands.versionFor(data),
          createdAtMs: timestampMs(data.createdAt),
          updatedAtMs: timestampMs(data.updatedAt),
        };
      })
      .filter(Boolean)
      .sort(
        (a, b) =>
          Number(b.updatedAtMs || b.createdAtMs || 0) -
          Number(a.updatedAtMs || a.createdAtMs || 0),
      )
      .slice(0, 500);

    return { words };
  },
);

const updateStudentHistoryDictionaryWordByTeacherOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const manager = context.identity;
    const { year, semester } = assertYearSemester(request.data);
    const target = historyDictionaryUpdate.parseTarget(request.data, { year, semester });
    const { uid: targetUid, termId: previousTermId } = target;
    if (typeof request.data?.word !== "string" || typeof request.data?.definition !== "string") {
      throw new HttpsError("invalid-argument", "Word and definition must be text.");
    }
    const word = sanitizeHistoryDictionaryWord(request.data?.word);
    const normalizedWord = normalizeHistoryDictionaryWord(word);
    const definition = sanitizeHistoryDictionaryText(
      request.data?.definition,
      1200,
    );

    if (!targetUid || !previousTermId) {
      throw new HttpsError("invalid-argument", "uid and termId are required.");
    }
    if (!word || !normalizedWord) {
      throw new HttpsError("invalid-argument", "A word is required.");
    }
    if (!definition || definition.length < 2) {
      throw new HttpsError("invalid-argument", "Definition is required.");
    }

    const nextTermId = buildHistoryDictionaryTermId(normalizedWord);
    const previousRef = db.doc(
      getStudentHistoryDictionaryWordPath(dictionaryScope, targetUid, previousTermId),
    );
    const nextRef = db.doc(
      getStudentHistoryDictionaryWordPath(dictionaryScope, targetUid, nextTermId),
    );
    await context.runTransaction(async (transaction) => {
      const [previousSnap, nextSnap, profileSnap] = await Promise.all([
        transaction.get(previousRef),
        nextTermId === previousTermId
          ? Promise.resolve(null)
          : transaction.get(nextRef),
        transaction.get(db.doc(`users/${targetUid}`)),
      ]);

      if (!previousSnap.exists) {
        throw new HttpsError(
          "not-found",
          "Student dictionary word does not exist.",
        );
      }
      if (nextSnap?.exists) {
        throw new HttpsError(
          "already-exists",
          "The student already has this word.",
        );
      }

      const existing = previousSnap.data() || {};
      const profile = profileSnap.exists ? profileSnap.data() || {} : null;
      const binding = historyDictionaryUpdate.inspectCurrent({ target, wordData: existing, profile });
      const requestSnap = binding.requestId
        ? await transaction.get(db.doc(getHistoryDictionaryRequestPath(dictionaryScope, binding.requestId)))
        : null;
      const requestOriginTermId = historyDictionaryUpdate.inspectRequest({
        target, wordData: existing, binding,
        requestData: requestSnap?.exists ? requestSnap.data() || {} : null,
      });
      const payload = {
        ...existing,
        termId: nextTermId,
        requestOriginTermId,
        word,
        normalizedWord,
        definition,
        studentLevel: sanitizeHistoryDictionaryText(
          existing.studentLevel || "내가 정리한 뜻풀이",
          80,
        ),
        tags: sanitizeHistoryDictionaryTags(existing.tags),
        status: "saved",
        uid: targetUid,
        studentName:
          sanitizeHistoryDictionaryText(
            existing.studentName || profile.name,
            40,
          ) || "학생",
        grade: sanitizeHistoryDictionaryText(
          existing.grade || profile.grade,
          8,
        ),
        class: sanitizeHistoryDictionaryText(
          existing.class || profile.class,
          8,
        ),
        number: sanitizeHistoryDictionaryText(
          existing.number || profile.number,
          8,
        ),
        year: binding.preserveUnscoped ? "" : sanitizeHistoryDictionaryText(existing.year || year, 8),
        semester: sanitizeHistoryDictionaryText(
          binding.preserveUnscoped ? "" : existing.semester || semester,
          8,
        ),
        definitionSource: "teacher_reviewed",
        reviewedBy: manager.uid,
        reviewedAt: context.timestamp,
        rewardTermId: sanitizeHistoryDictionaryText(
          binding.preserveUnscoped ? "" : existing.rewardTermId || previousTermId,
          80,
        ),
        updatedAt: context.timestamp,
        createdAt: existing.createdAt || context.timestamp,
      };

      transaction.set(nextRef, payload, { merge: true });
      if (nextTermId !== previousTermId) {
        transaction.delete(previousRef);
      }
    });

    return {
      termId: nextTermId,
      previousTermId,
      updated: true,
    };
  };
exports.updateStudentHistoryDictionaryWordByTeacher = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

const failHistoryDictionaryRequestTarget = (reason) => {
  const message = reason === "HISTORY_DICTIONARY_FALLBACK_UNVERIFIED"
    ? "현재 학생 단어장에서 요청을 확인할 수 없습니다. 학생이 다시 요청한 뒤 처리해 주세요."
    : reason === "HISTORY_DICTIONARY_REQUEST_NOT_PENDING"
      ? "이미 닫힌 요청입니다. 요청 목록을 새로 고쳐 주세요."
      : "요청의 학생, 단어 또는 학기가 일치하지 않습니다. 요청 목록을 새로 고쳐 주세요.";
  throw new HttpsError("failed-precondition", message, { reason });
};

const isHistoryDictionaryPathId = (value, maxLength) =>
  typeof value === "string" && value.length > 0 && value.length <= maxLength
  && value === value.trim() && !/[\/\\\x00-\x1f\x7f]/.test(value)
  && value !== "." && value !== "..";

const assertHistoryDictionaryRequestTargetInput = ({
  termId, normalizedWord, year, semester, requestId = "",
  fallbackRequestId = "", fallbackUid = "",
}) => {
  if (
    !isHistoryDictionaryPathId(termId, 80)
    || typeof normalizedWord !== "string" || !normalizedWord
    || typeof year !== "string" || !/^\d{4}$/.test(year)
    || !["1", "2"].includes(semester)
    || (requestId !== "" && !isHistoryDictionaryPathId(requestId, 120))
    || (fallbackRequestId !== "" && !isHistoryDictionaryPathId(fallbackRequestId, 120))
    || (fallbackUid !== "" && !isHistoryDictionaryPathId(fallbackUid, 128))
    || Boolean(fallbackRequestId) !== Boolean(fallbackUid)
    || (requestId && fallbackRequestId)
  ) failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_REQUEST_MISMATCH");
};

const inspectHistoryDictionaryRequestTarget = ({
  snapshot, termId, normalizedWord, year, semester, expectedUid = "",
}) => {
  if (!snapshot.exists) failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_REQUEST_MISMATCH");
  const data = snapshot.data() || {};
  if (
    !isHistoryDictionaryPathId(data.uid, 128)
    || (expectedUid && data.uid !== expectedUid)
    || typeof data.normalizedWord !== "string"
    || normalizeHistoryDictionaryWord(data.normalizedWord) !== normalizedWord
    || (Object.hasOwn(data, "word") && (typeof data.word !== "string"
      || normalizeHistoryDictionaryWord(data.word) !== normalizedWord))
    || String(data.year || "") !== year || String(data.semester || "") !== semester
  ) failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_REQUEST_MISMATCH");
  const status = String(data.status || "").trim();
  if (status === "resolved") {
    const resolvedTermId = String(data.resolvedTermId || data.matchedTermId || "");
    if (resolvedTermId !== termId
      || (data.matchedTermId && data.matchedTermId !== termId)
      || (data.resolvedTermId && data.resolvedTermId !== termId))
      failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_REQUEST_MISMATCH");
    return { snapshot, data, uid: data.uid, pending: false, recovered: false };
  }
  if (!["requested", "needs_approval"].includes(status))
    failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_REQUEST_NOT_PENDING");
  return { snapshot, data, uid: data.uid, pending: true, recovered: false };
};

const assertHistoryDictionaryStudentWordBinding = ({
  snapshot, uid, termId, requestId, normalizedWord, year, semester,
}) => {
  if (!snapshot.exists) return;
  const data = snapshot.data() || {};
  const expected = { uid, termId, requestId };
  if (Object.entries(expected).some(([key, value]) =>
    Object.hasOwn(data, key) && data[key] !== value)
    || (Object.hasOwn(data, "year") && String(data.year || "") !== year)
    || (Object.hasOwn(data, "semester") && String(data.semester || "") !== semester)
    || (Object.hasOwn(data, "requestOriginTermId") && data.requestOriginTermId !== ""
      && (!isHistoryDictionaryPathId(data.requestOriginTermId, 80) || data.requestOriginTermId !== termId))
    || (Object.hasOwn(data, "normalizedWord") && (typeof data.normalizedWord !== "string"
      || normalizeHistoryDictionaryWord(data.normalizedWord) !== normalizedWord))
    || (Object.hasOwn(data, "word") && (typeof data.word !== "string"
      || normalizeHistoryDictionaryWord(data.word) !== normalizedWord)))
    failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_REQUEST_MISMATCH");
};

// This read-only preflight runs both before the first term write and inside
// request resolution. A public deterministic ID is a binding, never proof that
// the student currently wants an absent request to be recovered.
const readHistoryDictionaryFallbackTarget = async ({
  transaction, termId, normalizedWord, year, semester,
  fallbackRequestId = "", fallbackUid = "",
}) => {
  assertHistoryDictionaryRequestTargetInput({
    termId, normalizedWord, year, semester, fallbackRequestId, fallbackUid,
  });
  if (!fallbackRequestId) return null;
  const snapshot = await transaction.get(
    db.doc(getHistoryDictionaryRequestPath({ year, semester }, fallbackRequestId)),
  );
  if (snapshot.exists) {
    const target = inspectHistoryDictionaryRequestTarget({
      snapshot, termId, normalizedWord, year, semester, expectedUid: fallbackUid,
    });
    if (!target.pending) return target;
    const wordSnap = await transaction.get(db.doc(
      getStudentHistoryDictionaryWordPath({ year, semester }, fallbackUid, termId),
    ));
    assertHistoryDictionaryStudentWordBinding({
      snapshot: wordSnap, uid: fallbackUid, termId, requestId: fallbackRequestId,
      normalizedWord, year, semester,
    });
    return { ...target, wordSnap };
  }
  if (fallbackRequestId !== buildHistoryDictionaryRequestId(
    year, semester, fallbackUid, normalizedWord,
  )) failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_FALLBACK_UNVERIFIED");
  const [profileSnap, wordSnap] = await Promise.all([
    transaction.get(db.doc(`users/${fallbackUid}`)),
    transaction.get(db.doc(getStudentHistoryDictionaryWordPath({ year, semester }, fallbackUid, termId))),
  ]);
  const profile = profileSnap.data() || {};
  const word = wordSnap.data() || {};
  if (
    !profileSnap.exists || String(profile.role || "").trim() !== "student"
    || (Object.hasOwn(profile, "uid") && profile.uid !== fallbackUid)
    || !wordSnap.exists || word.status !== "requested"
    || word.requestId !== fallbackRequestId
    || typeof word.normalizedWord !== "string"
    || normalizeHistoryDictionaryWord(word.normalizedWord) !== normalizedWord
    || (Object.hasOwn(word, "word") && (typeof word.word !== "string"
      || normalizeHistoryDictionaryWord(word.word) !== normalizedWord))
    || String(word.year || "") !== year || String(word.semester || "") !== semester
    || (Object.hasOwn(word, "uid") && word.uid !== fallbackUid)
    || (Object.hasOwn(word, "termId") && word.termId !== termId)
    || (Object.hasOwn(word, "requestOriginTermId") && word.requestOriginTermId !== ""
      && (!isHistoryDictionaryPathId(word.requestOriginTermId, 80) || word.requestOriginTermId !== termId))
  ) failHistoryDictionaryRequestTarget("HISTORY_DICTIONARY_FALLBACK_UNVERIFIED");
  return {
    snapshot, uid: fallbackUid, pending: true, recovered: true, wordSnap,
    data: {
      word: sanitizeHistoryDictionaryWord(word.word || normalizedWord),
      normalizedWord, uid: fallbackUid, year, semester,
      studentName: sanitizeHistoryDictionaryText(word.studentName || profile.name, 40),
      grade: sanitizeHistoryDictionaryText(word.grade || profile.grade, 8),
      class: sanitizeHistoryDictionaryText(word.class || profile.class, 8),
      number: sanitizeHistoryDictionaryText(word.number || profile.number, 8),
      memo: sanitizeHistoryDictionaryText(word.memo, 240) || "학생 단어장에서 확인해 복구한 요청입니다.",
      createdAt: word.createdAt || null,
      updatedAt: word.updatedAt || word.createdAt || null,
    },
  };
};

const resolveHistoryDictionaryRequestsWithTerm = async ({
  managerUid, termId, requestId = "", fallbackRequestId = "", fallbackUid = "",
  year = "", semester = "",
  transaction: suppliedTransaction = null, termData = null,
}) => {
  // Validate path components before constructing an Admin SDK document reference.
  assertHistoryDictionaryRequestTargetInput({
    termId, normalizedWord: "pending-term-read", year, semester,
    requestId, fallbackRequestId, fallbackUid,
  });
  const termRef = db.doc(getHistoryDictionaryTermPath({ year, semester }, termId));
  const apply = async (transaction) => {
    const termSnap = await transaction.get(termRef);
    if (!termSnap.exists && !termData) throw new HttpsError("not-found", "Dictionary term does not exist.");
    const term = termData || termSnap.data() || {};
    if (term.status !== "published" || !String(term.definition || "").trim())
      throw new HttpsError("failed-precondition", "Dictionary term is not published.");
    const normalizedWord = normalizeHistoryDictionaryWord(term.normalizedWord || term.word);
    assertHistoryDictionaryRequestTargetInput({
      termId, normalizedWord, year, semester, requestId, fallbackRequestId, fallbackUid,
    });
    const fallback = await readHistoryDictionaryFallbackTarget({
      transaction, termId, normalizedWord, year, semester, fallbackRequestId, fallbackUid,
    });
    if (fallback && !fallback.pending) return { termId, normalizedWord, resolved: [] };

    let targets;
    if (requestId) {
      const snapshot = await transaction.get(db.doc(getHistoryDictionaryRequestPath({ year, semester }, requestId)));
      const target = inspectHistoryDictionaryRequestTarget({
        snapshot, termId, normalizedWord, year, semester,
      });
      targets = target.pending ? [target] : [];
    } else {
      const requestSnap = await transaction.get(
        db.collection(`years/${year}/semesters/${semester}/history_dictionary_requests`)
          .where("normalizedWord", "==", normalizedWord)
          .where("year", "==", year)
          .where("semester", "==", semester)
          .where("status", "in", ["requested", "needs_approval"])
          .limit(101),
      );
      if (requestSnap.docs.length > 100)
        throw new HttpsError("resource-exhausted", "미처리 요청이 많습니다. 요청 목록에서 나누어 승인해 주세요.");
      targets = requestSnap.docs.map((snapshot) => inspectHistoryDictionaryRequestTarget({
        snapshot, termId, normalizedWord, year, semester,
      }));
    }
    if (fallback && !targets.some((target) => target.snapshot.ref.path === fallback.snapshot.ref.path))
      targets.push(fallback);

    // Read all word snapshots before staging any request/word writes. In
    // particular, preserve createdAt and reward/profile metadata on existing rows.
    const preparedTargets = await Promise.all(targets.map(async (target) => {
      const wordSnap = target.wordSnap || await transaction.get(
        db.doc(getStudentHistoryDictionaryWordPath({ year, semester }, target.uid, termId)),
      );
      assertHistoryDictionaryStudentWordBinding({
        snapshot: wordSnap, uid: target.uid, termId, requestId: target.snapshot.ref.id,
        normalizedWord, year, semester,
      });
      return { ...target, wordSnap };
    }));
    const resolved = [];
    for (const target of preparedTargets) {
      const resolution = {
        status: "resolved", matchedTermId: termId, resolvedTermId: termId,
        resolvedBy: managerUid, resolvedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (target.recovered) {
        transaction.create(target.snapshot.ref, {
          ...target.data, createdAt: target.data.createdAt || FieldValue.serverTimestamp(),
          ...resolution,
        });
      } else {
        transaction.set(target.snapshot.ref, resolution, { merge: true });
      }
      const existingWord = target.wordSnap.data() || {};
      transaction.set(
        db.doc(getStudentHistoryDictionaryWordPath({ year, semester }, target.uid, termId)),
        {
          year, semester, uid: target.uid,
          termId, word: sanitizeHistoryDictionaryWord(term.word), normalizedWord,
          definition: sanitizeHistoryDictionaryText(term.definition, 1200),
          studentLevel: sanitizeHistoryDictionaryText(term.studentLevel, 80),
          tags: sanitizeHistoryDictionaryTags(term.tags), status: "saved",
          requestId: target.snapshot.ref.id, updatedAt: FieldValue.serverTimestamp(),
          requestOriginTermId: termId,
          createdAt: existingWord.createdAt || FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      const notification = dictionaryNotifications.buildResolutionEvent({
        requestId: target.snapshot.ref.id, requestData: target.data,
        uid: target.uid, year, semester, word: sanitizeHistoryDictionaryWord(term.word),
        termId, actorUid: managerUid, timestamp: FieldValue.serverTimestamp(),
      });
      transaction.create(db.doc(notification.path), notification.data);
      resolved.push({ uid: target.uid, requestId: target.snapshot.ref.id, word: sanitizeHistoryDictionaryWord(term.word), notificationPath: notification.path });
    }
    return { termId, normalizedWord, resolved };
  };
  return suppliedTransaction ? apply(suppliedTransaction) : db.runTransaction(apply);
};

exports.saveHistoryDictionaryTermsBulk = onCall(
  {
    region: REGION,
    timeoutSeconds: 60,
    memory: "512MiB",
  },
  async (request) => {
    await assertHistoryDictionaryWriteManager(request);
    // Keep the old deployed callable fail-closed for cached clients. Only the
    // Gateway path may create terms together with its receipt and audit.
    throw new HttpsError(
      "failed-precondition",
      "이전 일괄 등록 경로는 종료되었습니다. 화면을 새로 고친 뒤 다시 등록해 주세요.",
      {
        reason: "LEGACY_DICTIONARY_IMPORT_RETIRED",
        replacement: "executeCommand/saveHistoryDictionaryTermsBulk",
      },
    );
  },
);

const saveHistoryDictionaryTermOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const manager = context.identity;
    const word = sanitizeHistoryDictionaryWord(request.data?.word);
    const normalizedWord = normalizeHistoryDictionaryWord(word);
    const definition = sanitizeHistoryDictionaryText(
      request.data?.definition,
      1200,
    );
    const studentLevel = sanitizeHistoryDictionaryText(
      request.data?.studentLevel || "중학생 수준",
      80,
    );
    const relatedUnitId = sanitizeHistoryDictionaryText(
      request.data?.relatedUnitId,
      120,
    );
    const tags = sanitizeHistoryDictionaryTags(request.data?.tags);
    // IDs are validated as complete path components, never truncated/coerced.
    const fallbackRequestId = request.data?.fallbackRequestId ?? "";
    const fallbackUid = request.data?.fallbackUid ?? "";

    if (!word || !normalizedWord) {
      throw new HttpsError("invalid-argument", "A word is required.");
    }
    if (!definition || definition.length < 5) {
      throw new HttpsError("invalid-argument", "Definition is too short.");
    }

    const termId = buildHistoryDictionaryTermId(normalizedWord);
    const termRef = db.doc(getHistoryDictionaryTermPath(dictionaryScope, termId));
    const scoped =
      getOptionalYearSemester(request.data) ||
      (await getCurrentConfiguredYearSemester());
    const resolvedResult = await context.runTransaction(async (transaction) => {
      const termSnap = await transaction.get(termRef);
      const fallback = await readHistoryDictionaryFallbackTarget({
        transaction, termId, normalizedWord,
        year: scoped?.year || "", semester: scoped?.semester || "",
        fallbackRequestId, fallbackUid,
      });
      if (fallback && !fallback.pending) return { termId, normalizedWord, resolved: [] };
      const nextTerm = {
          year: dictionaryScope.year, semester: dictionaryScope.semester,
          word,
          normalizedWord,
          definition,
          studentLevel,
          relatedUnitId,
          tags,
          status: "published",
          createdBy: termSnap.exists
            ? termSnap.data()?.createdBy || manager.uid
            : manager.uid,
          updatedBy: manager.uid,
          createdAt: termSnap.exists
            ? termSnap.data()?.createdAt || context.timestamp
            : context.timestamp,
          updatedAt: context.timestamp,
          publishedAt: context.timestamp,
        };
      // Resolve against this exact definition. All target reads and validation
      // finish before any writes; a failed fanout rolls back the shared term too.
      const resolved = await resolveHistoryDictionaryRequestsWithTerm({
        managerUid: manager.uid, termId, fallbackRequestId, fallbackUid,
        year: scoped?.year || "", semester: scoped?.semester || "",
        transaction, termData: nextTerm,
      });
      transaction.set(termRef, nextTerm, { merge: true });
      return resolved;
    });

    return {
      termId,
      resolvedCount: resolvedResult.resolved.length,
    };
  };
exports.saveHistoryDictionaryTerm = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

const approveHistoryDictionaryTermForRequestsOperation = async (request, context) => {
    const dictionaryScope = assertYearSemester(request.data);
    const manager = context.identity;
    const { year, semester } = assertYearSemester(request.data);
    const termId = request.data?.termId ?? "";
    const requestId = request.data?.requestId ?? "";
    if (!termId) {
      throw new HttpsError("invalid-argument", "termId is required.");
    }

    const result = await resolveHistoryDictionaryRequestsWithTerm({
      transaction: context.transaction.native,
      managerUid: manager.uid,
      termId,
      requestId,
      year,
      semester,
    });


    return {
      termId,
      resolvedCount: result.resolved.length,
    };
  };
exports.approveHistoryDictionaryTermForRequests = onCall({ region: REGION, enforceAppCheck: true }, async () => { throw new HttpsError("failed-precondition", "화면을 새로고침한 뒤 다시 저장해 주세요.", { reason: "HISTORY_DICTIONARY_COMMAND_REQUIRED" }); });

exports.updateStudentProfileIcon = onCall(
  { region: REGION },
  async (request) => {
    const { uid } = await assertAllowedWestoryUser(request);
    const { year, semester } = assertYearSemester(request.data);
    const emojiId = String(request.data?.emojiId || "").trim();

    if (!emojiId) {
      throw new HttpsError("invalid-argument", "A valid emojiId is required.");
    }

    const result = await db.runTransaction(async (transaction) => {
      const { ref: userRef, profile } = await getUserProfile(uid);
      const { wallet } = await ensureWallet(
        transaction,
        year,
        semester,
        uid,
        profile,
      );
      const policy = await loadPolicy(transaction, year, semester);
      const emojiEntry = getProfileEmojiEntryById(
        emojiId,
        policy.rankPolicy.emojiRegistry,
      );

      if (!emojiEntry || emojiEntry.enabled === false) {
        throw new HttpsError(
          "invalid-argument",
          "A valid emojiId is required.",
        );
      }

      const currentRankEarnedTotal = await getCurrentRankEarnedTotal(
        transaction,
        year,
        semester,
        uid,
        wallet,
      );
      const currentTierCode = getCurrentTierCodeForRankTotal(
        currentRankEarnedTotal,
        policy.rankPolicy,
      );
      const allowedEmojiIds = getAllowedEmojiIdsForTier(
        policy.rankPolicy,
        currentTierCode,
      );

      if (!allowedEmojiIds.includes(emojiId)) {
        throw new HttpsError(
          "failed-precondition",
          "This profile emoji is locked for the current rank.",
        );
      }

      transaction.set(
        userRef,
        {
          profileEmojiId: emojiEntry.id,
          profileIcon: emojiEntry.emoji,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      return {
        emojiId,
        profileIcon: emojiEntry.emoji,
        tierCode: currentTierCode,
      };
    });

    await markWisHallOfFameDirtySafely(year, semester);
    return result;
  },
);

const authorizeCommandGatewayActor = async ({
  request,
  identity,
  commandType,
}) => {
  const lessonAnswerCommandTypes = Object.values(lessonAnswers.LESSON_ANSWER_COMMAND_TYPES);
  const dictionaryCommandTypes = Object.values(historyDictionaryCommands.HISTORY_DICTIONARY_COMMAND_TYPES);
  const lessonManagementCommandTypes = Object.values(lessonManagement.LESSON_COMMAND_TYPES);
  const sourceArchiveCommandTypes = Object.values(sourceArchiveManagement.SOURCE_ARCHIVE_COMMAND_TYPES);
  const mapManagementCommandTypes = Object.values(mapManagement.MAP_COMMAND_TYPES);
  const patchNoteCommandTypes = Object.values(teacherPatchNotes.PATCH_NOTE_COMMAND_TYPES);
  const dictionaryImportCommandTypes = Object.values(historyDictionaryImport.HISTORY_DICTIONARY_IMPORT_COMMAND_TYPES);
  const assessmentCommandTypes = Object.values(
    assessmentLifecycle.ASSESSMENT_COMMAND_TYPES,
  );
  const gradeCommandTypes = Object.values(gradeEvidence.GRADE_COMMAND_TYPES);
  const wisCommandTypes = Object.values(wisEconomy.WIS_COMMAND_TYPES);
  const w8CommandTypes = Object.values(w8Domains.W8_COMMAND_TYPES);
  const teacherOperationsCommandTypes = Object.values(
    teacherOperations.TEACHER_OPERATIONS_COMMAND_TYPES,
  );
  const semesterCutoverCommandTypes = Object.values(
    semesterCutover.CUTOVER_COMMAND_TYPES,
  );
  if (
    commandType !== commandGateway.GET_SEMESTER_CORE_STATE_COMMAND_TYPE &&
    commandType !== commandGateway.COMMAND_TYPES.ADJUST_TEACHER_POINTS &&
    commandType !== wisLegacyMigration.COMMAND_TYPE &&
    commandType !== studentEnrollmentProfile.COMMAND_TYPE &&
    commandType !== studentRegistrationApproval.COMMAND_TYPE &&
    commandType !== mapTagWisReward.COMMAND_TYPE &&
    !assessmentCommandTypes.includes(commandType) &&
    !lessonAnswerCommandTypes.includes(commandType) &&
    !dictionaryCommandTypes.includes(commandType) &&
    !lessonManagementCommandTypes.includes(commandType) &&
    !sourceArchiveCommandTypes.includes(commandType) &&
    !mapManagementCommandTypes.includes(commandType) &&
    !patchNoteCommandTypes.includes(commandType) &&
    !dictionaryImportCommandTypes.includes(commandType) &&
    !gradeCommandTypes.includes(commandType) &&
    !wisCommandTypes.includes(commandType) &&
    !w8CommandTypes.includes(commandType) &&
    !teacherOperationsCommandTypes.includes(commandType) &&
    !semesterCutoverCommandTypes.includes(commandType)
  ) {
    return null;
  }
  const actorUid = String(identity?.uid || "").trim();
  const authenticatedUid = String(request.auth?.uid || "").trim();
  const actorEmail = String(identity?.email || "")
    .trim()
    .toLowerCase();
  const tokenEmail = String(request.auth?.token?.email || "")
    .trim()
    .toLowerCase();
  if (
    !actorUid ||
    actorUid !== authenticatedUid ||
    !actorEmail ||
    actorEmail !== tokenEmail
  ) {
    throw new HttpsError("permission-denied", "Authenticated actor mismatch.", {
      reason: "COMMAND_ACTOR_MISMATCH",
    });
  }
  if (actorEmail === ADMIN_EMAIL) {
    if (historyDictionaryCommands.STUDENT_COMMAND_TYPES.has(commandType)) {
      throw new HttpsError("permission-denied", "학생 계정으로 사전을 저장해 주세요.", { reason: "HISTORY_DICTIONARY_ROLE_REQUIRED" });
    }
    if (lessonAnswerCommandTypes.includes(commandType)) {
      throw new HttpsError("permission-denied", "학생 계정으로 답안을 저장해 주세요.", { reason: "LESSON_STUDENT_REQUIRED" });
    }
    if (
      gradeCommandTypes.includes(commandType) &&
      gradeEvidence.STUDENT_COMMAND_TYPES.has(commandType)
    ) {
      throw new HttpsError(
        "permission-denied",
        "A student account is required.",
        {
          reason: "GRADE_STUDENT_REQUIRED",
        },
      );
    }
    if (
      wisCommandTypes.includes(commandType) &&
      wisEconomy.STUDENT_COMMAND_TYPES.has(commandType)
    ) {
      throw new HttpsError(
        "permission-denied",
        "A student account is required.",
        {
          reason: "WIS_STUDENT_REQUIRED",
        },
      );
    }
    if (
      w8CommandTypes.includes(commandType) &&
      w8Domains.STUDENT_COMMAND_TYPES.has(commandType)
    ) {
      throw new HttpsError(
        "permission-denied",
        "A student account is required.",
        {
          reason: "W8_STUDENT_REQUIRED",
        },
      );
    }
    return {
      actorUid,
      actorEmail,
      actorRole: "admin",
      actorCapability: `command:${commandType}`,
    };
  }
  if (commandType === commandGateway.GET_SEMESTER_CORE_STATE_COMMAND_TYPE) {
    // The normal highest administrator was handled above. This branch is the
    // exact Staging visual-fixture exception for the read-only resolver.
    const profileSnapshot = await db.doc(`users/${actorUid}`).get();
    const profile = profileSnapshot.exists ? profileSnapshot.data() || {} : {};
    if (
      !commandGateway.isTrustedW10PVisualFixtureAdmin({
        projectId: commandGateway.resolveProjectId(),
        commandType,
        request,
        identity,
        profile,
      })
    ) {
      throw new HttpsError(
        "permission-denied",
        "Only the Westory administrator can execute this command.",
        { reason: "COMMAND_ADMIN_REQUIRED" },
      );
    }
    return {
      actorUid,
      actorEmail,
      actorRole: "admin",
      actorCapability: "w10p_visual_fixture:semester_core_read",
    };
  }
  const profileSnapshot = await db.doc(`users/${actorUid}`).get();
  const profile = profileSnapshot.exists ? profileSnapshot.data() || {} : {};
  if (commandType === assessmentLifecycle.ASSESSMENT_COMMAND_TYPES.SAVE_ACHIEVEMENT_PROFILE) {
    if (profile.role !== "teacher")
      throw new HttpsError("permission-denied", "교사가 분석 성취수준을 확인해야 합니다.", { reason: "ACHIEVEMENT_PROFILE_TEACHER_REQUIRED" });
    return { actorUid, actorEmail, actorRole: "teacher", actorCapability: "achievement-profile:confirm" };
  }
  if (commandType === wisLegacyMigration.COMMAND_TYPE) {
    throw new HttpsError("permission-denied", "최고 관리자만 위스 자료를 이전할 수 있습니다.", { reason: "WIS_MIGRATION_ADMIN_REQUIRED" });
  }
  if ([studentEnrollmentProfile.COMMAND_TYPE, studentRegistrationApproval.COMMAND_TYPE].includes(commandType)) {
    if (!profileSnapshot.exists || profile.role !== "teacher")
      throw new HttpsError("permission-denied", "학생 정보를 수정할 교사 권한이 필요합니다.", { reason: "STUDENT_PROFILE_MANAGER_REQUIRED" });
    return { actorUid, actorEmail, actorRole: "teacher", actorCapability: "student-profile:manage" };
  }
  if (semesterCutoverCommandTypes.includes(commandType)) {
    throw new HttpsError(
      "permission-denied",
      "Highest administrator authority is required.",
      {
        reason: "W11_ADMIN_REQUIRED",
      },
    );
  }
  if (dictionaryImportCommandTypes.includes(commandType)) {
    if (!profileSnapshot.exists || String(profile.role || "").trim() !== "teacher") {
      throw new HttpsError("permission-denied", "역사 사전을 등록할 교사 권한이 필요합니다.", { reason: "HISTORY_DICTIONARY_IMPORT_TEACHER_REQUIRED" });
    }
    return { actorUid, actorEmail, actorRole: "teacher", actorCapability: "history_dictionary:import" };
  }
  if (dictionaryCommandTypes.includes(commandType)) {
    const role = historyDictionaryCommands.STUDENT_COMMAND_TYPES.has(commandType) ? "student" : "teacher";
    if (!profileSnapshot.exists || profile.role !== role)
      throw new HttpsError("permission-denied", "이 작업을 할 수 있는 계정으로 로그인해 주세요.", { reason: "HISTORY_DICTIONARY_ROLE_REQUIRED" });
    return { actorUid, actorEmail, actorRole: role, actorCapability: `history_dictionary:${role}` };
  }
  if (lessonAnswerCommandTypes.includes(commandType)) {
    if (!profileSnapshot.exists || profile.role !== "student") {
      throw new HttpsError("permission-denied", "학생 계정으로 답안을 저장해 주세요.", { reason: "LESSON_STUDENT_REQUIRED" });
    }
    return { actorUid, actorEmail, actorRole: "student", actorCapability: "lesson:save_own_answers" };
  }
  if (commandType === mapTagWisReward.COMMAND_TYPE) {
    if (!profileSnapshot.exists || profile.role !== "student")
      throw new HttpsError("permission-denied", "학생 계정으로 지도 태그를 탐색해 주세요.", { reason: "MAP_REWARD_STUDENT_REQUIRED" });
    return { actorUid, actorEmail, actorRole: "student", actorCapability: "map:claim_own_reward" };
  }
  if (lessonManagementCommandTypes.includes(commandType) || mapManagementCommandTypes.includes(commandType)) {
    if (!profileSnapshot.exists || profile.role !== "teacher") throw new HttpsError("permission-denied", "수업자료 편집 권한이 필요합니다.", { reason: "LESSON_MANAGE_REQUIRED" });
    return { actorUid, actorEmail, actorRole: "teacher", actorCapability: "lesson:manage" };
  }
  if (sourceArchiveCommandTypes.includes(commandType)) {
    if (!profileSnapshot.exists || profile.role !== "teacher") throw new HttpsError("permission-denied", "사료창고 편집 권한이 필요합니다.", { reason: "SOURCE_ARCHIVE_MANAGE_REQUIRED" });
    return { actorUid, actorEmail, actorRole: "teacher", actorCapability: "source-archive:manage" };
  }
  if (patchNoteCommandTypes.includes(commandType)) {
    if (!profileSnapshot.exists || profile.role !== "teacher") throw new HttpsError("permission-denied", "교사 개인 메모만 저장할 수 있습니다.", { reason: "PATCH_NOTE_TEACHER_REQUIRED" });
    return { actorUid, actorEmail, actorRole: "teacher", actorCapability: "patch-note:manage_own" };
  }
  if (teacherOperationsCommandTypes.includes(commandType)) {
    const role = String(profile.role || "student").trim() || "student";
    if (teacherOperations.ADMIN_COMMAND_TYPES.has(commandType)) {
      throw new HttpsError(
        "permission-denied",
        "Administrator authority is required.",
        {
          reason: "W9_ADMIN_REQUIRED",
        },
      );
    }
    const permissions = Array.isArray(profile.staffPermissions)
      ? profile.staffPermissions
      : [];
    if (
      role !== "teacher" ||
      profile.teacherPortalEnabled !== true ||
      !permissions.some((permission) =>
        ["lesson_read", "quiz_read", "point_manage"].includes(permission),
      )
    ) {
      throw new HttpsError(
        "permission-denied",
        "Teacher Operations authority is required.",
        {
          reason: "W9_MANAGE_REQUIRED",
        },
      );
    }
    return {
      actorUid,
      actorEmail,
      actorRole: "teacher",
      actorCapability: "teacher_role+teacherPortalEnabled+domain_manage",
    };
  }
  if (w8CommandTypes.includes(commandType)) {
    const role = String(profile.role || "student").trim() || "student";
    if (w8Domains.STUDENT_COMMAND_TYPES.has(commandType)) {
      if (role !== "student") {
        throw new HttpsError(
          "permission-denied",
          "A student account is required.",
          {
            reason: "W8_STUDENT_REQUIRED",
          },
        );
      }
      return {
        actorUid,
        actorEmail,
        actorRole: "student",
        actorCapability: `w8:${commandType}`,
      };
    }
    if (w8Domains.ADMIN_COMMAND_TYPES.has(commandType)) {
      throw new HttpsError(
        "permission-denied",
        "Administrator authority is required.",
        {
          reason: "W8_ADMIN_REQUIRED",
        },
      );
    }
    if (role !== "teacher") {
      throw new HttpsError(
        "permission-denied",
        "Teacher W8 management authority is required.",
        {
          reason: "W8_MANAGE_REQUIRED",
        },
      );
    }
    return {
      actorUid,
      actorEmail,
      actorRole: "teacher",
      actorCapability: "teacher_role",
    };
  }
  if (wisCommandTypes.includes(commandType)) {
    const role = String(profile.role || "student").trim() || "student";
    if (wisEconomy.STUDENT_COMMAND_TYPES.has(commandType)) {
      // 위스를 쓰는 학생 명령(상점 주문·취소)은 이 로그인에 묶인 위스 비밀번호
      // 잠금 해제가 있어야 한다. 학교 태블릿에 남은 다른 학생의 로그인으로는
      // 비밀번호 없이 그 학생의 위스를 쓰지 못한다. 학생이 아니면 바로 아래에서 거절한다.
      if (role === "student")
        await assertWisPinUnlocked({
          db,
          uid: actorUid,
          authTime: request.auth?.token?.auth_time,
          token: request.data?._stockPin,
        });
      if (role !== "student") {
        throw new HttpsError(
          "permission-denied",
          "A student account is required.",
          {
            reason: "WIS_STUDENT_REQUIRED",
          },
        );
      }
      return {
        actorUid,
        actorEmail,
        actorRole: "student",
        actorCapability: `wis:${commandType}`,
      };
    }
    const permissions = Array.isArray(profile.staffPermissions)
      ? profile.staffPermissions
      : [];
    const pointPortalEligible =
      role === "teacher" || profile.teacherPortalEnabled === true;
    if (!pointPortalEligible || !permissions.includes("point_manage")) {
      throw new HttpsError(
        "permission-denied",
        "Wis management permission is required.",
        {
          reason: "WIS_MANAGE_REQUIRED",
        },
      );
    }
    return {
      actorUid,
      actorEmail,
      actorRole: role === "admin" ? "admin" : "teacher",
      actorCapability: "point_manage",
    };
  }
  if (gradeCommandTypes.includes(commandType)) {
    const isStudentCommand =
      gradeEvidence.STUDENT_COMMAND_TYPES.has(commandType);
    const role = String(profile.role || "student").trim() || "student";
    if (isStudentCommand) {
      if (role !== "student") {
        throw new HttpsError(
          "permission-denied",
          "A student account is required.",
          {
            reason: "GRADE_STUDENT_REQUIRED",
          },
        );
      }
      return {
        actorUid,
        actorEmail,
        actorRole: "student",
        actorCapability: `grade:${commandType}`,
      };
    }
    if (role !== "teacher") {
      throw new HttpsError(
        "permission-denied",
        "Grade management permission is required.",
        {
          reason: "GRADE_MANAGE_REQUIRED",
        },
      );
    }
    return {
      actorUid,
      actorEmail,
      actorRole: "teacher",
      actorCapability: "teacher_role",
    };
  }
  if (assessmentCommandTypes.includes(commandType)) {
    const isStudentCommand =
      assessmentLifecycle.STUDENT_COMMAND_TYPES.has(commandType);
    const role = String(profile.role || "student").trim() || "student";
    if (commandType === assessmentLifecycle.ASSESSMENT_COMMAND_TYPES.APPLY_HISTORY_CLASSROOM_EXEMPTION && !["teacher", "admin"].includes(role)) {
      throw new HttpsError("permission-denied", "교사만 면제권을 사용할 수 있습니다.", { reason: "ASSESSMENT_MANAGE_REQUIRED" });
    }
    if (isStudentCommand) {
      if (role !== "student") {
        throw new HttpsError(
          "permission-denied",
          "A student account is required.",
          {
            reason: "ASSESSMENT_STUDENT_REQUIRED",
          },
        );
      }
      return {
        actorUid,
        actorEmail,
        actorRole: "student",
        actorCapability: `assessment:${commandType}`,
      };
    }
    const permissions = Array.isArray(profile.staffPermissions)
      ? profile.staffPermissions
      : [];
    if (
      profile.teacherPortalEnabled !== true ||
      (!permissions.includes("quiz_read") &&
        !permissions.includes("lesson_read"))
    ) {
      throw new HttpsError(
        "permission-denied",
        "Assessment management permission is required.",
        {
          reason: "ASSESSMENT_MANAGE_REQUIRED",
        },
      );
    }
    return {
      actorUid,
      actorEmail,
      actorRole: role === "admin" ? "admin" : "teacher",
      actorCapability: permissions.includes("quiz_read")
        ? "quiz_read"
        : "lesson_read",
    };
  }
  if (!hasStaffPermission(profile, "point_manage")) {
    throw new HttpsError(
      "permission-denied",
      "point_manage permission is required.",
      {
        reason: "COMMAND_CAPABILITY_REQUIRED",
        capability: "point_manage",
      },
    );
  }
  return {
    actorUid,
    actorEmail,
    actorRole: String(profile.role || "teacher").trim() || "teacher",
    actorCapability: "point_manage",
  };
};

const legacyPointV1CommandAdapter = createLegacyPointV1CommandAdapter({
  db,
  getPointWalletPath,
  getPointPolicyPath,
  getPointTransactionsPath: (year, semester) =>
    getPointCollectionPath(year, semester, "point_transactions"),
  getWisHallOfFamePath,
  ensureWallet,
  loadPolicy,
  getCurrentRankEarnedTotal,
  buildWalletBase,
  buildWalletRankState,
  createTransactionPayload,
});
const retiredLegacyPointV1CommandAdapter = {
  apply: async () => {
    throw new HttpsError(
      "failed-precondition",
      "이전 위스 조정 경로는 종료되었습니다.",
      {
        reason: "CLIENT_UPDATE_REQUIRED",
        replacement: "adjustWis",
      },
    );
  },
};

const archiveEnrollmentReadinessAdapter =
  archiveEnrollment.createArchiveEnrollmentReadinessAdapter();
const assessmentReadinessAdapter =
  assessmentLifecycle.createAssessmentReadinessAdapter();
const gradeEvidenceReadinessAdapter =
  gradeEvidence.createGradeReadinessAdapter();
const wisEconomyReadinessAdapter = wisEconomy.createWisReadinessAdapter();
const w8ReadinessAdapter = w8Domains.createW8ReadinessAdapter();
const teacherOperationsReadinessAdapter =
  teacherOperations.createTeacherOperationsReadinessAdapter();
const semesterCutoverReadinessAdapter =
  semesterCutover.createSemesterCutoverReadinessAdapter();
const readinessAdapters = [
  archiveEnrollmentReadinessAdapter,
  assessmentReadinessAdapter,
  gradeEvidenceReadinessAdapter,
  wisEconomyReadinessAdapter,
  w8ReadinessAdapter,
  teacherOperationsReadinessAdapter,
  semesterCutoverReadinessAdapter,
];
const semesterCoreCommandAdapter =
  semesterCore.createSemesterCoreCommandAdapter({
    getDefaultPointPolicy,
    projectId: commandGateway.resolveProjectId(),
    readinessAdapters,
  });
const archiveEnrollmentCommandAdapter =
  archiveEnrollment.createArchiveEnrollmentCommandAdapter();
const createHistoryClassroomSync = (options = {}) =>
  require("./historyClassroomSync").createHistoryClassroomSync({
      prepareInput: (year, semester, input, config) =>
        prepareNotificationInput(year, semester, input, input.audience, config),
      expiresAt: getNotificationExpiryTimestamp,
      ...options,
  });
// The bounded maintenance script reuses exactly the callable's notification
// settings/templates. This factory is not attached to the root Functions entry.
exports.createHistoryClassroomSync = createHistoryClassroomSync;
const assessmentCommandAdapter =
  assessmentLifecycle.createAssessmentCommandAdapter({
    historySync: createHistoryClassroomSync(),
    wisRewards: wisEconomy.createAssessmentWisRewardAdapter({
      loadPolicy: async (transaction, semesterId) => {
        const [year, semester] = semesterId.split("-");
        return loadPolicy({ get: async (ref) => {
          const snapshot = await transaction.get(ref.path);
          return { exists: snapshot.exists, data: () => snapshot.data };
        } }, year, semester);
      },
      resolveActivityReward,
    }),
  });
const lessonAnswerCommandAdapter = lessonAnswers.createLessonAnswerCommandAdapter();
const lessonManagementCommandAdapter = lessonManagement.createLessonCommandAdapter();
const sourceArchiveCommandAdapter = sourceArchiveManagement.createSourceArchiveCommandAdapter();
const mapManagementCommandAdapter = mapManagement.createMapCommandAdapter();
const patchNoteCommandAdapter = teacherPatchNotes.createPatchNoteCommandAdapter();
const dictionaryImportCommandAdapter = historyDictionaryImport.createHistoryDictionaryImportCommandAdapter();
const dictionaryLegacyRewards = require("./historyDictionaryLegacyReward").createHistoryDictionaryLegacyReward({
  db, loadPolicy, ensureWallet, getCurrentRankEarnedTotal, buildWalletBase, buildWalletRankState, createTransactionPayload,
});
const dictionaryWisRewards = require("./historyDictionaryWisReward").createHistoryDictionaryWisReward({
  db, wisEconomy, sha256: commandGateway.sha256, loadPolicy, getKstDateKey,
});
const dictionaryRuntime = require("./historyDictionaryRuntime").createHistoryDictionaryRuntime({
  db, semesterCore, archiveEnrollment, legacyRewards: dictionaryLegacyRewards,
  wisRewards: dictionaryWisRewards, dictionaryNotifications, getWisHallOfFamePath,
});
const dictionaryCommandAdapter = historyDictionaryCommands.createHistoryDictionaryCommandAdapter({
  db, prepareContext: dictionaryRuntime.prepare,
  operations: {
    requestHistoryDictionaryTerm: requestHistoryDictionaryTermOperation,
    saveStudentHistoryDictionaryWord: saveStudentHistoryDictionaryWordOperation,
    saveStudentHistoryDictionaryEntry: saveStudentHistoryDictionaryEntryOperation,
    deleteStudentHistoryDictionaryWord: deleteStudentHistoryDictionaryWordOperation,
    deleteStudentHistoryDictionaryWordByTeacher: deleteStudentHistoryDictionaryWordByTeacherOperation,
    updateStudentHistoryDictionaryWordByTeacher: updateStudentHistoryDictionaryWordByTeacherOperation,
    saveHistoryDictionaryTerm: saveHistoryDictionaryTermOperation,
    approveHistoryDictionaryTermForRequests: approveHistoryDictionaryTermForRequestsOperation,
  },
});
const gradeEvidenceCommandAdapter = gradeEvidence.createGradeCommandAdapter();
const wisEconomyCommandAdapter = wisEconomy.createWisCommandAdapter({
  projectId: commandGateway.resolveProjectId(),
});
const w8CommandAdapter = w8Domains.createW8CommandAdapter();
const teacherOperationsCommandAdapter =
  teacherOperations.createTeacherOperationsCommandAdapter();
const semesterCutoverCommandAdapter =
  semesterCutover.createSemesterCutoverCommandAdapter({
    projectId: commandGateway.resolveProjectId(),
  });
const commandGatewayStore = commandGateway.createFirestoreStore(db);
// State and receipt reads use a consistent snapshot without locking live
// attempts against concurrent START/SAVE/SUBMIT transactions.
const assessmentReadOnlyStore = commandGateway.createFirestoreStore(db, { readOnly: true });

const commandGatewayCore = commandGateway.createCommandGatewayCore({
  store: commandGatewayStore,
  readOnlyStore: assessmentReadOnlyStore,
  authorizeCommand: authorizeCommandGatewayActor,
  commandAdapters: {
    [mapTagWisReward.COMMAND_TYPE]: wisEconomy.createMapTagWisRewardAdapter({
      loadPolicy: async (transaction, scope) => {
        const [year, term] = scope.split("-");
        return loadPolicy({ get: async (ref) => {
          const snapshot = await transaction.get(ref.path);
          return { exists: snapshot.exists, data: () => snapshot.data };
        } }, year, term);
      },
    }),
    [studentRegistrationApproval.COMMAND_TYPE]: studentRegistrationApproval.createStudentRegistrationApprovalAdapter({ getAuthUser: (uid) => getAuth().getUser(uid) }),
    [studentEnrollmentProfile.COMMAND_TYPE]: studentEnrollmentProfile.createStudentProfileAdapter(),
    [wisLegacyMigration.COMMAND_TYPE]: wisLegacyMigration.createLegacyWisMigrationAdapter({ projectId: commandGateway.resolveProjectId() }),
    ...Object.fromEntries(Object.values(historyDictionaryCommands.HISTORY_DICTIONARY_COMMAND_TYPES).map((commandType) => [commandType, dictionaryCommandAdapter])),
    ...Object.fromEntries(Object.values(mapManagement.MAP_COMMAND_TYPES).map((commandType) => [commandType, mapManagementCommandAdapter])),
    ...Object.fromEntries(Object.values(sourceArchiveManagement.SOURCE_ARCHIVE_COMMAND_TYPES).map((commandType) => [commandType, sourceArchiveCommandAdapter])),
    ...Object.fromEntries(Object.values(historyDictionaryImport.HISTORY_DICTIONARY_IMPORT_COMMAND_TYPES).map((commandType) => [commandType, dictionaryImportCommandAdapter])),
    ...Object.fromEntries(Object.values(teacherPatchNotes.PATCH_NOTE_COMMAND_TYPES).map((commandType) => [commandType, patchNoteCommandAdapter])),
    ...Object.fromEntries(Object.values(lessonManagement.LESSON_COMMAND_TYPES).map((commandType) => [commandType, lessonManagementCommandAdapter])),
    ...Object.fromEntries(Object.values(lessonAnswers.LESSON_ANSWER_COMMAND_TYPES).map((commandType) => [commandType, lessonAnswerCommandAdapter])),
    [commandGateway.COMMAND_TYPES.ADJUST_TEACHER_POINTS]:
      retiredLegacyPointV1CommandAdapter,
    [commandGateway.COMMAND_TYPES.CREATE_SEMESTER_MANIFEST]:
      semesterCoreCommandAdapter,
    [commandGateway.COMMAND_TYPES.UPDATE_OPERATIONAL_SETTINGS]:
      semesterCoreCommandAdapter,
    [commandGateway.COMMAND_TYPES.UPDATE_SEMESTER_MANIFEST]:
      semesterCoreCommandAdapter,
    [commandGateway.COMMAND_TYPES.VALIDATE_SEMESTER_READINESS]:
      semesterCoreCommandAdapter,
    [commandGateway.COMMAND_TYPES.TRANSITION_SEMESTER_STATUS]:
      semesterCoreCommandAdapter,
    [commandGateway.COMMAND_TYPES.ACTIVATE_SEMESTER]:
      semesterCoreCommandAdapter,
    ...Object.fromEntries(
      Object.values(archiveEnrollment.ARCHIVE_ENROLLMENT_COMMAND_TYPES).map(
        (commandType) => [commandType, archiveEnrollmentCommandAdapter],
      ),
    ),
    ...Object.fromEntries(
      Object.values(assessmentLifecycle.ASSESSMENT_COMMAND_TYPES).map(
        (commandType) => [commandType, assessmentCommandAdapter],
      ),
    ),
    ...Object.fromEntries(
      Object.values(gradeEvidence.GRADE_COMMAND_TYPES).map((commandType) => [
        commandType,
        gradeEvidenceCommandAdapter,
      ]),
    ),
    ...Object.fromEntries(
      Object.values(wisEconomy.WIS_COMMAND_TYPES).map((commandType) => [
        commandType,
        wisEconomyCommandAdapter,
      ]),
    ),
    ...Object.fromEntries(
      Object.values(w8Domains.W8_COMMAND_TYPES).map((commandType) => [
        commandType,
        w8CommandAdapter,
      ]),
    ),
    ...Object.fromEntries(
      Object.values(teacherOperations.TEACHER_OPERATIONS_COMMAND_TYPES).map(
        (commandType) => [commandType, teacherOperationsCommandAdapter],
      ),
    ),
    ...Object.fromEntries(
      Object.values(semesterCutover.CUTOVER_COMMAND_TYPES).map(
        (commandType) => [commandType, semesterCutoverCommandAdapter],
      ),
    ),
  },
  semesterCoreResolver: ({ store, semesterId }) =>
    semesterCore.resolveSemesterCoreState({
      store,
      semesterId,
      readinessAdapters,
    }),
});
const thinkCloudQueuedGatewayCore = {
  ...commandGatewayCore, execute: createThinkCloudSubmitQueue(commandGatewayCore.execute, {
    dequeuedExecute: studentMaintenance.withStudentMaintenanceGuard(commandGatewayCore.execute),
  }),
};
Object.assign(exports, commandGateway.createCallableExports({ core: thinkCloudQueuedGatewayCore }));
exports.executeThinkCloudResponseFast = onCall({ region: "us-central1", memory: "256MiB",
  concurrency: 8, maxInstances: 20, minInstances: 0, timeoutSeconds: 60 },
createThinkCloudFastHandler(thinkCloudQueuedGatewayCore.execute));
exports.getStudentEnrollmentProfileState = onCall({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  const manager = await assertStudentDataManager(request);
  return commandGatewayStore.runTransaction((transaction) => studentEnrollmentProfile.queryStudentProfiles({
    transaction, data: request.data || {},
    actor: { actorUid: manager.uid, actorRole: manager.email === ADMIN_EMAIL ? "admin" : "teacher" },
  }));
});
const studentRegistrationQueryCore = studentRegistrationApproval.createStudentRegistrationApprovalQueryCore({
  store: commandGatewayStore, assertManager: assertStudentDataManager,
});
exports.getStudentRegistrationApprovalState = onCall({ region: REGION, timeoutSeconds: 120 },
  (request) => studentRegistrationQueryCore.getStudentRegistrationApprovalState(request));
const archiveEnrollmentQueryCore =
  archiveEnrollment.createArchiveEnrollmentQueryCore({
    store: commandGatewayStore,
    projectId: commandGateway.resolveProjectId(),
  });
Object.assign(
  exports,
  archiveEnrollment.createArchiveEnrollmentCallableExports({
    core: archiveEnrollmentQueryCore,
  }),
);
const assessmentQueryCore = assessmentLifecycle.createAssessmentQueryCore({
  store: commandGatewayStore,
  readOnlyStore: assessmentReadOnlyStore,
  serverTimestamp: () => FieldValue.serverTimestamp(),
  projectId: commandGateway.resolveProjectId(),
});
Object.assign(
  exports,
  assessmentLifecycle.createAssessmentCallableExports({
    core: assessmentQueryCore,
  }),
);
const gradeEvidenceQueryCore = gradeEvidence.createGradeQueryCore({
  store: commandGatewayStore,
});
Object.assign(
  exports,
  gradeEvidence.createGradeCallableExports({
    core: gradeEvidenceQueryCore,
  }),
);
const wisEconomyQueryCore = wisEconomy.createWisQueryCore({
  store: commandGatewayStore,
});
Object.assign(
  exports,
  wisEconomy.createWisCallableExports({
    core: wisEconomyQueryCore,
  }),
);
const w8QueryCore = w8Domains.createW8QueryCore({
  store: commandGatewayStore,
});
Object.assign(
  exports,
  w8Domains.createW8CallableExports({
    core: w8QueryCore,
  }),
);
const teacherOperationsQueryCore =
  teacherOperations.createTeacherOperationsQueryCore({
    store: commandGatewayStore,
  });
Object.assign(
  exports,
  teacherOperations.createTeacherOperationsCallableExports({
    core: teacherOperationsQueryCore,
  }),
);
const semesterCutoverQueryCore = semesterCutover.createSemesterCutoverQueryCore(
  {
    store: commandGatewayStore,
    projectId: commandGateway.resolveProjectId(),
  },
);
Object.assign(
  exports,
  semesterCutover.createSemesterCutoverCallableExports({
    core: semesterCutoverQueryCore,
  }),
);

const adminSemesterRecords = require("./adminSemesterRecords");
Object.assign(exports, adminSemesterRecords.createAdminSemesterRecordsCallableExports({
  core: adminSemesterRecords.createAdminSemesterRecordsCore({ store: commandGatewayStore }),
}));
const adminSemesterContent = require("./adminSemesterContent");
Object.assign(exports, adminSemesterContent.createAdminSemesterContentCallableExports({
  core: adminSemesterContent.createAdminSemesterContentCore({
    store: commandGatewayStore,
    queryDictionaryWords: async ({ semesterId, pageSize, after }) => {
      const [year, semester] = semesterId.split("-");
      let query = db.collectionGroup("history_dictionary_words")
        .where("year", "==", year).where("semester", "==", semester)
        .orderBy(require("firebase-admin/firestore").FieldPath.documentId())
        .limit(pageSize + 1);
      if (after) query = query.startAfter(db.doc(after));
      const snapshot = await query.get();
      return snapshot.docs.map(document => ({ path: document.ref.path, data: document.data(), exists: true }));
    },
  }),
}));

const retiredW8LegacyCallable = onCall({ region: REGION }, async () => {
  throw new HttpsError(
    "failed-precondition",
    "이전 학습·알림 저장 경로는 종료되었습니다.",
    {
      reason: "CLIENT_UPDATE_REQUIRED",
      replacement: "executeCommand/getW8DomainState",
    },
  );
});
exports.resetLessonCorePointProgress = retiredW8LegacyCallable;
exports.grantHistoryClassroomExemptions = retiredW8LegacyCallable;
exports.revokeHistoryClassroomExemptions = retiredW8LegacyCallable;
exports.reviewHistoryClassroomExemptionRequest = retiredW8LegacyCallable;
exports.createHistoryClassroomExemptionRequest = retiredW8LegacyCallable;
exports.markNotificationsRead = retiredW8LegacyCallable;
exports.clearNotifications = retiredW8LegacyCallable;
exports.createManagedNotifications = retiredW8LegacyCallable;
