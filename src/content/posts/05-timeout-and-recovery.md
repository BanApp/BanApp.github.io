---
title: "응답이 오지 않는 장치는 어떻게 처리해야 할까: Timeout과 Recovery"
description: "임베디드 통신 드라이버에서 무한 대기와 재시도 폭주를 피하고 시간 예산 기반 오류 복구를 설계하는 방법."
date: "2026-12-24"
topic: "embedded"
tags: ["RTOS", "Driver", "Timeout", "State Machine", "I2C"]
lang: ko
series: RTOS Engineering
seriesOrder: 5
draft: false
---

> 본문의 장치와 타이밍, 상태 머신은 실무에서 접할 수 있는 유형을 설명하는 가상의 예제입니다. 모든 API 이름과 수치는 예시이며 실제 하드웨어 드라이버 코드를 재현하지 않습니다.

## 정상 경로만으로는 충분하지 않다

많은 임베디드 주변 장치는 제어 요청에 대한 완료 상태나 인터럽트를 제공한다. 센서나 메모리와의 I2C 통신도 이런 예다.

정상적인 경우에는 아래의 연속 동작이 잘 작동한다.

```text
Submit request → Wait for completion → Consume result
```

하지만 완료 신호가 유실되거나, 장치가 응답하지 않거나, 드라이버가 오류 상태를 잘못 해석하면 대기 시간이 무한히 늘어날 수 있다. 특히 해당 태스크가 다른 작업의 완료를 위해 필요한 자원을 쥔 상태라면 문제가 전체 시스템으로 확산될 수 있다.

## 가상 장애: 다시 시도하면 되지 않을까?

가상의 서비스가 12ms 이내에 결과 또는 오류를 반환해야 한다고 가정한다. 개별 요청 타임아웃을 5ms로 두고 최대 세 번 시도한다면, 통신 대기만 최악의 경우 15ms가 된다. 여기에 복구 작업과 스케줄링 지연을 더하면 서비스 요구사항을 만족하지 못한다.

여기서는 개별 타임아웃과 전체 데드라인을 구분해야 한다.

- **Per-attempt timeout:** 한 번의 요청이 완료되기를 기다리는 최대 시간
- **End-to-end deadline:** 요청이 시작된 시점부터 최종 성공/실패를 전달해야 하는 시간 제약
- **Retry budget:** 실패를 반복할 때 사용할 수 있는 최대 시도 횟수와 시간 예산

스케줄러가 제공하는 타이머의 해상도, 인터럽트 처리 지연도 시간 예산에 포함해야 한다. timeout이 지나자마자 해당 태스크가 항상 즉시 실행된다는 보장은 없다.

## Monotonic clock으로 시간 예산을 관리하기

경과 시간은 시간대 변경이나 벽시계 보정의 영향을 받는 시계보다 적절한 단조 증가형 시계를 사용해 계산한다. Zephyr의 uptime은 이런 목적에 참고할 수 있는 공개 사례다.

다음은 아이디어를 설명하는 의사코드다. 실제 RTOS나 장치 API가 아니다.

```text
deadline = monotonic_now() + total_budget

for each allowed_attempt:
    remaining = deadline - monotonic_now()
    if remaining <= completion_reserve:
        return TIME_BUDGET_EXHAUSTED

    wait_limit = min(attempt_limit,
                     remaining - completion_reserve)

    result = wait_for_result(wait_limit)

    if result == SUCCESS:
        return SUCCESS

    if result is not retryable:
        return FAILURE

    if not recovery_possible_with_remaining_budget():
        return TIME_BUDGET_EXHAUSTED

    perform_bounded_recovery()

return RETRY_LIMIT_REACHED
```

이 코드는 시간 예산 재계산을 설명할 뿐, 데드라인 준수를 입증하지 않는다. 실제 구현에서는 남은 시간으로 실행 가능한지 여부를 WCET 및 응답시간 분석으로 확인하고, 타이머 wraparound와 정수 표현 범위도 처리해야 한다. recovery와 오류 반환 자체의 상한도 정해야 한다.

## 재시도와 복구는 다르다

요청을 다시 제출하는 동작과 장치 또는 통신 상태를 복구하는 동작은 목적이 다르다.

```text
IDLE → REQUEST → WAIT → COMPLETE
                   │
                   └─ TIMEOUT → CHECK STATE → RETRY?
                                      │            │
                                      │            └→ REQUEST
                                      └─ NOT RECOVERABLE → ERROR
```

타임아웃은 이전 요청이 실제로 실행되지 않았음을 증명하지 않는다. 완료 신호만 늦게 도착할 수도 있다. 쓰기처럼 부작용이 있는 작업을 무조건 재시도하면 중복 수행이 발생할 수 있다. 장치의 명령 의미, 응답의 식별자, 중복 처리 가능성을 검토해야 한다.

I2C와 같은 버스는 하드웨어 지원 및 드라이버에 따라 별도의 복구 메커니즘을 제공할 수 있다. 실제 복구 선택은 장치 데이터시트, 버스 토폴로지, 드라이버 계약을 따르고 복구 중 다른 태스크의 요청도 고려한다.

## 테스트 매트릭스

| 가상 주입 조건 | 확인할 결과 |
| --- | --- |
| 정상 응답 | 오류 복구에 들어가지 않는가 |
| 응답 없음 | 유한한 시간 안에 오류를 반환하는가 |
| 늦게 도착한 응답 | 이전 요청 결과를 다음 요청과 혼동하지 않는가 |
| 반복 실패 | 재시도와 복구가 예산을 초과하지 않는가 |
| 복구 후 성공 | 일관된 상태에서 새 요청을 처리하는가 |
| 동시 요청 | 소유권과 큐 상태가 유지되는가 |

각 조건에서 상태 전이, 시도 횟수, 소요 시간, 오류 원인을 기록하고 정상 시나리오에 미치는 영향도 비교한다.

## 정리

좋은 드라이버는 정상적으로 통신하는 드라이버만을 의미하지 않는다. **언제 기다림을 끝낼지, 어떤 입력을 신뢰할지, 어느 상태로 돌아갈지**가 정의된 드라이버가 안정적인 시스템의 기반이 된다.

## References

- [Zephyr — Time Utilities](https://docs.zephyrproject.org/latest/kernel/timeutil.html)
- [Zephyr — I2C Bus](https://docs.zephyrproject.org/latest/hardware/peripherals/i2c.html)
