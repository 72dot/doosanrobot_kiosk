---
description: Next.js Standalone 앱을 Plesk 원격 서버로 자동 컴파일 및 배포(rsync)합니다.
---

1. 터미널의 현재 경로 폴더명(basename)을 추출하여 이를 `[프로덕트폴더]` 변수로 사용합니다.
// turbo
2. `npm run build` 명령어를 실행하여 가장 최신의 프로덕션 빌드를 생성합니다.
3. 빌드가 완료되면 결과물을 원격 서버로 전송합니다. 터미널 명령어를 실행할 때 `[프로덕트폴더]` 부분을 1단계에서 획득한 진짜 프로젝트 폴더명으로 치환해야 합니다.
// turbo
4. `.next/standalone/` 하위 파일들을 원격 서버의 도메인/프로덕트 루트로 전송합니다. (단, 로컬 경로 끝에 `/`를 꼭 붙여서 내용물만 전송되게 합니다.)
`rsync -avz -e "ssh -i ~/.ssh/id_rsa_plesk" .next/standalone/ dot72@3.35.60.123:/var/www/vhosts/72dot.com/app/html/[프로덕트폴더]/`
// turbo
5. `.next/static/` 정적 파일을 전송합니다.
`rsync -avz -e "ssh -i ~/.ssh/id_rsa_plesk" .next/static/ dot72@3.35.60.123:/var/www/vhosts/72dot.com/app/html/[프로덕트폴더]/.next/static/`
// turbo
6. `public/` 에셋 폴더를 전송합니다.
`rsync -avz -e "ssh -i ~/.ssh/id_rsa_plesk" public/ dot72@3.35.60.123:/var/www/vhosts/72dot.com/app/html/[프로덕트폴더]/public/`
7. 모든 rsync 파일 전송 단계가 성공적으로 마무리되면, 사용자에게 **"터미널 1, 2단계를 성공적으로 수행하여 자동 업로드되었습니다. 이제 Plesk 패널에서 Application Startup File을 server.js로 세팅하고 앱 재시작(3, 4단계)을 진행해 주세요."** 라고 요약 안내하며 워크플로우를 완벽히 종결합니다.
