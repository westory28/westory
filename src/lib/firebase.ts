import { assertArchiveWritable, isSemesterArchive } from "./semesterArchive";
import { initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  setPersistence,
} from "firebase/auth";
import type { Analytics } from "firebase/analytics";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import type {
  Functions,
  HttpsCallable,
  HttpsCallableOptions,
} from "firebase/functions";
import type { FirebaseStorage } from "firebase/storage";
import { markLoginPerf } from "./loginPerf";
import {
  SESSION_OPEN_ENDPOINT,
  createSessionOpenCallable,
} from "./sessionEndpoint";

const isLocalQaHost = (host: string) =>
  /^(localhost|127\.0\.0\.1)$/i.test(host);
const isWestoryCustomHost = (host: string) =>
  /^(?:www\.)?westory\.kr$/i.test(host);

const configuredAuthDomain = (() => {
  const envDomain =
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    "history-quiz-yongsin.firebaseapp.com";
  if (typeof window === "undefined") return envDomain;

  const runtimeHost = window.location.hostname;
  if (isLocalQaHost(runtimeHost)) return envDomain;

  // Only use the custom domain helper when we are on the real HTTPS site,
  // not on a local hosts-file alias or a custom-port preview.
  if (
    isWestoryCustomHost(runtimeHost) &&
    window.location.protocol === "https:" &&
    !window.location.port
  ) {
    return runtimeHost.toLowerCase();
  }

  return envDomain;
})();

const firebaseConfig = {
  apiKey: "AIzaSyAOlPQ5PFmL0zxmGrGcuEBnqBXisph7kPU",
  authDomain: configuredAuthDomain,
  projectId: "history-quiz-yongsin",
  storageBucket: "history-quiz-yongsin.firebasestorage.app",
  messagingSenderId: "177587430482",
  appId: "1:177587430482:web:d79cc145c11e335cc3ab8b",
  measurementId: "G-LHN97D7R2R",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// Keep the existing export without starting nonessential usage analytics.
const analytics: Analytics | null = null;
let firestoreEmulatorConnected = false;
let functionsEmulatorConnected = false;
let functionsPromise: Promise<Functions> | null = null;
let wisRankingFunctionsPromise: Promise<Functions> | null = null;
let storagePromise: Promise<FirebaseStorage> | null = null;

const useFirebaseEmulators =
  import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true" ||
  Boolean(import.meta.env.VITE_FIRESTORE_EMULATOR_HOST) ||
  Boolean(import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST);
const emulatorHost =
  import.meta.env.VITE_FIRESTORE_EMULATOR_HOST || "127.0.0.1";
const emulatorPort = Number(
  import.meta.env.VITE_FIRESTORE_EMULATOR_PORT || 8080,
);
const functionsEmulatorHost =
  import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST || emulatorHost;
const functionsEmulatorPort = Number(
  import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT || 5001,
);

const isMobileBrowser = (): boolean => {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
};

const authPersistenceReady =
  typeof window === "undefined" || isSemesterArchive
    ? Promise.resolve()
    : (async () => {
        // Old mobile browsers often stall on IndexedDB-backed persistence.
        // Prefer lighter storage first on phones to shorten login startup time.
        const persistenceOrder = isMobileBrowser()
          ? [
              browserLocalPersistence,
              indexedDBLocalPersistence,
              browserSessionPersistence,
              inMemoryPersistence,
            ]
          : [
              indexedDBLocalPersistence,
              browserLocalPersistence,
              browserSessionPersistence,
              inMemoryPersistence,
            ];

        for (const persistence of persistenceOrder) {
          try {
            await setPersistence(auth, persistence);
            return;
          } catch {
            continue;
          }
        }
      })();

void authPersistenceReady.then(() => {
  markLoginPerf("westory-auth-persistence-ready");
});

try {
  const isBrowser = typeof window !== "undefined";

  if (
    import.meta.env.DEV &&
    useFirebaseEmulators &&
    !firestoreEmulatorConnected
  ) {
    connectFirestoreEmulator(db, emulatorHost, emulatorPort);
    firestoreEmulatorConnected = true;
    console.info(
      `[Firebase] Connected Firestore emulator at ${emulatorHost}:${emulatorPort}`,
    );
  }

  if (isBrowser) {
    const currentHost = window.location.hostname;
    const authHost = firebaseConfig.authDomain;
    const isLocalHost = isLocalQaHost(currentHost);
    if (isWestoryCustomHost(currentHost) && authHost !== currentHost) {
      console.warn(
        `[Auth] Non-production westory.kr origin detected (${window.location.origin}); ` +
          `falling back to Firebase authDomain (${authHost}). ` +
          "Use the real HTTPS deployment or localhost/127.0.0.1 for QA login validation.",
      );
    }
    if (!isLocalHost && authHost && currentHost !== authHost) {
      console.warn(
        `[Auth] Current host (${currentHost}) differs from Firebase authDomain (${authHost}). ` +
          "Safari-based browsers may fail redirect login unless the helper domain is configured for the same site.",
      );
    }
  }
} catch (e) {
  console.warn("Analytics not supported:", e);
}
const getFirebaseFunctions = () => {
  assertArchiveWritable();
  return getFunctionsClient();
};

// Internal connection only; public command factories retain the archive fence.
const getFunctionsClient = () => {
  if (!functionsPromise) {
    functionsPromise = import("firebase/functions")
      .then(({ connectFunctionsEmulator, getFunctions }) => {
        const functions = getFunctions(app, "asia-northeast3");
        if (
          import.meta.env.DEV &&
          useFirebaseEmulators &&
          !functionsEmulatorConnected
        ) {
          connectFunctionsEmulator(
            functions,
            functionsEmulatorHost,
            functionsEmulatorPort,
          );
          functionsEmulatorConnected = true;
          console.info(
            `[Firebase] Connected Functions emulator at ${functionsEmulatorHost}:${functionsEmulatorPort}`,
          );
        }
        return functions;
      })
      .catch((error) => {
        functionsPromise = null;
        throw error;
      });
  }
  return functionsPromise;
};

// A fixed read operation for the archive viewer. Callers cannot select a
// function name or action, and localhost retains the existing emulator routing.
export const readWrittenExamAssetChunk = async <ResponseData>(
  input: {
    storagePath: string;
    chunkIndex: number;
    _session: {
      authorityGeneration: string;
      protocolVersion: number;
      revision: string;
    };
  },
  beforeDispatch: () => void,
) => {
  const [functions, { httpsCallable }] = await Promise.all([
    getFunctionsClient(),
    import("firebase/functions"),
  ]);
  const read = httpsCallable<typeof input & { action: "read" }, ResponseData>(
    functions,
    "manageWrittenExamAsset",
  );
  beforeDispatch();
  return read({ ...input, action: "read" });
};

// Latency-sensitive wallet, game and session operations run beside nam5.
const getUsFunctionsClient = () =>
  (wisRankingFunctionsPromise ??= import("firebase/functions")
    .then(({ connectFunctionsEmulator, getFunctions }) => {
      const functions = getFunctions(app, "us-central1");
      if (import.meta.env.DEV && useFirebaseEmulators) {
        connectFunctionsEmulator(
          functions,
          functionsEmulatorHost,
          functionsEmulatorPort,
        );
      }
      return functions;
    })
    .catch((error) => {
      wisRankingFunctionsPromise = null;
      throw error;
    }));

const getHttpsCallable = async <RequestData = unknown, ResponseData = unknown>(
  name: string,
  options?: HttpsCallableOptions,
): Promise<HttpsCallable<RequestData, ResponseData>> => {
  assertArchiveWritable();
  const [functions, { httpsCallable }] = await Promise.all([
    [
      "getWisRankingPreview",
      "openApplicationSessionFast",
      "commandYutRoomFast",
      "commandYongmoRoom",
      "getWisEconomyStateFast",
      "executeWisCommandFast",
      "getWisCommandStatusFast",
      "getWisStockManagement",
      "manageWisStockContest",
      "manageWisStockWeeklyReport",
      "exportWisStockWeeklyReportData",
      "saveWisStock",
      "saveWisStockMarketRules",
      "setWisStockMarketHalted",
      "activateWisStockCatalogPlan",
      "activateWisStockCatalogExits",
      "getStudentWisStockState",
      "getStudentWisStockHistory",
      "getStudentWisStockRanking",
      "getStudentWisStockBonus",
      "claimStudentWisStockBonus",
      "getWisStockInvestmentHistory",
      "transferStudentWisStock",
      "placeStudentWisStockOrder",
      "cancelStudentWisStockOrder",
      "getWisStockOverseasManagement",
      "saveWisStockOverseasMarketRules",
      "setWisStockOverseasMarketHalted",
      "activateWisStockOverseasCatalogPlan",
      "refreshWisStockFxRateNow",
      "getStudentWisStockOverseasState",
      "getStudentWisStockOverseasHistory",
      "placeStudentWisStockOverseasOrder",
      "cancelStudentWisStockOverseasOrder",
      "exchangeStudentWisStockCurrency",
      "commandStudentWisStockPin",
      "resetStudentWisStockPin",
      "executeThinkCloudResponseFast",
      "getThinkCloudStateFast",
      "getStudentVisibleLessonsFast",
      "checkStudentAttendanceFast",
      "executeLessonCorePointCommandFast",
      "getWeplayLobbyFast",
      "getWeplayRankingFast",
      "getJumakState",
      "manageWisShop",
      "bidWisAuction",
      "saveJumakPublication",
      "startJumakGame",
      "finishJumakGame",
      "getJumakRanking",
      "getStudentAvatar",
      "purchaseStudentAvatarItem",
      "saveStudentAvatar",
      "getAvatarStudioState",
      "getTeacherMyPage",
      "getTeacherStudentRoster",
      "saveTeacherAvatar",
      "updateTeacherProfileIcon",
      "getAvatarCatalogPricing",
      "updateAvatarCatalogPricing",
    ].includes(name)
      ? getUsFunctionsClient()
      : getFirebaseFunctions(),
    import("firebase/functions"),
  ]);
  if (name === SESSION_OPEN_ENDPOINT) {
    // Asked beside the database first; Seoul answers when that endpoint is
    // missing or unreachable. Callers keep the Seoul name and their options.
    const open = createSessionOpenCallable<RequestData, unknown>(
      async (endpoint, timeout) =>
        httpsCallable<RequestData, ResponseData>(
          endpoint === SESSION_OPEN_ENDPOINT
            ? functions
            : await getUsFunctionsClient(),
          endpoint,
          { ...options, timeout },
        ),
      { timeout: options?.timeout },
    );
    return open as HttpsCallable<RequestData, ResponseData>;
  }
  const callableOptions =
    name === "exportWisStockWeeklyReportData"
      ? { timeout: 300_000, ...options }
      : options;
  return httpsCallable<RequestData, ResponseData>(
    functions,
    name,
    callableOptions,
  );
};

const getFirebaseStorage = () => {
  if (!storagePromise) {
    storagePromise = import("firebase/storage")
      .then(({ getStorage }) =>
        getStorage(app, `gs://${firebaseConfig.storageBucket}`),
      )
      .catch((error) => {
        storagePromise = null;
        throw error;
      });
  }
  return storagePromise;
};

export {
  app,
  auth,
  db,
  getFirebaseFunctions,
  getHttpsCallable,
  getFirebaseStorage,
  analytics,
  authPersistenceReady,
  configuredAuthDomain,
};
