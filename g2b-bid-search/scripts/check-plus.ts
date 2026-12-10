// 스코어러 플러스 수집기 시험(DB 안 씀): npx tsx --conditions=react-server scripts/check-plus.ts
import { PlusClient, parseDetail, parseList } from "../lib/server/competitions/plus";

const SAMPLE_LIST = `<li> <a href="/KTF-2"> <div class="cmpt-card box-shadow"> <div class="title">황지정보산업고(한국세무금융고) 공간재구조화 개축 제안공모</div> <div class="tools"> <div class="tool-left"> <div>참가등록중</div> <div class="date">2026. 12. 04. ~ 2026. 12. 10. (16:00)</div> </div></div></div></a></li>
<li> <a href="/npa"> <div class="cmpt-card box-shadow"> <div class="title">남양주 왕숙2 공원문화건축물 설계용역 제안공모 </div> <div class="tools"> <div class="tool-left"> <div class="end-cmpt">공모 종료</div> </div></div></div></a></li><a href="/about">서비스 소개</a>`;
const SAMPLE_DETAIL = `<title>황지정보산업고(한국세무금융고) 공간재구조화 개축 제안공모 - 스코어러 플러스</title>
<table> <caption>개요</caption> <tbody> <tr> <td>사업명</td> <td>황지정보산업고</td> </tr> <tr> <td>발주기관</td> <td>강원특별자치도태백교육지원청</td> </tr> <tr> <td>대지위치</td> <td>강원특별자치도 태백시 문예길 22</td> </tr> <tr> <td>연면적</td> <td>5,055㎡</td> </tr> <tr> <td>용도</td> <td>교육연구시설(학교)</td> </tr> <tr> <td>설계비</td> <td>약 7.9억 원 (787,014,000원)</td> </tr> <tr> <td>공사비</td> <td>약 163.1억 원 (16,310,075,000원)</td> </tr> </tbody> </table>
<table> <caption>일정</caption> <tbody> <tr> <td>공고</td> <td>2026. 12. 04. (금)</td> </tr> <tr> <td>참가 등록</td> <td> 2026. 12. 04. (금) 10:00 <br>~ 2026. 12. 10. (목) 16:00 </td> </tr> <tr> <td>질의 회신</td> <td>2026. 12. 16. (수)</td> </tr> <tr> <td>작품 접수</td> <td>2027. 01. 08. (금) 10:00~15:00</td> </tr> <tr> <td>1차 심사</td> <td>2027. 01. 18. (월)</td> </tr> <tr> <td>2차 심사</td> <td>2027. 01. 20. (수)</td> </tr> <tr> <td>당선작 발표</td> <td>2027. 01. 27. (수)</td> </tr> </tbody> </table>
<div>JURY</div> <div><a><div class="image-box"></div></a> <div class="cmpt-item-title">김소라</div> <div class="cmpt-item-subtitle">건축사사무소 열림</div> </div><div> <div class="cmpt-item-title">윤승현</div> <div class="cmpt-item-subtitle">중앙대학교 건축학과 / 인터커드</div></div> <div>WINNERS AND AWARDS</div>`;

console.log(parseList(SAMPLE_LIST));
console.log(parseDetail(SAMPLE_DETAIL));
async function live() {
  const c = new PlusClient();
  const list = await c.list();
  console.log("목록", list.length, list.slice(0, 3));
  for (const it of list.slice(0, 3)) console.log(it.slug, await c.detail(it.slug));
}
if (process.argv.includes("--live")) void live();
