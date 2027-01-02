# 뉴스 스탠드 서울 자동 수집

웹 서비스의 수집은 Supabase에서 실행한다. GitHub Pages는 웹 화면만 제공한다. 사용자 PC와 무관하게 예약 수집을 실행한다.

## 일정과 장애 처리

- 한국 시간 매일 06:10부터 첫 수집을 시작한다. 매분 실행되는 `newsstand-seoul` 작업은 한국 날짜와 실행 상태를 확인한다. 수집을 매분 반복하지 않는다. 오전 6시 10분 이후 처음 켠 경우 당일 누락분을 다음 분에 시작한다.
- 전체 성공은 당일 재실행하지 않는다. 실패한 경우 07:25 이후이면서 첫 시도에서 60분 이상 지난 시점에 한 번 재시도한다. 이미 성공한 출처는 재사용한다. 완료되지 않은 작업은 4분 후 실패로 처리한다.
- 실행 번호는 매번 무작위로 발급한다. 서버의 예약 실행 기록이 있어야 한 번만 작업을 가져갈 수 있다. 함수는 `ap-northeast-2`에서만 실행되며 요청에서 임의의 수집 주소나 저장 내용을 받지 않는다.
- 식약처의 분류, 날짜, 공개 총건수와 고유 번호 개수가 맞아야 목록을 갱신한다. 원문에서 사라진 공고의 이력은 보존하며 상세 내역은 업체명과 위반 내용을 검증한 뒤 버전으로 추가한다. 상세 보충은 한 번에 최대 8건이다.
- 설치된 텔레그램 알림 작업이 수집 실패와 미처리 상세 건수를 전달한다. DB 자체가 중단되거나 예약 시스템이 멈춘 경우에는 알림도 지연될 수 있다.

## 운영 확인

Supabase SQL Editor에서 아래 조회로 실제 수집 결과를 확인한다. 스케줄러의 성공은 호출 요청이 등록됐다는 의미다. 최종 저장 여부는 수집 결과의 `status`, `result`, 출처별 `last`를 확인한다.

```sql
select started at time zone 'Asia/Seoul' as started_kst, attempt, status,
       finished - started as duration, result
from stand_private.seoul_runs
order by started desc limit 10;
```

- `queued`는 예약 요청 등록, `running`은 함수의 작업 인수, `ok`는 전체 성공이다. `partial`은 일부 장애이며 `result.failed`로 출처를 확인한다.
- `timeout` 또는 `dispatch-error`가 발생하면 Edge Functions의 Invocations, pg_net 응답, pg_cron 실행 기록을 순서대로 확인한다.
- 일시 정지는 `update stand_private.seoul_config set enabled=false;`로 한다. 진행 중 실행의 저장도 거부되므로 작업 종료 후 정지한다. 운영 중에는 별도의 쓰기 수집기를 병행하지 않는다.

## 새 프로젝트에 설치할 때

1. [웹 운영 준비](../web/README.md)에 따라 데이터와 초기 이력을 이관하고 [알림 SQL](../web/alerts.sql)을 설치한다.
2. SQL Editor에서 [seoul.sql](seoul.sql)을 실행한다. 설치만으로 수집을 활성화하지 않는다.
3. Edge Functions에 [index.ts](functions/newsstand-seoul/index.ts)를 `newsstand-seoul`로 배포하고 JWT 검증을 유지한다. 함수가 사용하는 서버 전용 환경 변수는 Supabase가 주입한다. 비밀 키를 SQL, 클라이언트, 저장소, 워크플로에 입력하지 않는다.
4. SQL Editor에서 아래 URL과 **공개용 anon JWT**를 프로젝트에 맞게 바꾼다. 서비스 역할 키를 사용하지 않는다. 이 공개 키만으로 수집이나 저장을 지시할 수 없다.

```sql
select public.stand_seoul_configure('https://PROJECT_REF.supabase.co', 'PUBLIC_ANON_JWT');
```

5. 기존 수집 작업이 멈췄는지 확인한 뒤 `update stand_private.seoul_config set enabled=true;`를 실행한다. 관리자 콘솔의 함수 테스트 버튼은 예약 작업을 생성하지 않는다.
6. 위 조회로 예약 실행과 저장을 확인하고 웹 화면에서 최근 수집 시각과 변경 이력을 대조한다.

현재 배포는 Supabase의 기존 JWT 기반 API 키를 사용한다. [키 전환 안내](https://supabase.com/docs/guides/getting-started/api-keys)를 확인하고 기존 키 종료 전에 호출 인증과 내부 RPC를 함께 전환한다. 저장소 변경은 Supabase에 자동 배포되지 않는다.

## 회귀 테스트

저장소 루트에서 실행한다. 테스트는 가상 DB와 합성 데이터를 사용한다.

```sh
npm ci --prefix web --ignore-scripts
node supabase/test-seoul.mjs
deno test --no-config --allow-env=SB_REGION supabase/collector_test.ts
```
