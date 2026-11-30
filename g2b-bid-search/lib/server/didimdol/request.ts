// 디딤돌 [수집] 버튼의 요청 상태.
// NTIS는 등록한 IP(개발자 PC)에서만 받아 주므로 사이트 서버가 직접 수집할 수 없다.
// 버튼은 요청만 남기고, 개발자 PC가 10분마다 claim으로 확인해 수집한 뒤 report로 결과를 알린다.
// 상태는 Redis에 둔다(PC가 10분마다 Postgres를 깨우면 Neon 사용량이 크게 늘기 때문).
import "server-only";
import type { CollectRequestState } from "../../didimdol-types";
import { getStore } from "../store";

const KEY = "didimdol:collect-request";
const TTL = 90 * 24 * 3600;
/** 수집 중 표시가 이 시간 넘게 이어지면 PC가 중간에 꺼진 것으로 보고 실패로 바꾼다 */
const STALE_MS = 60 * 60 * 1000;

export async function getRequestState(): Promise<CollectRequestState> {
  const s = await getStore().get<CollectRequestState>(KEY);
  if (s?.status === "running" && s.startedAt && Date.now() - Date.parse(s.startedAt) > STALE_MS) {
    const failed: CollectRequestState = { ...s, status: "failed", finishedAt: new Date().toISOString(), error: "수집 PC 응답 없음(1시간 초과)" };
    await getStore().set(KEY, failed, TTL);
    return failed;
  }
  return s ?? { status: "idle" };
}

/** 버튼: 이미 대기·수집 중이면 그대로 두고, 아니면 새 요청을 남긴다 */
export async function createRequest(): Promise<CollectRequestState> {
  const cur = await getRequestState();
  if (cur.status === "pending" || cur.status === "running") return cur;
  const next: CollectRequestState = { status: "pending", requestedAt: new Date().toISOString(), last: cur.last };
  await getStore().set(KEY, next, TTL);
  return next;
}

/** PC: 대기 중인 요청이 있으면 수집 중으로 바꾸고 true */
export async function claimRequest(): Promise<boolean> {
  const cur = await getRequestState();
  if (cur.status !== "pending") return false;
  await getStore().set(KEY, { ...cur, status: "running", startedAt: new Date().toISOString() }, TTL);
  return true;
}

/** PC: 수집 결과 기록 */
export async function reportRequest(ok: boolean, fetched: number, total: number, error?: string) {
  const cur = await getRequestState();
  const finishedAt = new Date().toISOString();
  const next: CollectRequestState = {
    ...cur,
    status: ok ? "done" : "failed",
    finishedAt,
    error: ok ? undefined : error || "알 수 없는 오류",
    last: { finishedAt, ok, fetched, total },
  };
  await getStore().set(KEY, next, TTL);
  return next;
}
