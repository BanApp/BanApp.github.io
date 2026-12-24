---
title: "공유 메모리에 썼는데 왜 다른 코어는 이전 값을 읽을까?"
description: "Cache coherency, 메모리 순서, atomic operation, CRC의 역할을 분리해 멀티코어 펌웨어의 가상 장애를 분석한다."
date: "2026-12-24"
topic: "embedded"
tags: ["RTOS", "Multicore", "Cache", "IPC", "Computer Architecture"]
lang: ko
series: RTOS Engineering
seriesOrder: 3
draft: false
---

> 본문의 코어, 메모리 구성, 메시지 구조는 학습을 위한 가상의 모델입니다. 특정 칩이나 상용 제품의 설정, 코드, 통신 규격과 관련이 없습니다.

## 공유한다는 말의 함정

멀티코어 시스템에서 한 코어가 데이터를 작성하고 다른 코어가 이를 읽는 IPC(Inter-Processor Communication)를 생각해 보자.

```text
+----------+        +----------------+        +----------+
| CPU A    | <----> | Shared memory  | <----> | CPU B    |
| L1 D$    |        | message buffer |        | L1 D$    |
+----------+        +----------------+        +----------+
```

두 코어가 같은 물리 주소를 가리킨다고 해서 항상 같은 값을 같은 시점에 관찰한다는 뜻은 아니다. CPU 캐시, interconnect, 메모리 속성, 컴파일러 최적화, 접근 순서가 관여하기 때문이다.

## 가상 장애: 새 알림, 오래된 내용

가상의 메시지 생산자와 소비자가 있다. 생산자는 payload를 수정하고 READY 플래그를 갱신한다. 소비자는 READY를 확인한 뒤 payload를 읽는다.

```text
초기:        payload=OLD, ready=0

Producer:    write payload=NEW
             publish ready=1

Consumer:    read ready=1
             read payload=OLD   ← 기대와 다른 값
```

이 현상은 단일 원인으로 설명할 수 없다. 예를 들어 비일관성 캐시(non-coherent cache)를 사용하는 시스템에서는 생산자의 새 데이터가 소비자에게 아직 보이지 않거나 소비자가 자신의 캐시에서 오래된 데이터를 읽을 수 있다. 다른 모델에서는 필요한 동기화가 없어서 READY와 payload의 관찰 순서가 기대와 달라질 수 있다. 먼저 문제의 층위를 구분해야 한다.

| 문제 | 확인할 것 |
| --- | --- |
| 컴파일러 최적화 | 접근이 사라졌거나 재배치될 수 있는가? |
| 원자성(Atomicity) | 동시 접근에서 값이 찢어지거나 경쟁하는가? |
| 메모리 순서(Ordering) | 데이터와 게시 신호의 순서가 보장되는가? |
| 캐시 일관성(Coherence) | 서로 다른 실행 주체가 갱신된 값을 관찰할 수 있는가? |
| 소유권(Ownership) | 읽는 동안 생산자가 같은 버퍼를 다시 덮어쓰는가? |

`volatile`은 해당 객체에 대한 특정 컴파일러 최적화를 제한하는 용도로 쓰이지만, 코어 간 통신의 원자성, 동기화, 캐시 일관성을 일반적으로 보장하지 않는다. C/C++ 동기화는 적절한 atomic 연산과 메모리 순서에 의존하고, 독립 펌웨어 이미지나 하드웨어 장치 간의 통신은 플랫폼의 추가 계약을 따라야 한다.

## 데이터 게시를 순서로 표현하기

캐시 일관성이 보장되는 환경에 대해 단순화한 single-producer/single-consumer 개념 모델을 보자.

```text
Producer                            Consumer
--------                            --------
wait for empty (acquire)
write payload
publish full (release)   ------->   observe full (acquire)
                                    read payload
observe empty (acquire)  <-------   publish empty (release)
```

이는 READY 신호의 release/acquire 동기화뿐 아니라 버퍼 재사용을 위한 EMPTY 반환도 필요하다는 점을 설명한다. 실제 코드에서는 적절한 atomic 플래그, 컴파일러 및 OS 지원, 초기화 과정이 필요하다. 단일 producer/consumer 모델이 아닌 경우에는 추가적인 동기화가 필요하다.

비일관성 캐시 환경에서는 release/acquire만으로 dirty cache line이나 stale cache line 문제를 해결할 수 없다. 메모리 속성 설정이나 플랫폼의 cache clean/invalidate, 필요한 barrier를 함께 검토해야 한다. 캐시 라인 정렬과 공유 데이터의 소유권이 잘못되면 cache maintenance 자체가 이웃 데이터에 영향을 줄 수 있으므로 임의로 적용해서는 안 된다.

반대로 hardware coherence가 보장되더라도 메모리 ordering 문제가 자동으로 모두 해결되는 것은 아니다. Linux의 DMA 매핑 문서도 coherent DMA 메모리에 적절한 memory barrier가 여전히 필요함을 설명한다.

## CRC가 통과했는데 데이터는 왜 틀릴 수 있을까?

CRC(Cyclic Redundancy Check)는 자신이 계산된 데이터에 대한 오류 검출을 제공한다. 하지만 새로운 데이터라는 사실까지 보장하지는 않는다.

예를 들어 소비자가 이전 payload와 이전 CRC를 함께 읽으면 두 값은 여전히 일치할 수 있다. 따라서 메시지 무결성과 신선도(freshness)는 별도로 검토해야 한다. 요구사항에 따라 메시지 순번, 세대 번호, 게시/반납 상태, 타임아웃을 설계한다. CRC 충돌 가능성도 남아 있다.

## 디버깅 순서

- Producer와 consumer가 실제로 동일한 물리 메모리를 참조하는지 확인한다.
- 각 영역의 메모리 속성과 캐시 일관성 보장 범위를 확인한다.
- payload 작성 완료, 게시 이벤트, 수신 이벤트, 순번을 같은 시간 축에서 비교한다.
- 버퍼 재사용 시점과 소비 완료의 관계를 확인한다.
- 공개 개발 보드 또는 테스트 환경에서 조건을 하나씩 변경해 재현한다.

캐시 정책 변경으로 증상이 사라졌다는 결과는 원인 가설에 대한 단서일 뿐이다. 접근 지연이 바뀌어 경쟁 조건이 우연히 사라진 것일 수도 있기 때문이다. 메모리 순서·소유권에 대한 논리적 검증과 반복 검증이 필요하다.

## 정리

공유 메모리 통신에서 **정확한 값, 올바른 순서, 명확한 소유권**은 별개의 보장이다. Stall, 잘못된 메시지, 간헐적 데이터 불일치가 발생했을 때 이 세 가지를 분리해서 조사하면 디버깅이 훨씬 체계적이 된다.

## References

- [Zephyr — Caching Basics](https://docs.zephyrproject.org/latest/hardware/cache/guide.html)
- [Linux Kernel — Dynamic DMA mapping Guide](https://docs.kernel.org/core-api/dma-api-howto.html)
