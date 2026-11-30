@echo off
rem 디딤돌 [수집] 버튼 요청 확인 (Windows 작업 스케줄러가 10분마다 didimdol-poll.vbs로 창 없이 실행)
rem 요청이 있을 때만 수집하고, 그때만 .cache\didimdol-poll.log 에 기록이 남는다.
cd /d "%~dp0.."
if not exist .cache mkdir .cache
call npm run -s collect:didimdol:poll >> .cache\didimdol-poll.log 2>&1
