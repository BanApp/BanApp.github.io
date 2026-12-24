---
title: "높은 우선순위의 태스크가 멈추는 이유: Priority Inversion과 Lock"
description: "뮤텍스, 우선순위 상속, 스핀락, 멀티코어 교착 상태를 타임라인으로 이해하는 RTOS 디버깅 노트."
date: "2026-12-24"
topic: "embedded"
tags: ["RTOS", "Concurrency", "Mutex", "Spinlock", "Debugging"]
lang: ko
series: RTOS Engineering
seriesOrder: 2
draft: false
---

> 모든 등장 태스크와 장애 시나리오는 설명을 위해 구성한 가상의 예제입니다. 실제 제품의 소프트웨어 구조나 장애 기록이 아닙니다.

## 우선순위가 높다고 항상 빨리 실행되는 것은 아니다

스케줄러는 높은 우선순위의 *Ready* 태스크를 선택한다. 높은 우선순위의 태스크가 공유 자원을 기다리며 Blocked 상태라면 실행할 수 없다. 여기서 스케줄링 문제와 동기화 문제를 구분하는 것이 중요하다.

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

## Priority Inheritance는 무엇을 해결하는가

Priority Inheritance(우선순위 상속)를 지원하는 뮤텍스에서는 높은 우선순위 태스크가 대기하면 소유자의 유효 우선순위가 일시적으로 올라갈 수 있다. L이 M보다 먼저 실행되어 락을 해제하면 H가 진행할 기회를 얻는다.

하지만 상속은 교착 상태 자체를 해결하지 않는다. 또한 중첩 락에 대한 상속 전파, 우선순위 복원, 상한 적용 방식은 커널별 구현과 설정에 따라 다르다. 락 소유자가 외부 장치 응답을 기다리는 경우에는 우선순위를 높이는 것만으로 그 기다림이 사라지지 않는다.

## Mutex, Semaphore, Spinlock을 구분해야 하는 이유

| Primitive | 대표 목적 | 주의점 |
| --- | --- | --- |
| Mutex | 자원 상호 배제와 소유권 | 보통 동일한 소유자가 해제하며 ISR에서 사용하기 부적합 |
| Semaphore | 이벤트 알림, 제한된 자원 개수 관리 | 일반적인 세마포어에는 뮤텍스와 동일한 소유권·상속 의미가 없음 |
| Spinlock | 짧은 임계 구역의 상호 배제 | 대기 중 CPU 시간을 쓰므로 긴 작업이나 sleep과 맞지 않음 |

실제 사용 규칙은 RTOS API 계약을 확인해야 한다. 예를 들어 ISR에서 이벤트를 전달할 때는 해당 커널이 ISR에서 사용 가능하다고 명시한 API를 선택해야 한다.

## 가상 장애: 두 코어가 각각 살아 있는데 진행하지 않는다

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

## 재발을 막는 설계

전역 락 순서 A → B를 정의하고 모든 코드 경로가 그 순서를 따르게 하면 이 예제의 순환 대기를 제거할 수 있다.

```text
공통 획득 순서:  A → B
공통 해제 순서:  B → A
```

임계 구역 안에서는 장시간 통신, 동적 할당, 로깅 같은 잠재적으로 오래 걸리는 동작을 피한다. 사용자 콜백을 락을 잡은 상태에서 호출하는 경우에도 콜백이 다른 락을 획득할 가능성을 검토한다.

회귀 테스트에서는 경합을 의도적으로 만드는 조건, 서로 다른 코어 배치, 중첩 요청, 타임아웃과 오류 경로를 포함한다. 테스트에서 교착 상태가 관찰되지 않았다는 사실만으로 교착 상태가 불가능함을 입증할 수는 없다. 락 순서 불변식과 코드 리뷰가 함께 필요하다.

## 정리

RTOS에서 동기화 문제는 단순히 '높은 우선순위'나 '빠른 락'으로 해결되지 않는다. **누가 자원을 소유하고, 누가 기다리며, 어떤 경로로 해제되는가**를 추적하는 것이 핵심이다.

## References

- [FreeRTOS — Mutexes](https://www.freertos.org/Documentation/02-Kernel/02-Kernel-features/02-Queues-mutexes-and-semaphores/04-Mutexes)
- [Zephyr — Spinlocks](https://docs.zephyrproject.org/latest/kernel/services/synchronization/spinlocks.html)
- [Zephyr — Mutexes](https://docs.zephyrproject.org/latest/kernel/services/synchronization/mutexes.html)
