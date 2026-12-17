# 나라장터 입찰·낙찰 조회 (빌드톡 사내용)

업종을 고르거나 공고명·기관명·공고번호로 찾으면 나라장터의 **용역 입찰공고**와 **지난 낙찰 결과**를 보여 주는 웹사이트입니다.
조달청 공공데이터 API 세 가지를 씁니다.

| 화면 | API | 기능 |
|---|---|---|
| 업종 선택 목록 | 업종 및 근거법규서비스 | `getIndstrytyBaseLawrgltInfoList` |
| 진행 중 공고 | 입찰공고정보서비스 | `getBidPblancListInfoServcPPSSrch02` (지역·면허는 `...PrtcptPsblRgn02`, `...LicenseLimit02`) |
| 낙찰 결과 | 낙찰정보서비스 | `getScsbidListSttusServcPPSSrch` |

![낙찰 결과 화면](docs/screenshots/03-awards.png)

## 주요 기능

- **업종 선택**: 업종 API에서 받은 2,916개 업종 중에서만 고릅니다. 업종명·코드 일부로 검색하고(예: "건축사" → 4807, 4808, 4817), 업종분류로 거를 수 있습니다. 최근 고른 업종 5개도 보여 줍니다.
- **자주 쓰는 업종**: 업종을 고른 뒤 **☆ 자주 쓰는 업종에 추가**를 누르면 버튼으로 등록되고, 버튼의 ×로 뺄 수 있습니다(확인창이 뜸). 목록은 서버에 저장돼 사이트를 쓰는 모든 사람이 같은 목록을 봅니다(최대 20개). Vercel에서는 Upstash Redis를 연결해야 오래 유지됩니다.
- **검색 조건**: 업종(선택), 공고명, 입찰공고번호, 상세조건(공고기관·수요기관·추정가격 범위). 업종·공고명·기관명·공고번호 중 하나는 있어야 조회합니다. 모두 API 요청값(`indstrytyCd`, `bidNtceNm`, `ntceInsttNm`, `dminsttNm`, `presmptPrceBgn/End`, 낙찰은 `bidNtceNo`도)으로 보내 나라장터가 거른 결과를 받습니다.
  - 업종 없이 공고명·기관명으로 찾으면 업종 제한이 없는 공고도 나옵니다.
  - 입찰공고번호는 `getBidPblancListInfoServc02`(조회구분 2)로 그 공고의 모든 차수를 한 번에 받습니다(기간·업무구분 상관없음).
- **입찰공고**: 최근 7일·14일·1개월·3개월·6개월 게시 공고. 기본은 마감 전이며 취소되지 않은 것만, **마감·취소 포함**을 켜면 모두 보여 주고 마감된 공고에 "마감" 표시. 공고종류(등록·변경·재공고·취소) 필터. 같은 공고는 최신 차수만 남깁니다. 행을 펼치면 참가가능지역·면허 제한·첨부파일을 불러옵니다.
  - 3개월은 7일 구간 13번, 6개월은 26번 부릅니다(구간마다 저장해 같은 조건은 다시 부르지 않음).
- **낙찰 결과**: 개찰일 기준 1·3·6개월 또는 직접 지정(최대 1년). 요약 카드, 업체별 집계(사업자번호 기준), 업체를 누르면 그 업체 낙찰만 보기. 행을 펼치면 공고기관·계약방법·추정가격을 불러옵니다.
- 공통: 검색, 열 정렬, 수요기관 지역 필터(기관명으로 판단), 엑셀 내려받기, 오늘 API 호출 수 표시, 휴대폰 화면 대응.
- 주소에 `?code=4817&name=관제탑&tab=awards` 처럼 조건이 붙어서, 링크를 공유하면 같은 조건·탭으로 열립니다.

## 지자체 수의계약 (`/contracts`)

서울(본청·사업소·25개 구), 성남, 수원, 안동, 문경의 수의계약을 DB(Postgres)에 쌓아 조회한다.

- 출처
  - **조달청 공공데이터개방표준서비스 계약정보 API** (`getDataSetOpnStdCntrctInfo`): 하루치 전국 계약을 받아 기관명으로 다섯 지자체의 수의계약만 고른다.
    - 조회 기간은 실제로 **하루만** 된다(2일 이상이면 오류 07).
    - 응답이 느려서 하루에 약 25~30초 걸린다. 페이지는 4개씩 동시에 받는다.
    - 나라장터를 거친 계약만 담겨, 소액 1인 견적이 빠질 수 있다.
  - **안동시·성남시 홈페이지** (같은 계약정보공개 시스템, `ajaxOptionalList.do`): 1인 견적까지 전부.
    - 성남시(`contract.seongnam.go.kr`)는 화면이 주는 보안 토큰(`CMIOS_CSRF_TOKEN`)을 `X-CSRF-TOKEN` 헤더로 같이 보내야 한다.
    - 2026년 10월 성남시 비교: 홈페이지 323건 중 142건(대부분 2천만 원 이하 1인 견적)이 API에 없었다.
    - API의 같은 계약(사업자번호·금액이 같고 계약일이 31일 안쪽, 같은 날이 우선)은 `dup_of`로 묶어 한 번만 센다.
  - 문경시 홈페이지는 해외 서버 접속을 웹방화벽이 막아 API만 쓴다.
- 갱신: Vercel 예약 실행이 매주 월요일 03:10(`/api/cron/contracts-weekly`: 최근 7일 + 안동 14일)과 04:10(`/api/cron/contracts-weekly-2`: 그 전 7일 + 성남 14일)에 돈다(한국시간, 실제 실행은 그 시각 안팎).
- 백필(최근 2년): 관리용 주소를 날짜마다 부른다(`Authorization: Bearer CRON_SECRET`).
  - `POST /api/admin/contracts/setup`: 테이블 만들기
  - `POST /api/admin/contracts/collect` 본문 `{"source":"g2b","day":"YYYYMMDD"}` 또는 `{"source":"andong"|"seongnam","from":"YYYYMMDD","to":"YYYYMMDD"}`
  - `GET /api/admin/contracts/status`: 수집한 날짜 수, 남은 날짜, 지자체별 건수, 최근 실행 기록
- 수집한 자료는 DB(Postgres)에만 저장한다(구글 시트로는 내보내지 않음).
  - 조달청 API는 하루 약 7회 호출이라 개발계정(하루 1,000회)으로 하루 약 140일치씩, 2년은 6일쯤 걸린다.
- 담당자·업체 연락처, 대표자 이름, 업체 주소는 저장하지 않는다.

## 디딤돌 R&D 선정기업 (`/didimdol`)

NTIS 국가R&D 과제검색 오픈API에서 내역사업명에 "디딤돌"이 들어간 과제를 DB(Postgres, 수의계약과 같은 DB)에 모아 보여 준다.

- NTIS 오픈API는 **신청할 때 등록한 IP에서만** 받아 준다. Vercel 서버는 IP가 고정되지 않아 "접근 허용 IP가 아닙니다"로 막히므로, 수집은 등록한 개발자 PC에서 한다.
- **[수집] 버튼**: 개발자 비밀번호(`DEV_PASSWORD`)로 로그인하면 화면에 보인다. 버튼은 요청만 Redis에 남긴다(PC가 Postgres를 자주 깨우지 않게).
  - 개발자 PC의 Windows 작업 스케줄러("BuildTalk Didimdol Collect Poll")가 10분마다 `scripts/didimdol-poll.vbs`로 `npm run collect:didimdol:poll`을 실행한다.
  - 요청이 있으면 `POST /api/admin/didimdol/claim` → NTIS 수집 → `POST /api/admin/didimdol/report`. 화면은 15초마다 상태를 다시 읽는다.
  - PC가 꺼져 있으면 요청은 대기했다가 PC를 켜면 처리된다. 수집 중으로 1시간이 넘으면 실패로 바뀐다.
  - 기록: 요청이 있을 때만 `.cache/didimdol-poll.log`에 남는다.
- 바로 수집: `npm run collect:didimdol` (PC의 `.env.local`에 `NTIS_AUTH_KEY`, `DATABASE_URL`, poll 모드는 `CRON_SECRET`도 필요).
- 이미 받은 과제는 갱신만 되므로 여러 번 수집해도 중복되지 않는다.

### 사례 조사용 내보내기 (`scripts/research-export.ts`)

빌드톡 사례 조사 에이전트(case-research)가 쓰는 CSV를 만든다. 사이트 화면과는 상관없다.

- `npm run research:didimdol -- --out <파일.csv>`: DB의 디딤돌 선정 과제 전체 (`DATABASE_URL` 필요)
- `npm run research:ntis -- --q "층간소음" --from 2020 --out <파일.csv>`: NTIS 국가R&D 과제 전체(모든 부처·사업)를 검색어로 끝까지 받음 (`NTIS_AUTH_KEY` 필요, NTIS에 등록한 PC에서만 됨). `--max`로 최대 건수(기본 3000)
- 허용 항목(14개)만 담고, 인증키·DB 주소는 출력하지 않는다.

## 건축 설계공모 (`/competitions`)

공공 건축 설계공모의 공모 정보·일정·심사위원·당선작을 DB(Postgres, 같은 DB)에 모아 보여 준다.

- 출처 (2026-12-08 스코어러 공모 약 600건의 원문 링크로 역추적: 나라장터 31%, 세움터 15%, 건축HUB 7%, 서울 프로젝트서울·경기교육청 등 기관 사이트 10% 미만, 링크 없음 21%)
  - **세움터(건축행정시스템) "공공건축 설계공모"**: 공공기관이 설계공모를 등록하는 국가 등록처. 2019년부터 약 5,900건으로 가장 많다. 공개 API가 없어 화면이 부르는 목록 요청을 그대로 보낸다.
    - `POST https://www.eais.go.kr/awp/AWPAIA01R02` (JSON). 화면이 붙이는 머리글 `UntClsfCd: 1000`이 없으면 400으로 막힌다.
    - 보안장비가 쿠키 없는 첫 요청에 307(같은 주소)과 `TMOSHCooKie` 쿠키를 준다. Node fetch는 리다이렉트를 따라갈 때 쿠키를 안 붙여 307이 끝없이 반복되므로("fetch failed"), 리다이렉트를 직접 따라가며 쿠키를 붙인다(2026-12-08 개발자 PC에서 확인, 5,857건 수신).
    - 진행상태(`pssrpProgStatNm`) 4가지(`progRegist` 참가등록중, `progReceipt` 작품접수중, `finJudgeUnregist` 결과 미등록, `finJudgeRegist` 결과 등록)를 한 번씩, `currentPage=0, countPerPage=20000`으로 전부 받는다(하루 5번 요청).
    - 목록에 공고 정보·일정·심사위원 이름·당선 업체·발주기관 공고 원문 주소가 다 있다. 코드값(공모방식·기관유형·주용도)은 `AWPAIA01R01?code=PB001/PB003/PB012` 표를 코드에 옮겨 두었다.
    - 심사위원은 이름만 있다. 건축HUB에 같은 이름이 한 명뿐이면 그 사람 번호로 묶고, 아니면 이름으로 만든 번호(`e…`)를 쓴다(동명이인 구분 불가).
    - 공고별 주소가 없어 링크는 발주기관 공고 원문, 없으면 세움터 목록 화면으로 건다.
  - **건축HUB(국토교통부 건축서비스산업 정보체계) "건축 설계공모 공고 및 결과"**: 공개 API가 없어 화면이 쓰는 요청을 그대로 보낸다(로그인 없이 열리는 정보만, 요청 사이 0.5초).
    - 목록(진행중 전체·완료 결과 미등록·완료 결과 등록 탭)은 HTML에서 공고번호·차수·진행단계만 읽는다.
    - 상세는 JSON 요청: 공고 정보(`idx-drm-designPbpInfo.do`), 일정(`idx-dpr-selectDesignPbpSchdlList.do`), 심사위원(`idx-jdp-designPbpJdgInfo.do`), 당선작(`idx-dpr-designPbpPrwinPdtList.do`). 화면의 `_csrf` 값을 `X-CSRF-TOKEN` 헤더로, `X-Requested-With`를 같이 보내야 한다.
    - 심사위원은 건축HUB 고유번호(`judge_no`)로 묶어 "심사 이력"(이 DB 안의 심사 공모 수)을 센다.
    - 공동응모 사무소(2026-12-16): 당선작 목록에는 대표 업체만 있고, 입상작 상세(`idx-dpr-designPbpPrwinPdtDtlList.do {prwinSn}`)의 `copertnPtcpBzentyList`(예: "주식회사 품은건축사사무소(이승철)")에 공동참여 사무소가 있다. 괄호 안 건축사 이름은 버리고 대표 업체 뒤에 ", "로 붙여 저장한다(건축가 집계가 나눠 센다). 표본 입상작 89개 중 42개가 공동응모였다.
    - 심사결과서류(2026-12-16): `POST /portal/dps/rec/select-srng-rslt-and-rec-info.do`가 심사방식 의결서·심사위원별 심사의견·투표결과·심사결과(의결서)·검토의견 파일 목록을 주고, 파일은 `POST /cmm/fms/fileDown2.do {"srvrFileNm"}`로 받는다(로그인 불필요). 결과 등록 공모 248건 중 247건에 있다. 목록은 `competitions.hub_result`, 상세 화면에서 원문 PDF를 `/api/competitions/hub-file?id=&kind=`로 연다.
    - 참가 사무소(미입상 포함): 의결서가 글자 있는 PDF면 수집 때 읽고(`entrants.ts`), 스캔본(약 80%)은 직원이 화면으로 읽어 `data/hub-entrants.json`(`"공고번호|차수": {title, names}`)에 적는다. 수집 때 그 파일을 `competition_entrants`에 입힌다(2026-12-17부터 스캔본도 Vision OCR로 읽음, 아래).
    - 심사평·OCR(2026-12-17): 매일 07:00 KST `cron/hub-opinions-daily`가 심사의견 PDF를 글자로 `competitions.hub_opinion`에 저장한다(앞 12쪽). 스캔본과 스캔본 의결서는 환경 변수 `GOOGLE_VISION_KEY`(Cloud Vision API 키)가 있을 때만 `ocr.ts`로 읽고(`hub_opinion_via`='ocr', 참가 사무소 via 'ocr'), 무료 사용량을 넘지 않게 달마다 `OCR_MONTHLY_PAGES`(기본 3,000, 2026-12-17 대표 승인)쪽까지만 쓴다(`ocr_usage`). 몰아서: 관리 주소 본문 `"hubOpinionsSec": 220`.
  - **나라장터 공고**: 낙찰방법이 설계공모(일반·제안)이거나 공고명에 "설계공모"·"제안공모"가 들어간 공고(업종 제한과 무관)
    - 건축HUB "입찰정보"(나라장터 공고 중 건축 업종): 최근 90일
    - 조달청 입찰공고 API(`getBidPblancListInfoServcPPSSrch02`, 용역 전체, `DATA_GO_KR_KEY`): 최근 14일. 공고명 "설계"·"공모"로 받아 낙찰방법으로 거른다(7일 구간마다 4~6회). 건축HUB 입찰정보는 건축 업종만 보여 주고, "○○ 건립 설계용역"처럼 공고명에 "공모"가 없는 설계공모도 많다.
  - 담당 공무원 이름·연락처·아이디, 심사위원 사진·경력은 저장하지 않는다.
- 중복: 같은 공모가 여러 출처에 있으면 **건축HUB > 세움터 > 나라장터** 순으로 하나만 보인다(`dup_of`). 공모명에서 흔한 낱말을 뺀 열쇠의 앞 8글자가 겹치고 공고일이 60일 안쪽이면 같은 공모로 본다. 나라장터 재공고(같은 기관·같은 이름)는 최신 것만 남긴다.
- 갱신: Vercel 예약 실행이 매일 07:00(한국시간, `/api/cron/competitions-daily`, 건축가 협회 정보 `/api/cron/architects-daily`도 같은 시각)에 돈다. 세움터 전체 → 건축HUB(새 공모·진행단계가 바뀐 공모·3일 지난 진행중 공모의 상세) → 나라장터 → 중복 정리 순. 건축HUB 상세는 240초 중 45초를 남기고 멈추고 나머지는 다음 날 이어서 받는다. 한 출처가 막혀도 나머지는 계속 받는다.
- 처음 채우기: `npm run collect:competitions` (이 PC에서 전체 목록, 나라장터 1년치. `.env.local`의 `DATABASE_URL`, `DATA_GO_KR_KEY` 필요) 또는 `POST /api/admin/competitions/collect`를 결과의 `remaining`이 0이 될 때까지 부른다(`Authorization: Bearer CRON_SECRET`).
- 받아지는지만 확인: `npm run check:competitions` (DB에 쓰지 않음, 세움터 건수와 나라장터 API 최근 14일 건수 출력)
- 한계: 기관 홈페이지에만 올린 공모(서울 프로젝트서울, 경기도교육청·서울교육청 설계공모 사이트, LH 등)와 민간 공모는 아직 없다. 화면 구조가 바뀌면 수집이 멈추므로 수집 기록(`competition_collect_runs`)의 `ok`와 `summary`(출처별 건수·오류)를 본다.

## API 제약과 대응

- 입찰·낙찰 조회 기간은 **달력 날짜로 최대 7일**(넘으면 오류 07). 화면이 기간을 7일 구간으로 나눠 차례로 부르고 "2/5 구간 조회 중"처럼 진행 상황을 보여 줍니다.
- 개발계정은 **API마다 하루 1,000회**. 그래서 결과를 서버에 저장해 같은 조건은 다시 부르지 않습니다.
  - 입찰공고: 오늘이 들어간 구간 1시간, 지난 구간 12시간
  - 낙찰: 오늘이 들어간 구간 1시간, 최근 2주 12시간(늦게 등록되는 결과 반영), 그 이전 30일
  - 업종 목록: 하루 1회 갱신. 실패하면 저장된 목록 → `data/industries-seed.json`(2026-11-24 수집) 순으로 씁니다.
  - 지역·면허·공고 정보는 행을 펼칠 때만 부릅니다.
- `numOfRows`는 999(넘기면 API가 10건만 줌). 연결이 끊기면 1·2·4초 간격으로 다시 시도합니다.
- 낙찰 API는 구간마다 겹치는 결과와 실제 개찰일이 기간 밖인 결과를 섞어 줍니다. 중복을 없애고 기간 밖은 빼며, 뺀 건수를 화면에 적습니다.
- 낙찰 API에는 공고기관·계약방법·추정가격이 없습니다. 목록 전체에 붙이면 건마다 입찰공고 API를 1회씩 더 불러야 해서, 행을 펼칠 때만 불러옵니다.

## 로컬 실행

```bash
npm install
cp .env.example .env.local   # DATA_GO_KR_KEY 에 공공데이터포털 일반 인증키를 넣는다
npm run dev                  # http://localhost:3000
```

- 로컬에서는 API 응답이 `.cache/` 폴더에 저장됩니다. **캐시 지우기**: `rm -rf .cache`
- **업종 목록 수동 갱신**: 브라우저나 curl로 `/api/industries?refresh=1` 을 엽니다.
- 회사·클라우드 프록시 뒤에서 실행할 때는 Node의 fetch가 프록시를 쓰도록 `NODE_USE_ENV_PROXY=1 npm run dev` 로 실행합니다.
- 초기 업종 데이터 다시 만들기: `node scripts/make-seed.mjs <업종 API 원본 JSON> <수집일>`
- 자주 쓰는 업종의 처음 목록은 `config/favorites.ts` 에 있습니다. 화면에서 한 번이라도 바꾸면 저장소의 목록을 씁니다.

## 환경 변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `DATA_GO_KR_KEY` | 예 | 공공데이터포털 일반 인증키(세 API 공통). 서버에서만 읽고 화면·응답·로그에 나오지 않습니다 |
| `SITE_PASSWORD` | 배포 시 권장 | 넣으면 비밀번호를 아는 사람만 들어올 수 있습니다. 바꾸면 기존 로그인이 모두 풀립니다 |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | 배포 시 권장 | Upstash Redis(Vercel Storage) 연결 정보. 연결하면 Vercel에 자동으로 들어갑니다. `UPSTASH_REDIS_REST_URL/TOKEN` 이름도 받습니다 |
| `DATABASE_URL` (또는 `POSTGRES_URL`) | 수의계약 기능에 필요 | Vercel Storage에서 Neon을 연결하면 자동으로 들어감 |
| `CRON_SECRET` | 수의계약 기능에 필요 | 예약 실행·관리용 주소를 여는 비밀값. Vercel 예약 실행이 이 값을 자동으로 보냄 |
| `DEV_PASSWORD` | 선택 | 개발자 전용 비밀번호. 이 비밀번호로 로그인하면 디딤돌 [수집] 버튼이 보인다 |
| `NTIS_AUTH_KEY` | 수집 PC에 필요 | NTIS 오픈API 인증키. 등록한 IP(개발자 PC)에서만 동작 |
| `DAILY_LIMIT` | 아니오 | 화면에 보여 줄 일일 한도(기본 1000). 운영계정으로 바꾸면 고칩니다 |
| `CACHE_DIR` | 아니오 | Redis가 없을 때 파일 캐시 위치 |

## Vercel 배포 (무료 Hobby)

1. Vercel에 GitHub 계정으로 로그인 → **Add New → Project** → 이 저장소를 Import
2. **Root Directory** 를 `g2b-bid-search` 로 지정 (Framework는 Next.js로 자동 인식)
3. **Environment Variables** 에 `DATA_GO_KR_KEY`, `SITE_PASSWORD` 를 넣고 Deploy
4. 배포 후 프로젝트의 **Storage → Upstash (Redis) → Create** 로 무료 데이터베이스를 만들어 이 프로젝트에 연결하고 **Redeploy**
   - 연결하지 않아도 동작은 하지만, 서버 인스턴스가 바뀔 때마다 캐시가 사라져 API 호출이 늘어납니다.
5. 서버 지역은 `vercel.json` 에서 서울(`icn1`)로 지정했습니다. 공공데이터포털이 해외 IP를 막는 경우를 피하기 위해서입니다.

> 참고: Vercel 기본 배포 브랜치는 `main` 입니다. 다른 브랜치에 있는 코드는 `main` 에 합치거나, Vercel의 Settings → Git → Production Branch 를 바꿔야 운영 주소에 반영됩니다.

## 폴더 구조

```
app/            화면(page.tsx, login) 과 서버 API(app/api/*)
components/     화면 구성 요소 (업종 선택, 진행 중 공고, 낙찰 결과, 표 공통)
lib/            날짜·지역·업종 검색 등 공용 함수
lib/server/     공공데이터 API 호출, 캐시, 업종 목록 (서버 전용)
proxy.ts        사내용 비밀번호 확인
data/           업종 초기 데이터
config/         자주 쓰는 업종 처음 목록
docs/screenshots 화면 캡처
```

## 출처

조달청 나라장터 공공데이터 API (공공데이터포털). 나라장터 상세 페이지는 로그인이 필요해 링크만 겁니다.
