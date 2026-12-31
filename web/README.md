# 화장품 뉴스 스탠드 웹

기존 Mac·Windows 로컬 앱과 별도로 배포하는 브라우저용 화면입니다. GitHub Pages는 정적 화면과 공개용 프로젝트 연결 정보만 제공합니다. 로그인과 자료 조회에는 이 앱 전용 Supabase 프로젝트가 필요합니다. 로컬 앱과 기존 검수본은 이 로그인으로 잠기지 않습니다.

| 등급 | 뉴스 및 공지 | 행정처분 전체·변경 이력 | 가입 승인·등급 관리 |
|---|---|---|---|
| admin | 조회 | 조회 | 승인, 등급 변경, 차단 |
| operator | 조회 | 조회 | 불가 |
| monitor | 조회 | 불가 | 불가 |
| 비로그인, 승인 대기, 차단 | 불가 | 불가 | 불가 |

- Google 계정으로 로그인합니다. 기존 회원은 이전에 인증한 이메일과 같은 Google 계정을 선택합니다. 인증을 마친 계정만 승인 목록에 나타납니다. 관리자는 신규 신청자의 이메일을 확인한 후 등급을 선택합니다. 승인 전 기본 상태는 대기입니다.
- 관리자는 자신의 권한을 바꿀 수 없습니다. 등급이 바뀌면 데이터베이스는 다음 요청부터 새 권한을 확인합니다. 열린 화면은 1분마다, 그리고 화면으로 돌아올 때 다시 확인합니다. 이전에 이미 내려받은 자료는 회수되지 않습니다.
- 승인·변경 일시, 처리자와 대상 계정 ID, 이전·새 등급은 비공개 decisions 테이블에 남습니다. 로그인 토큰은 메모리에만 보관하므로 새로고침이나 탭 종료 후에는 다시 로그인해야 합니다.
- 전체 이력은 공식 공고와 과거 자료를 통합해 표시합니다. 업체명과 처분일이 겹치면 대조 후보로 묶고 원본을 따로 열어 봅니다. 공고일과 처분일을 구분하고, 변경 이력의 연도는 앱에서 변경을 확인한 날짜 기준입니다. 연도·분류·키워드 칩으로 필터링할 수 있습니다.

## 운영 준비

1. 빈 Supabase 프로젝트에서 SQL Editor로 [schema.sql](schema.sql)과 [writer.sql](writer.sql)을 순서대로 한 번 실행합니다. 다른 앱과 프로젝트를 공유하면 안 됩니다. 인증된 계정 목록이 이 앱의 가입 요청 목록입니다.
2. Authentication의 Site URL과 Redirect URL에 실제 Pages 주소 전체를 등록합니다. 기본 주소는 `https://marcellojung.github.io/cosmetics-newsstand/`입니다. [Google OAuth 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)에서 웹 클라이언트를 만들고 원본에 Pages의 도메인, 리디렉션 URI에 전용 Supabase의 `/auth/v1/callback` 주소를 등록합니다. 클라이언트 ID와 보안 비밀은 Supabase의 Google 제공자 설정에만 저장합니다. 이메일을 요구하고 nonce 검사를 유지합니다.
3. 프로젝트 URL과 `sb_publishable_`로 시작하는 공개용 키를 GitHub Actions 변수 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`로 등록합니다. 비밀 키는 빌드 변수로 쓰지 않습니다.
4. 저장소 Settings → Pages에서 GitHub Actions를 선택합니다. [사이트 배포](../.github/workflows/site.yml)는 Node 24와 Python 3.14 환경에서 웹 빌드 및 검증 후 `dist/site`만 배포합니다. 기존 dist 전체나 검수용 HTML은 배포하지 않습니다.
5. 소유자가 웹에서 이메일 인증을 마치면 SQL Editor에서 본인의 인증된 이메일로 `select stand_private.bootstrap('소유자 이메일');`을 한 번 실행합니다. 첫 가입자에게 자동으로 권한을 부여하지 않습니다. 웹의 승인 상태 확인을 누릅니다.
6. 로컬의 신뢰할 수 있는 환경에서 기존 자료를 먼저 검사합니다. Python에 shared/requirements.txt와 openpyxl이 필요합니다.

```sh
python3 web/sync.py --seed "/path/to/archive.json" --xlsx "/path/to/archive.xlsx"
```

이 단계는 건수만 확인합니다. 로컬에서 독립적인 난수 토큰 두 개를 각각 32바이트 이상으로 생성합니다. 토큰 문자열의 UTF-8 바이트를 SHA-256으로 해시한 소문자 16진수 값만 SQL Editor에서 등록합니다. 원문과 해시 모두 저장소에 커밋하지 않습니다.

```sql
insert into stand_private.writers(purpose,digest)
values ('seed','초기 이관용 해시'),('daily','자동 수집용 해시');
```

초기 이관은 공개 연결 변수 두 개와 환경 변수 `STAND_WRITER_TOKEN`에 담은 초기 이관용 토큰으로 실행합니다. 위 명령에 `--upload`를 추가합니다. 기존 데이터가 있으면 덮어쓰지 않습니다. 공고 시트 중 주요 10개 열과 원본 위치만 사용합니다. 이관 성공 시 초기 토큰은 즉시 무효화됩니다.

7. 자동 수집용 토큰만 저장소 Actions **Secret** `STAND_WRITER_TOKEN`에 등록하고 [자동 수집](../.github/workflows/daily.yml)을 수동 실행해 결과를 확인합니다. 이 토큰은 뉴스와 공식 공고만 읽고 갱신할 수 있습니다. 과거 공고와 변경 이벤트를 누락한 요청은 거부됩니다. 원본 보관 이력과 회원 관리에는 접근할 수 없습니다. 저장소 쓰기 권한과 워크플로 변경을 제한하세요. 한국 시간 06시 10분과 07시 25분에 실행하며, 두 번째는 수집기가 실패·누락 여부를 검사합니다. 실행 지연이 가능합니다. GitHub의 [예약 실행 조건](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)과 마지막 정상 수집 시각을 확인하세요.

## 로컬 검증

```sh
python3 web/tests/test_sync.py
cd web
npm ci --ignore-scripts
npm test
npm run build
```

빌드는 실제 공개용 연결 변수를 사용합니다. 권한 테스트는 PGlite 임시 PostgreSQL에서 인증 사용자와 UID 함수를 대체해 실행합니다. 화면 테스트는 가상 계정과 샘플 자료를 사용합니다. 배포 전 실제 인증 이메일, 세 등급 및 미승인 계정의 API 응답, 휴대폰의 로그인과 필터 동작도 별도로 확인합니다.

## 텔레그램 개인 알림

1. 기존 스키마와 수집 설정 설치 후 Supabase SQL Editor에서 [alerts.sql](alerts.sql)을 한 번 실행합니다. 전용 프로젝트의 http, pg_cron, Vault를 사용합니다.
2. 최초 관리자가 [가입 승인·등급 관리](https://marcellojung.github.io/cosmetics-newsstand/#approvals)에서 **텔레그램 알림**을 열고 BotFather의 전용 봇 토큰을 입력합니다. 봇 토큰은 Supabase Vault에 저장되며 화면으로 다시 내려받지 않습니다. 토큰은 채팅, Git 저장소, SQL 편집기나 워크플로에 붙여넣지 마세요.
3. **봇 연결 → 텔레그램에서 봇 열기 → 시작**을 선택합니다. 본인만 사용할 수 있도록 10분 동안 유효한 연결 링크를 공유하지 마세요. 웹훅이나 다른 프로그램이 메시지를 가져가는 봇은 사용할 수 없습니다.
4. 약 1분 후 개인 채팅에서 연결 메시지를 확인합니다. 알림 중지를 누르면 채팅 연결이 해제되고, 토큰은 재연결을 위해 보관됩니다. 폐기할 때는 BotFather에서 토큰을 취소합니다.

매분 승인 대기 중인 인증 계정을 확인합니다. 신청자 이메일은 전송하지 않습니다. 첫 관리자 권한이 유지되는 동안만 발송합니다. 수집 실패는 GitHub Actions가 별도 작업에서 실행 번호와 실패한 출처 코드만 DB에 등록합니다. 등록된 알림은 한 번에 하나씩 처리합니다. 같은 실행의 같은 시도는 중복 등록되지 않습니다. 재실행은 별도 시도로 구분합니다. 24시간 지난 수집 실패 알림은 보내지 않습니다. 전송 오류 시 간격을 늘려 재시도합니다. 응답이 유실되면 메시지가 중복될 수 있습니다.

워크플로가 시작되지 않거나 취소된 경우, 수집 전용 토큰이 유효하지 않거나 DB 연결이 계속 실패한 경우에는 알림이 누락될 수 있습니다. [실행 기록](https://github.com/marcellojung/cosmetics-newsstand/actions/workflows/daily.yml)에서 확인할 수 있습니다.
