---
title: "RTOS 스케줄링과 응답 시간 분석"
description: "태스크의 주기, 실행 시간, 데드라인, 지터를 구분하고 고정 우선순위 스케줄링 사례를 계산한다."
date: "2026-12-24"
topic: "operating-systems"
tags: ["RTOS", "Scheduling", "WCET", "Real-Time"]
lang: ko
series: RTOS Engineering
seriesOrder: 1
draft: false
---

> 예제의 태스크와 타이밍은 설명용 가정이며 실제 측정값이 아니다.

## 주기, 데드라인, 실행 시간, 응답 시간

RTOS(Real-Time Operating System)를 사용할 때는 평균 처리 속도보다 각 태스크가 데드라인 안에 완료되는지 확인해야 한다. 스케줄링을 분석할 때 사용하는 네 가지 시간은 다음과 같다.

| 기호 | 의미 |
| --- | --- |
| T | 태스크가 활성화되는 주기(Period) |
| D | 활성화 후 완료해야 하는 시간 제약(Deadline) |
| C | 태스크 자체의 실행 시간 예산(최악 실행 시간의 상한을 가정) |
| R | 활성화부터 완료까지 걸리는 응답 시간(Response Time) |

C는 실제로 CPU에서 실행된 시간이고, R에는 선점, 락 대기, 인터럽트 간섭 등도 포함된다. 측정에서 관찰된 최댓값만으로 WCET(Worst-Case Execution Time)가 입증되지는 않는다.

기본적인 선점형 고정 우선순위 스케줄러는 실행 가능한 태스크 중 우선순위가 높은 것을 먼저 실행한다. FreeRTOS도 기본 설정에서는 이러한 정책을 사용하지만, 모든 RTOS가 동일한 정책이나 우선순위 표현을 사용하는 것은 아니다.

## 데드라인 위반 계산 예제

단일 코어에서 다음 세 태스크가 동시에 활성화된다고 가정하자. 시간 단위는 ms이며, 우선순위는 A > B > C이다.

| 태스크 | C | T | D | 우선순위 |
| --- | ---: | ---: | ---: | --- |
| A | 1 | 5 | 5 | 높음 |
| B | 2 | 10 | 10 | 중간 |
| C | 3 | 20 | 5 | 낮음 |

CPU 사용률은 1/5 + 2/10 + 3/20 = 55%이다. 하지만 C의 데드라인은 주기보다 짧다.

```text
시간 (ms)  0     1         3         5     6     7
CPU        |  A  |    B    |    C    |  A  |  C  |
                                     ^
                               C의 데드라인
```

C는 총 3ms만 실행하면 되지만, 0ms에 활성화된 뒤 7ms에 완료된다. 실행 시간은 3ms, 응답 시간은 7ms이다. C의 데드라인은 5ms이므로 전체 CPU 사용률에 여유가 있어도 실패한다.

고정 우선순위 응답 시간 분석(Response-Time Analysis)의 단순 모델로도 동일한 결과를 확인할 수 있다.

```text
R_i = C_i + B_i + Σ ceil(R_i / T_h) × C_h
                 h ∈ hp(i)
```

여기서 B는 하위 우선순위 태스크에 의한 최대 블로킹 시간, hp(i)는 i보다 우선순위가 높은 태스크 집합이다. C의 경우 B=0으로 놓으면 반복 계산값은 3 → 6 → 7 → 7ms가 된다.

이 모델은 독립적인 주기 태스크, 단일 코어, 고정 우선순위 선점, 릴리스 지터와 스케줄링 오버헤드가 없다는 가정이다. 실제 시스템에 그대로 적용하려면 ISR, 공유 자원, 릴리스 지터 등 추가 간섭을 반영해야 한다. 또한 D가 T보다 긴 경우나 자기 중첩이 가능한 시스템은 더 일반적인 분석이 필요하다.

## 우선순위와 시간 예산 조정

같은 가정에서 우선순위를 A > C > B로 바꾸면 C의 완료 시점은 4ms, B의 완료 시점은 7ms가 된다. 우선순위에 따라 응답 시간이 달라질 수 있음을 보여준다. 다른 태스크의 제약도 함께 고려해야 한다.

마지막으로 지터(Jitter)는 주기적으로 발생해야 하는 이벤트의 타이밍 변동이다. 릴리스 지터, 시작 지터, 완료 지터는 서로 다르므로 측정 기준을 먼저 정의해야 한다. 타이밍 요구사항은 단순히 '몇 ms 주기'가 아니라 '언제까지 어떤 결과가 유효해야 하는가'로 표현하는 편이 명확하다.

## 정리

사용률 55%인 예제에서도 C의 응답 시간은 7ms로 데드라인 5ms를 초과했다. 우선순위를 조정할 때는 태스크별 응답 시간, 블로킹, ISR의 영향을 다시 계산해야 한다.

## 함께 읽기

- [RTOS 스케줄링과 락 장애 분석](/notes/rtos-scheduling-and-lock-debugging/)

## References

- [FreeRTOS — Task scheduling](https://developer.freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/04-Task-scheduling)
- [Zephyr — Executing Time Functions](https://docs.zephyrproject.org/latest/kernel/timing_functions/index.html)
