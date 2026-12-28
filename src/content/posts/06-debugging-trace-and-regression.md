---
title: "RTOS 트레이스와 회귀 테스트"
description: "간헐적 장애의 실패 조건을 정의하고, 스케줄링 트레이스와 재현 테스트로 원인 후보를 좁힌다."
date: "2026-12-24"
topic: "debugging"
tags: ["RTOS", "Tracing", "Debugging", "Validation", "Test Automation"]
lang: ko
series: RTOS Engineering
seriesOrder: 6
draft: false
---

> 아래 트레이스는 분석 연습용 가상 데이터다.

## 실패 조건 정의

임베디드 시스템의 간헐적 오류는 항상 같은 함수에서 재현되지 않는다. 부하, 작업 도착 순서, 인터럽트, 캐시 상태 등 많은 요소가 동시에 변하기 때문이다.

먼저 장애가 발생했다고 판단할 조건을 정의한다. 예를 들어 시스템이 응답하지 않을 때는 다음 정보를 확인한다.

- 응답 경로의 어느 단계까지 완료되었는가?
- CPU가 실행 중인가, 태스크가 Blocked 상태인가?
- 최초 실패가 데이터 오류인지, 시간 제약 위반인지?
- 특정 입력 순서나 부하 조건에서 발생 빈도가 증가하는가?

## Lock 대기와 데드라인 위반 트레이스

아래의 시간은 모두 임의 단위이며 측정 데이터가 아니다. 요청 ID 42를 처리하는 Worker와 공유 자원 X를 보유한 Background 태스크가 있다.

| t | 주체 | 이벤트 |
| ---: | --- | --- |
| 0 | Background | LOCK_ACQUIRED X |
| 1 | Worker | REQUEST id=42 |
| 2 | Worker | LOCK_REQUEST X |
| 3 | Background | CONTEXT_OUT |
| 8 | Background | CONTEXT_IN |
| 10 | Monitor | DEADLINE_MISS id=42 |
| 12 | Background | LOCK_RELEASED X |
| 13 | Worker | LOCK_ACQUIRED X |

표에서 직접 확인할 수 있는 것은 Worker가 자원을 요청한 후 데드라인 위반이 발생했고, 락 해제는 그 이후였다는 점이다. 반면 Background가 왜 선점되었는지, 해당 선점이 전체 문제의 원인인지, 다른 대기가 있었는지는 아직 알 수 없다.

여기서 다음 가설을 세울 수 있다.

| 가설 | 추가 증거 |
| --- | --- |
| 공유 자원 점유가 길었다 | Lock acquire/release 구간과 실행 시간 |
| Background가 다른 태스크에 의해 선점되었다 | 스케줄러 switch 이벤트와 우선순위 |
| IRQ 처리가 길었다 | ISR 진입/종료 이벤트 |
| 시간이 잘못 측정되었다 | 타이머 종류, 시간축 동기화, 오버플로 |

가설은 확인 가능한 관측값과 연결되어야 한다. 시간적으로 앞선 사건을 무조건 원인이라고 단정해서는 안 된다.

## 로그, 트레이스, 디버거

텍스트 로그는 상태와 오류의 의미를 설명하는 데 유용하다. 커널 트레이스는 어떤 실행 주체가 어느 시점에 실행됐는지 비교하기에 유용하다. 디버거를 사용하면 특정 시점의 레지스터, PC, 콜스택, 메모리 상태를 볼 수 있다.

그러나 상세 출력은 실행 타이밍을 바꿀 수 있다. 로그를 늘렸더니 장애가 사라지는 상황도 생길 수 있으므로, 디버깅 빌드와 실제 타이밍을 비교하고 필요한 이벤트만 골라 수집한다. 버퍼가 가득 차 이벤트를 유실했다면 해당 공백을 명시해야 한다.

멀티코어 트레이스에서는 동일한 시간 기준을 사용하거나 코어별 시간축의 오차를 평가해야 한다. 한 코어의 시각을 다른 코어의 시각과 그대로 정렬하는 것은 잘못된 결론을 만들 수 있다.

## 재현 조건과 회귀 검증

특정 수정 후 증상이 사라졌다면, 다음 단계는 최초 장애 조건을 다시 만들고 수정 전후의 관측값을 비교하는 것이다. 여기서 성공 기준을 설계한다.

```text
Failure condition
      ↓
Minimal reproduction
      ↓
Hypothesis + observable evidence
      ↓
One controlled change
      ↓
Regression test
      ↓
Document assumptions & limitations
```

예를 들어 위 시나리오에서 임계 구역 축소를 검토했다면, 성공 기준은 단순히 '멈추지 않았다'가 아니라 자원 점유 시간과 Worker 응답 시간이 정의된 예산 안에 들어오는지다.

테스트 조건에는 정상 부하, 높은 경합, 경계 타이밍, 오류 응답, 동시 실행을 포함한다. 반복 실행 시 실행 조건, 바이너리 버전, 테스트 설정, 시행 횟수, 실패 횟수를 기록한다. 자동화는 재현 가능한 자극을 만들고 수치를 비교하는 데 도움을 주지만, 제한된 테스트가 모든 가능한 실행 순서를 탐색했다는 뜻은 아니다.

## 정리

수정 전후에 동일한 입력과 부하로 테스트하고, 기능 결과와 응답 시간을 함께 비교한다. 재현 조건, 관찰한 트레이스, 원인 가설, 회귀 결과를 기록해 두면 이후 비슷한 문제를 조사할 때 활용할 수 있다.

## References

- [Zephyr — Executing Time Functions](https://docs.zephyrproject.org/latest/kernel/timing_functions/index.html)
- [Zephyr — Tracing](https://docs.zephyrproject.org/latest/services/tracing/index.html)
