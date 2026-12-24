---
title: "Watchdog을 Feed하는 것과 시스템이 살아 있다는 것은 다르다"
description: "Alive, Deadline, Logical Supervision을 통해 RTOS 헬스 모니터링의 설계와 디버깅 포인트를 살펴본다."
date: "2026-12-24"
topic: "embedded"
tags: ["RTOS", "Watchdog", "Functional Safety", "System Debugging"]
lang: ko
series: RTOS Engineering
seriesOrder: 4
draft: false
---

> 아래 사례와 상태 전이는 교육용으로 새롭게 구성한 모델입니다. 실제 시스템의 안전 요구사항, 타이밍 또는 오류 복구 전략이 아닙니다.

## Watchdog의 목적

Watchdog은 시스템이 기대한 대로 진행하지 못할 때 정해진 오류 대응을 수행하도록 돕는 장치 또는 감시 메커니즘이다. 일정 시간 동안 적절한 갱신이 없으면 하드웨어 watchdog은 설정된 동작을 수행할 수 있다. 시스템에 따라 리셋, 인터럽트 또는 다른 안전 대응이 고려된다.

그러나 주기적으로 갱신 함수가 실행된다는 것만으로 시스템 전체가 정상이라고 판단할 수는 없다. 주기적인 감시 태스크가 살아 있는 동안 정작 중요한 처리 태스크가 멈출 수 있기 때문이다.

## 가상 장애: 감시 태스크는 살아 있지만 작업은 멈췄다

```text
Time ------>

Monitor:  tick   tick   tick   tick   tick
Worker A: done   done   done   done   done
Worker B: done   done   ----   ----   ----
```

Worker B는 진행하지 않지만 Monitor는 정상 주기로 실행되고 있다. Monitor가 자신의 실행 여부만으로 시스템 상태를 결정하면 Worker B의 고장을 놓칠 수 있다.

감시 태스크와 감시 대상은 명확히 구분해야 한다.

## Alive, Deadline, Logical Supervision

AUTOSAR Classic Platform의 공개 Watchdog Manager 규격을 참고하면 세 종류의 감시 관점을 구분할 수 있다. 이러한 개념은 특정 상용 플랫폼에 한정하지 않고 일반적인 실시간 시스템의 상태 관찰에도 유용하다.

| 관계 | 질문 | 가상 예시 |
| --- | --- | --- |
| Alive | 예상 기간 내 작업이 요구된 횟수만큼 진행했는가? | 주기 작업이 누락되거나 과도하게 호출됨 |
| Deadline | 특정 단계 사이 시간이 허용 범위인가? | 요청 이후 완료가 늦거나 누락됨 |
| Logical | 허용된 제어 흐름으로 움직였는가? | 초기화 없이 처리 단계가 실행됨 |

정상 완료 횟수만 세더라도 작업의 순서가 잘못됐는지는 모를 수 있다. 반대로 순서만 맞아도 정해진 시간 안에 작업이 끝났는지는 별도의 확인이 필요하다.

예를 들어 가상의 데이터 처리 흐름을 다음처럼 표현할 수 있다.

```text
IDLE → START → PROCESS → COMPLETE → IDLE
                    └──→ ERROR
```

기대되는 전이, 완료 타이밍, 반복 횟수를 각각 정의하는 것이 출발점이다. 정상/오류 판정과 그 이후의 실제 대응은 해당 제품의 안전 요구사항과 검증 절차에 따라야 한다.

## 부팅 직후와 정상 동작은 같은 조건이 아닐 수 있다

부팅 과정에는 초기화, 클록 안정화, 장치 준비, 서비스 시작 등 정상 동작과 다른 시간적 특성이 나타날 수 있다. 감시 요구사항을 설계할 때 시작 단계, 정상 운영, 승인된 저전력 상태를 구분하고 각 단계의 책임과 조건을 명확하게 정의할 필요가 있다.

특히 다음 관찰점을 구분하자.

- 시스템 진행 상태를 판정하는 소프트웨어 감시가 실행 가능한가?
- 실제 감시 대상이 완료 checkpoint까지 도달하는가?
- 감시 이벤트의 타임스탬프가 일관되고 유효한가?
- 오류 보고와 하드웨어 watchdog 동작의 인과관계를 확인할 수 있는가?

이 구분 없이 재부팅 증상만 분석하거나 감시 제한 시간을 일괄 늘리면 최초 원인을 파악하기 어려워진다.

## 반복 리셋을 분석하는 방법

리셋은 근본 원인이 아니라 최종 증상일 수 있다. 가능한 경우 플랫폼에서 지원하는 reset cause를 확인하고, 리셋 전에 마지막으로 관찰한 정상 상태와 첫 비정상 상태를 비교한다.

```text
정상 진행 → 일부 작업 지연 → 감시 조건 위반 → 오류 대응
            ^ 원인 후보       ^ 최초 검출       ^ 결과
```

Watchdog 오류가 있다고 해서 watchdog 자체가 불량이라고 단정할 수 없다. 스케줄링 지연, 교착 상태, 통신 응답 지연, 전원 이상 등도 원인 후보가 된다. CPU 내부 기록만으로 판단할 수 없는 경우 공개 보드 등의 검증 환경에서 외부 계측과 시간을 맞춰 보는 방법도 있다.

## 검증 관점

승인된 독립 시험 환경에서 정상 완료, 처리 누락, 응답 지연, 순서 위반을 각각 주입하고 감시 상태와 요구된 오류 대응을 검증한다. 타이밍의 경계 조건과 감시 태스크 자신의 오작동에 대한 대책도 검토한다. 실제 안전 시스템의 감시 정책 변경은 반드시 공식 안전 분석과 변경 승인, 회귀 검증을 거쳐야 한다.

## 정리

Watchdog은 '아직 CPU가 움직이는가'보다 **시스템이 기대한 시간과 순서로 의미 있는 작업을 완료하고 있는가**라는 질문에서 출발해야 한다. Alive, Deadline, Logical이라는 서로 다른 관점을 유지하면 증상에 끌려가지 않고 결함의 최초 발생 지점을 추적할 수 있다.

## References

- [AUTOSAR Classic Platform R24-11 — Specification of Watchdog Manager](https://www.autosar.org/fileadmin/standards/R24-11/CP/AUTOSAR_CP_SWS_WatchdogManager.pdf)
- [Zephyr — Task Watchdog Sample](https://docs.zephyrproject.org/latest/samples/subsys/task_wdt/README.html)
