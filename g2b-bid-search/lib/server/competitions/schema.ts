// 건축 설계공모 DB 테이블. 여러 번 실행해도 안전하다(IF NOT EXISTS).
import "server-only";
import { q } from "../db";

export async function ensureSchema() {
  await q(`
    CREATE TABLE IF NOT EXISTS competitions (
      id             BIGSERIAL PRIMARY KEY,
      source         TEXT NOT NULL,          -- hub(건축HUB 설계공모) / eais(세움터 공공건축 설계공모) / seoul(프로젝트 서울) / g2b(나라장터 공고)
      pbp_no         TEXT NOT NULL,          -- 건축HUB 공고번호(D…), 세움터 공고 일련번호, 나라장터 공고번호(R…)
      cycl           TEXT NOT NULL DEFAULT '1', -- 건축HUB 차수 / 나라장터 공고차수
      title          TEXT NOT NULL,
      method         TEXT,                   -- 공모방식: 일반/제안/2단계 …
      usage          TEXT,                   -- 건축물 주용도
      scale_m2       NUMERIC,                -- 건축물 규모(㎡)
      arch_act       TEXT,                   -- 건축행위: 신축/증축/개축 …
      org_name       TEXT,                   -- 발주기관
      org_type       TEXT,                   -- 기관유형
      dept           TEXT,                   -- 소속/부서 (담당자 이름·연락처는 저장하지 않음)
      location       TEXT,
      sido           TEXT,                   -- 위치의 시도(검색용)
      total_cost     BIGINT,                 -- 총 사업비
      construct_cost BIGINT,                 -- 예정공사비 (나라장터 행은 추정가격)
      design_fee     BIGINT,                 -- 예정설계비
      notice_at      TEXT,                   -- 공고일시 YYYY-MM-DD HH:MI
      notice_date    DATE,                   -- 공고일(정렬·기간 검색용)
      reg_end        TEXT,                   -- 참가등록 마감
      submit_end     TEXT,                   -- 공모안 제출 마감 (나라장터 행은 입찰 마감일)
      review_date    DATE,                   -- 심사일
      announce_date  TEXT,                   -- 당선작 발표
      status         TEXT NOT NULL,          -- ongoing / done
      step           TEXT,                   -- 건축HUB 진행단계 코드
      has_result     BOOLEAN NOT NULL DEFAULT false,
      purpose        TEXT,                   -- 설계공모 목적·주안점
      schedule       JSONB,                  -- [{name, date}]
      intl           BOOLEAN,
      repbp          BOOLEAN,
      dup_of         BIGINT,                 -- 다른 출처에 같은 공모가 있으면 그 행 id (화면에서 제외). 우선순위 건축HUB > 세움터 > 나라장터
      detail_at      TIMESTAMPTZ,            -- 상세(공고정보·일정·심사위원) 받은 시각
      winners_at     TIMESTAMPTZ,            -- 당선작 받은 시각
      fetched_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (source, pbp_no, cycl)
    )`);
  // 나중에 더한 열 (이미 만든 테이블에도 붙인다)
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS link_url TEXT`); // 발주기관 공고 원문(세움터가 주는 기관 게시물 주소)
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS files JSONB`); // 나라장터 공고 첨부파일 [{name, url}] (심사위원 명단 읽기용)
  // 세움터: 첨부 pdf에서 읽은 심사위원 소속·예비 [{name, org, reserve}]. 세움터 목록을 다시 넣을 때마다 명단을 새로 쓰므로 여기 따로 둔다
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS doc_jurors JSONB`);
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS docs_at TIMESTAMPTZ`); // 첨부를 읽은 시각
  // 세움터 공고 상세: {jurors:[{name, org, pos}], prizes:[{award, company, work}]} (심사위원 소속·2등 이하 입상작, 2026-12-14)
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS eais_detail JSONB`);
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS eais_detail_at TIMESTAMPTZ`);
  // 그 밖의 공고 정보 {regStart, regWay, submitWay, qualify, siteArea} (세움터 목록·공고문에서 읽음, 2026-12-14)
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS extra JSONB`);
  await q(`CREATE INDEX IF NOT EXISTS competitions_notice ON competitions (notice_date DESC)`);
  await q(`CREATE INDEX IF NOT EXISTS competitions_status ON competitions (status, notice_date DESC)`);
  await q(`
    CREATE TABLE IF NOT EXISTS competition_jurors (
      competition_id BIGINT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
      judge_no       TEXT NOT NULL,          -- 건축HUB 심사위원 고유번호(공모가 달라도 같은 사람이면 같음)
      name           TEXT NOT NULL,
      org            TEXT,                   -- 소속
      position       TEXT,                   -- 직위
      reserve        BOOLEAN NOT NULL DEFAULT false, -- 예비 심사위원
      fields         TEXT[],                 -- 전문분야(용도) 최대 3개
      ord            INT NOT NULL DEFAULT 0,
      PRIMARY KEY (competition_id, judge_no)
    )`);
  await q(`CREATE INDEX IF NOT EXISTS competition_jurors_judge ON competition_jurors (judge_no)`);
  await q(`CREATE INDEX IF NOT EXISTS competition_jurors_name ON competition_jurors (name)`);
  await q(`
    CREATE TABLE IF NOT EXISTS competition_winners (
      competition_id BIGINT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
      rank_sn        INT NOT NULL,           -- 1, 2, 3 … (건축HUB 당선작 일련번호)
      award          TEXT,                   -- 1등 당선작 / 2등 입상작 …
      company        TEXT,                   -- 대표업체
      designer       TEXT,                   -- 대표설계자
      is_winner      BOOLEAN NOT NULL DEFAULT false,
      description    TEXT,                   -- 작품 설명
      PRIMARY KEY (competition_id, rank_sn)
    )`);
  await q(`CREATE INDEX IF NOT EXISTS competition_winners_company ON competition_winners (company)`);
  await q(`
    CREATE TABLE IF NOT EXISTS competition_collect_runs (
      id          BIGSERIAL PRIMARY KEY,
      kind        TEXT NOT NULL,            -- daily / manual / local
      started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      finished_at TIMESTAMPTZ,
      ok          BOOLEAN,
      summary     JSONB
    )`);
}
