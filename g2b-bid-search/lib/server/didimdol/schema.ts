// 디딤돌 R&D 선정기업 DB 테이블. 여러 번 실행해도 안전하다(IF NOT EXISTS).
import "server-only";
import { q } from "../db";

export async function ensureSchema() {
  await q(`
    CREATE TABLE IF NOT EXISTS didimdol_projects (
      id                BIGSERIAL PRIMARY KEY,
      project_number    TEXT NOT NULL,          -- NTIS 과제고유번호
      title             TEXT NOT NULL,          -- 과제명(국문)
      company           TEXT,                   -- 과제수행기관명(선정기업)
      manager           TEXT,                   -- 연구책임자
      budget_project    TEXT,                    -- 사업명(프로그램명). 예: 창업성장기술개발
      bigproject_title  TEXT,                    -- 내역사업명 원문(공고 제목 그대로라 연도·차수마다 문구가 다름)
      track             TEXT,                    -- (쓰지 않음) 예전 첫걸음/기타 구분. 구분이 부정확해 2026-11-30 화면·수집에서 뺌
      ministry          TEXT,                    -- 사업부처명
      manage_agency     TEXT,                    -- 전문기관(TIPA 등)
      project_year      INT,                      -- 기준년도
      period_start      DATE,
      period_end        DATE,
      government_funds  BIGINT,                   -- 정부투자연구비(당해연도)
      total_funds       BIGINT,                   -- 총연구비(당해연도)
      teaser            TEXT,                     -- 연구목표 요약(약 250자)
      fetched_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (project_number)
    )`);
  await q(`CREATE INDEX IF NOT EXISTS didimdol_year ON didimdol_projects (project_year DESC)`);
  await q(`CREATE INDEX IF NOT EXISTS didimdol_company ON didimdol_projects (company)`);
  await q(`
    CREATE TABLE IF NOT EXISTS didimdol_collect_runs (
      id          BIGSERIAL PRIMARY KEY,
      kind        TEXT NOT NULL,            -- monthly / manual
      started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      finished_at TIMESTAMPTZ,
      ok          BOOLEAN,
      total_hits  INT,
      summary     JSONB
    )`);
}
