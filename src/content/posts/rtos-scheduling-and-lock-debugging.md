---
title: "RTOS 스케줄링과 락 장애 분석"
description: "데드라인 위반과 멀티코어 락 경합에서 관찰할 트레이스 및 재현 조건을 정리한다."
date: "2026-12-29"
topic: "debugging"
tags: ["RTOS","Scheduling","Deadlock","Tracing","Debugging"]
lang: ko
draft: false
---

스케줄링과 동기화 이론을 실제 장애 분석에 연결한다. 아래 태스크, 타이밍과 코어 구성은 학습용 가상 예제다.

## 1. 응답 시간과 데드라인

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

## 2. 스케줄링 트레이스

단순 태스크 진입·종료 로그만으로는 원인을 구분하기 어렵다. 태스크가 활성화되는 순간부터 실제 CPU를 얻고 완료할 때까지를 관찰해야 한다.

| 관찰 이벤트 | 확인할 수 있는 것 |
| --- | --- |
| Release → First run | 활성화 이후 스케줄링 지연 |
| Switch in / Switch out | 순수 실행 시간과 선점 구간 |
| Lock request / acquired | 공유 자원에 의한 블로킹 |
| ISR enter / exit | 인터럽트 간섭 |
| Completion | 전체 응답 시간과 데드라인 만족 여부 |

측정 결과는 평균뿐 아니라 최댓값, 히스토그램, 발생 조건을 함께 기록한다. 단일 타임스탬프의 해상도와 계측 오버헤드도 확인한다.

## 3. 우선순위와 시간 예산 조정

이 예제에서는 데드라인을 기준으로 우선순위를 A > C > B로 재검토하는 방법을 생각할 수 있다. C가 먼저 실행되어 4ms에 끝나고, B도 7ms에 끝나는 계산이 나온다. 그러나 실제 설계에서는 다른 태스크의 데드라인과 락 관계까지 다시 분석해야 한다. 단순히 문제가 발생한 태스크를 높은 우선순위로 바꾸는 것은 충분한 해결책이 아니다.

다른 접근은 긴 작업 분할, IRQ 처리량 제한, 이벤트 기반 대기, 공유 자원 점유 시간 축소이다. 멀티코어에서는 태스크 배치 및 코어 간 통신 비용도 고려해야 한다.

## 4. 두 코어의 순환 대기

멀티코어에서 두 개의 공유 객체 A, B를 보호한다고 가정한다.

```text
Core 0: lock(A) → request(B) → WAIT
                               ↑
Core 1: lock(B) → request(A) → WAIT
```

Core 0은 A를 보유하고 B를 기다리고, Core 1은 B를 보유하고 A를 기다린다. 두 실행 주체가 서로의 락 해제를 기다리는 순환 대기(Circular Wait) 상태다.

스핀락으로 구현되어 있다면 CPU가 계속 실행 중인 것처럼 보이더라도 유효한 작업은 진전되지 않을 수 있다. 블로킹 뮤텍스라면 두 태스크가 대기 상태일 수 있다.

이때 조사 순서는 다음과 같다.

1. 가능한 경우 전체 관련 코어의 PC(Program Counter), 콜스택, 실행 주체 상태를 같은 시점에 가까운 스냅샷으로 확보한다.
2. 각 락의 소유자와 대기자, 획득 순서를 기록한다.
3. 소유자 자체가 다른 락이나 I/O를 기다리는지 추적한다.
4. 실행 주체 → 대기 자원 → 소유자 관계를 그려 순환 여부를 확인한다.
5. 스핀 횟수 증가만으로 판단하지 말고 실제 임계 구역 진입 및 완료 이벤트를 비교한다.

단순히 한 코어가 특정 함수에서 멈춘 것처럼 보인다는 이유로 deadlock이라고 단정해서는 안 된다. Starvation, livelock, 장시간 I/O 대기, 손상된 락 상태도 유사하게 보일 수 있다. 디버거의 halt 자체가 다른 코어의 동작에 영향을 주는 것도 고려한다.

## 5. 락 획득 순서와 회귀 테스트

전역 락 순서 A → B를 정의하고 모든 코드 경로가 그 순서를 따르게 하면 이 예제의 순환 대기를 제거할 수 있다.

```text
공통 획득 순서:  A → B
공통 해제 순서:  B → A
```

임계 구역 안에서는 장시간 통신, 동적 할당, 로깅 같은 잠재적으로 오래 걸리는 동작을 피한다. 사용자 콜백을 락을 잡은 상태에서 호출하는 경우에도 콜백이 다른 락을 획득할 가능성을 검토한다.

회귀 테스트에서는 경합을 의도적으로 만드는 조건, 서로 다른 코어 배치, 중첩 요청, 타임아웃과 오류 경로를 포함한다. 테스트에서 교착 상태가 관찰되지 않았다는 사실만으로 교착 상태가 불가능함을 입증할 수는 없다. 락 순서 불변식과 코드 리뷰가 함께 필요하다.

## 함께 읽기

- [RTOS 스케줄링과 응답 시간 분석](/notes/01-rtos-scheduling-deadline-jitter/)
- [RTOS의 우선순위 역전과 락](/notes/02-rtos-priority-inversion-and-locks/)
- [RTOS 트레이스와 회귀 테스트](/notes/06-debugging-trace-and-regression/)

## 참고 자료

- [FreeRTOS — Task scheduling](https://developer.freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/04-Task-scheduling)
- [Zephyr — Executing Time Functions](https://docs.zephyrproject.org/latest/kernel/timing_functions/index.html)
- [FreeRTOS — Mutexes](https://www.freertos.org/Documentation/02-Kernel/02-Kernel-features/02-Queues-mutexes-and-semaphores/04-Mutexes)
- [Zephyr — Spinlocks](https://docs.zephyrproject.org/latest/kernel/services/synchronization/spinlocks.html)
