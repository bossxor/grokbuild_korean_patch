Cursor 한글 패치
================

Cursor를 종료한 뒤 01_한글패치\apply_korean_patch.bat 을 실행합니다(관리자 권한 창이 뜨면 "예").
되돌릴 때는 restore_english_original.bat 을 실행합니다.
한 곳에서 다 하려면 01_한글패치\korean_patch_menu.bat 을 실행합니다.
  1 적용 / 2 복원 / 3 상태 확인 / 4 업데이트 후 자동 재적용 켜기 / 5 끄기
  (4는 로그온 30초 뒤 Cursor 업데이트로 패치가 풀렸는지 확인해 다시 적용하는 예약 작업 CursorKoPatchAuto 를 만듭니다.)

이 패치가 하는 일
----------------
1. Grok Build 언어를 한국어로 바꿉니다.
   설치본의 molten\dist\renderer\i18n-locales\ko.json 이 이미 영어 목록 전체를 덮습니다.
2. VS Code 한글 언어팩(MS-CEINTL.vscode-language-pack-ko 1.148)을
   %USERPROFILE%\.cursor\extensions 에 넣고, .cursor\argv.json 의 locale 을 ko 로 둡니다.
   편집기, 메뉴, 설정, 터미널, Git 문구가 이 경로로 바뀝니다.
Cursor 3.35.11 기준 워크벤치 문장 14602개 중 13213개(언어팩 11448 + 사전 1352 + 동일문장 413)가 처리되고, 1389개는 영어 그대로입니다. Glass 화면 문장은 사전에 들어 있습니다. Git, PID, JSON처럼 쉬운 말은 영어로 둡니다.
3. 언어팩에 없는 워크벤치 문장은 resources\app\out\nls.messages.json 에 직접 넣습니다.
   추가 번역은 02_유지보수\i18n\cursor-ko.json 의 byEnglish 에 영어 문장 그대로 적습니다.
   {0} 같은 자리표시자와 $(아이콘) 은 영어와 똑같이 남겨야 합니다.
4. 언어팩에 없는 내장 확장만 package.nls.ko.json 을 만듭니다.
5. 상단 타이틀바 우측에 플랜, 커서 모델/그외 모델의 남은 한도(%)와 초기화까지 남은 시간을 색상 알약으로 표시합니다.
   - 남은 한도가 30% 이하면 주황, 10% 이하면 빨강, 그 외는 초록입니다.
   - 알약에 마우스를 올리면 남은 한도, 사용량(% / $), 초기화 시각 툴팁이 보입니다.
   - 클릭 시 즉시 새로고침, 우클릭 시 설정 메뉴(남은%/사용% 전환, 모델·플랜 알약 숨기기, 한도 10% 임박 알림)가 열립니다.
   - 창 너비가 좁아지면 이름과 초기화 시간을 자동으로 줄입니다.
   - 패치 적용 전 임시 파일(*.usage-check.js)로 node --check 구문 검증을 거쳐 오류 시 원본을 유지합니다.
   - 업데이트로 치환 위치를 못 찾으면 경고만 출력하고 한글 패치는 정상 적용합니다.
   되돌리면 이 표시도 사라집니다.

Cursor 업데이트 뒤에 영어가 돌아오면 apply 를 한 번 더 실행합니다.
적용 기록은 02_유지보수\backup\state.json 입니다.

이미 패치한 PC를 새 버전으로 올릴 때
------------------------------------
처음 패치할 때 쓴 폴더에 새 파일을 덮어쓰고(git 이면 git pull) 거기서 apply 를 실행합니다.
02_유지보수\backup 에는 그 PC의 영어 원본이 있으니 지우거나 다른 PC의 것으로 바꾸지 마세요.
맞는 백업이 없으면 아무것도 바꾸지 않고 멈춥니다. 그때는 Cursor 를 같은 위치에 다시 설치하고
이 폴더의 02_유지보수\backup 을 지운 뒤 실행합니다.

다른 설치 경로:
  node 02_유지보수\patch.js apply --root "D:\Apps\cursor"

확인:
  node 02_유지보수\patch.js report
  node 02_유지보수\patch.js self-check
