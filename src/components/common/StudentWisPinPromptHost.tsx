import { Suspense, useSyncExternalStore } from "react";
import { lazyWithRetry } from "../../lib/lazyWithRetry";
import {
  cancelStudentWisPinPrompt,
  isStudentWisPinPromptOpen,
  subscribeStudentWisPinPrompt,
} from "../../lib/studentWisStockPin";

const StudentWisPinDialog = lazyWithRetry(
  () => import("../../pages/student/components/wispi/StudentWisPinDialog"),
  "student-wis-pin-dialog",
);

/** 위스를 쓰기 직전에 요청된 비밀번호 창을 학생 화면 어디서든 띄운다. */
export default function StudentWisPinPromptHost() {
  const open = useSyncExternalStore(
    subscribeStudentWisPinPrompt,
    isStudentWisPinPromptOpen,
  );
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <StudentWisPinDialog onClose={cancelStudentWisPinPrompt} />
    </Suspense>
  );
}
