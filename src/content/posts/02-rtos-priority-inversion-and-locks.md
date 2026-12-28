---
title: "RTOS의 우선순위 역전과 락"
description: "우선순위 상속, 뮤텍스와 스핀락의 차이, 멀티코어 락 경합 및 교착 상태를 정리한다."
date: "2026-12-24"
topic: "operating-systems"
tags: ["RTOS", "Concurrency", "Mutex", "Spinlock", "Deadlock"]
lang: ko
series: RTOS Engineering
seriesOrder: 2
draft: false
---

> 아래 태스크와 동기화 상황은 학습용 예제다.

## Priority Inversion

스케줄러가 우선순위를 비교하는 대상은 실행 가능한 Ready 태스크다. 우선순위가 높아도 뮤텍스를 기다리며 Blocked 상태라면 CPU를 할당받을 수 없다.

Priority Inversion(우선순위 역전)은 낮은 우선순위의 실행 주체가 높은 우선순위의 진행을 지연하는 현상이다. 고전적인 세 태스크 사례를 보자.

- L(Low): 공유 자원의 뮤텍스를 획득한다.
- H(High): 같은 뮤텍스를 요청하지만 L이 소유하고 있어 대기한다.
- M(Medium): 공유 자원과 관계없지만 L보다 우선순위가 높아 L을 선점한다.

```text
L: lock ──┐       [M에게 선점]        ── unlock
H:        └─ request ······ wait ······· acquire
M:                   └───── run ──────┘
```

결과적으로 H는 자신보다 낮은 우선순위인 M의 실행이 끝날 때까지도 기다리게 된다. H의 블로킹 시간이 L의 임계 구역 실행 시간만으로 설명되지 않는 이유다.

## Priority Inheritance (우선순위 상속)

Priority Inheritance(우선순위 상속)를 지원하는 뮤텍스에서는 높은 우선순위 태스크가 대기하면 소유자의 유효 우선순위가 일시적으로 올라갈 수 있다. L이 M보다 먼저 실행되어 락을 해제하면 H가 진행할 기회를 얻는다.

하지만 상속은 교착 상태 자체를 해결하지 않는다. 또한 중첩 락에 대한 상속 전파, 우선순위 복원, 상한 적용 방식은 커널별 구현과 설정에 따라 다르다. 락 소유자가 외부 장치 응답을 기다리는 경우에는 우선순위를 높이는 것만으로 그 기다림이 사라지지 않는다.

## Mutex, Semaphore, Spinlock 비교

| Primitive | 대표 목적 | 주의점 |
| --- | --- | --- |
| Mutex | 자원 상호 배제와 소유권 | 보통 동일한 소유자가 해제하며 ISR에서 사용하기 부적합 |
| Semaphore | 이벤트 알림, 제한된 자원 개수 관리 | 일반적인 세마포어에는 뮤텍스와 동일한 소유권·상속 의미가 없음 |
| Spinlock | 짧은 임계 구역의 상호 배제 | 대기 중 CPU 시간을 쓰므로 긴 작업이나 sleep과 맞지 않음 |

실제 사용 규칙은 RTOS API 계약을 확인해야 한다. 예를 들어 ISR에서 이벤트를 전달할 때는 해당 커널이 ISR에서 사용 가능하다고 명시한 API를 선택해야 한다.

## 두 코어의 순환 대기

멀티코어에서 두 개의 공유 객체 A, B를 보호한다고 가정한다.

```text
Core 0: lock(A) → request(B) → WAIT
                               ↑
Core 1: lock(B) → request(A) → WAIT
```

Core 0은 A를 보유하고 B를 기다리고, Core 1은 B를 보유하고 A를 기다린다. 두 실행 주체가 서로의 락 해제를 기다리는 순환 대기(Circular Wait) 상태다.

스핀락으로 구현되어 있다면 CPU가 계속 실행 중인 것처럼 보이더라도 유효한 작업은 진전되지 않을 수 있다. 블로킹 뮤텍스라면 두 태스크가 대기 상태일 수 있다.

## 락 획득 순서

전역 락 순서 A → B를 정의하고 모든 코드 경로가 그 순서를 따르게 하면 이 예제의 순환 대기를 제거할 수 있다.

```text
공통 획득 순서:  A → B
공통 해제 순서:  B → A
```

## 정리

우선순위 상속은 블로킹을 완화할 수 있지만 교착 상태를 해결하지는 않는다. 락 획득 순서는 순환 대기를 방지하는 한 가지 방법이다.

## 함께 읽기

- [RTOS 스케줄링과 락 장애 분석](/notes/rtos-scheduling-and-lock-debugging/)

## References

- [FreeRTOS — Mutexes](https://www.freertos.org/Documentation/02-Kernel/02-Kernel-features/02-Queues-mutexes-and-semaphores/04-Mutexes)
- [Zephyr — Spinlocks](https://docs.zephyrproject.org/latest/kernel/services/synchronization/spinlocks.html)
- [Zephyr — Mutexes](https://docs.zephyrproject.org/latest/kernel/services/synchronization/mutexes.html)
