// 참가 사무소(건축HUB 심사결과서류) 열·테이블. 조회(query.ts)와 수집(hubResults.ts)이 같이 쓴다. 여러 번 실행해도 안전하다
import "server-only";
import { q } from "../db";

export async function ensureEntrants() {
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS hub_result JSONB`);
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS hub_result_at TIMESTAMPTZ`);
  // 심사평(심사의견 PDF 글자, 2026-12-17). via: text(글자 PDF) / ocr(Vision). hub_ocr_at: 심사의견·의결서 읽기를 마친 때
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS hub_opinion TEXT`);
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS hub_opinion_via TEXT`);
  await q(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS hub_ocr_at TIMESTAMPTZ`);
  await q(`
    CREATE TABLE IF NOT EXISTS competition_entrants (
      competition_id BIGINT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
      akey           TEXT NOT NULL,          -- 이름을 맞춘 값(entrants.ts entrantKey)
      name           TEXT NOT NULL,          -- 의결서에 적힌 사무소 이름
      ord            INT NOT NULL DEFAULT 0, -- 의결서에 나온 순서(대개 순위 순)
      via            TEXT NOT NULL,          -- text(글자 PDF) / ocr(Vision 글자 인식) / manual(직원이 읽음)
      PRIMARY KEY (competition_id, akey)
    )`);
  await q(`CREATE INDEX IF NOT EXISTS competition_entrants_akey ON competition_entrants (akey)`);
}
