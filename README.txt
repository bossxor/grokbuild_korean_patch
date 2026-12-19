Cursor 한글 패치
================

Windows에서 ZIP을 받았다면 먼저 폴더 전체를 압축 해제하고 Cursor를 종료하세요.
이 README.txt가 있는 폴더에서 다음 파일을 실행합니다. 두 폴더의 위치는 그대로 두세요.
  한국어 적용: 01_한글패치\apply_korean_patch.bat
  영어로 복원: 01_한글패치\restore_english_original.bat

이 패치가 하는 일
----------------
1. Grok Build 언어를 한국어로 바꿉니다.
   설치본의 molten\dist\renderer\i18n-locales\ko.json 이 이미 영어 목록 전체를 덮습니다.
2. VS Code 한글 언어팩(MS-CEINTL.vscode-language-pack-ko 1.148)을
   %USERPROFILE%\.cursor\extensions 에 넣고, .cursor\argv.json 의 locale 을 ko 로 둡니다.
   편집기, 메뉴, 설정, 터미널, Git 문구가 이 경로로 바뀝니다.
Cursor 3.35.11 기준 워크벤치 문장 14602개 중 13152개가 한글로 바뀌고, 1450개는 영어 그대로입니다. Glass 화면 문장은 사전에 들어 있습니다. Git, PID, JSON처럼 쉬운 말은 영어로 둡니다.
3. 언어팩에 없는 워크벤치 문장은 resources\app\out\nls.messages.json 에 직접 넣습니다.
   추가 번역은 02_유지보수\i18n\cursor-ko.json 의 byEnglish 에 영어 문장 그대로 적습니다.
   {0} 같은 자리표시자와 $(아이콘) 은 영어와 똑같이 남겨야 합니다.
4. 언어팩에 없는 내장 확장만 package.nls.ko.json 을 만듭니다.
5. 상단에 현재 플랜, 사용률, 초기화 시각을 항상 표시합니다.
   되돌리면 이 표시도 사라집니다.

Cursor 업데이트 뒤에 영어가 돌아오면 apply 를 한 번 더 실행합니다.
적용 기록은 02_유지보수\backup\state.json 입니다.

다른 설치 경로:
  node 02_유지보수\patch.js apply --root "D:\Apps\cursor"

확인:
  node 02_유지보수\patch.js report
  node 02_유지보수\patch.js self-check
