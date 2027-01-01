---
title: "CPU 성능 지표: Clock, CPI, IPC와 Amdahl의 법칙"
description: "클록 주기, 동적 명령어 수, 평균 CPI를 이용해 CPU 실행 시간을 계산하고 성능 개선 한계를 정리한다."
date: "2027-01-01"
topic: "architecture"
tags: ["CPU Performance", "Clock", "CPI", "IPC", "Amdahl"]
lang: ko
draft: false
---

CPU A가 1클록에 한 명령어를 완료하고 CPU B가 여러 클록에 한 명령어를 완료한다면 어떤 CPU가 더 빠를까? 답을 내려면 한 클록의 길이와 실행한 명령어 수까지 알아야 한다.

아래 수치는 구조를 이해하기 위한 가정값이다. 특정 제품에서 측정한 벤치마크가 아니다.

## 1. Clock Frequency와 Clock Period

Clock Frequency는 1초 동안의 클록 수이며, Clock Period는 한 클록의 길이다.

```text
Clock Period = 1 / Clock Frequency

1 MHz = 10^6 Hz
1 GHz = 10^9 Hz
1 ns  = 10^-9 s
```

| 주파수 | 한 클록의 길이 |
|---:|---:|
| 100 MHz | 10 ns |
| 500 MHz | 2 ns |
| 1 GHz | 1 ns |
| 2 GHz | 0.5 ns |

클록을 높이면 한 사이클은 짧아지지만, 조합 논리의 최대 전파 지연과 레지스터의 타이밍 조건을 만족해야 한다. 클록 주기를 무조건 줄일 수는 없다.

## 2. CPI와 IPC

CPI(Cycles Per Instruction)는 평균적으로 명령어 하나를 완료하는 데 사용한 클록 수를 의미한다. IPC(Instructions Per Cycle)는 클록당 완료한 명령어 수다.

```text
CPI = 총 Clock Cycles / 동적 완료 명령어 수
IPC = 동적 완료 명령어 수 / 총 Clock Cycles
```

동일한 측정 구간에서 같은 완료 명령어 수와 클록 수를 사용한다면 CPI와 IPC는 서로 역수 관계다. 여러 명령어를 한 클록에 완료할 수 있는 구조에서는 IPC가 1보다 높을 수도 있다.

Instruction Latency(개별 명령어의 실행에 걸리는 시간)와 전체 프로그램의 평균 CPI는 다르다. Pipeline이나 Superscalar CPU에서는 명령어 실행이 겹칠 수 있기 때문이다.

## 3. Multi-cycle CPU의 평균 CPI

5주차에 작성한 반복문을 그대로 사용해 계산해 보자. 프로그램의 동적 명령어 수는 13개이며, 이번 Multi-cycle 모델에서 각 종류의 기본 클록은 다음과 같다.

| 명령어 | 실행 횟수 | 단위 클록 | 총 클록 |
|---|---:|---:|---:|
| ADDIU | 5 | 4 | 20 |
| ADDU | 3 | 4 | 12 |
| BNE | 3 | 3 | 9 |
| SW | 1 | 4 | 4 |
| LW | 1 | 5 | 5 |
| 합계 | 13 | - | 50 |

```text
Average CPI = (20 + 12 + 9 + 4 + 5) / 13
            = 50 / 13 ≈ 3.846

IPC = 13 / 50 = 0.26
```

명령어 종류별 CPI의 단순 평균이 아니다. 실제 실행 횟수에 따른 가중 평균이다. 위 모델은 Delay Slot, 예외, 메모리 추가 지연을 생략한다.

## 4. CPU Execution Time과 Speedup

```text
CPU Time = Instruction Count × CPI × Clock Period
         = Total Cycles / Clock Frequency
```

같은 13개 명령어를 실행한다는 가정에서 다음 두 구조를 비교해 보자.

| 항목 | Single-cycle | Multi-cycle |
|---|---:|---:|
| Clock Period | 10 ns | 2 ns |
| Frequency | 100 MHz | 500 MHz |
| 동적 명령어 수 | 13 | 13 |
| CPI | 1 | 50/13 |
| Total Cycles | 13 | 50 |
| CPU Time | 130 ns | 100 ns |

Multi-cycle은 더 많은 클록을 사용하지만 각 클록이 짧아서 이 가정에서는 더 빠르다.

```text
Speedup = 이전 시간 / 개선 후 시간
        = 130 / 100 = 1.30

실행 시간 감소율 = (130 - 100) / 130 × 100
               ≈ 23.08%
```

1.30배의 성능 향상(동일 작업 기준)은 실행 시간 30% 감소와 같은 뜻이 아니다. 처리량 기준 증가율은 30%, 실행 시간 감소율은 약 23%다.

Multi-cycle이 Single-cycle보다 빠르려면 이 예제에서 Multi-cycle Clock Period가 130 ns / 50 = 2.6 ns보다 작아야 한다. 두 구조의 클록 주기가 같다면 오히려 Multi-cycle이 느리다.

## 5. Memory Wait가 CPI에 미치는 영향

Memory Wait 때문에 전체 실행에 추가로 8클록이 들었다고 가정해 보자. 기본 50클록과 같은 종료 조건을 사용하고, CPU는 한 명령어만 실행 중일 수 있는 모델이다.

| 항목 | 지연 없음 | 추가 8클록 |
|---|---:|---:|
| 완료 명령어 수 | 13 | 13 |
| 총 클록 | 50 | 58 |
| CPI | 3.846 | 4.462 |
| IPC | 0.260 | 0.224 |
| 500 MHz에서 CPU Time | 100 ns | 116 ns |

기능 결과가 같아도 메모리 대기 시간에 따라 실행 시간이 달라진다. 실제 Pipeline에서는 대기와 다른 명령어 실행이 겹칠 수 있으므로 개별 지연의 단순 합으로 전체 성능을 결정할 수 없는 경우도 있다.

## 6. Amdahl의 법칙

전체 실행 시간 중 일부만 개선할 수 있을 때의 최대 성능 향상을 계산하는 방법이다. 개선 전 실행 시간의 비율을 f, 그 부분의 가속 배수를 s라 하면 다음과 같다.

```text
전체 Speedup = 1 / ((1 - f) + f / s)
```

예를 들어 기존 실행 시간이 100 ms이고 그중 메모리 접근 관련 구간이 60 ms, 나머지가 40 ms라고 하자. 메모리 구간을 두 배 빠르게 만들면 전체 실행 시간은 다음과 같다.

```text
개선 전: 60 ms + 40 ms = 100 ms
개선 후: 30 ms + 40 ms =  70 ms
Speedup = 100 / 70 ≈ 1.429
```

메모리 관련 구간을 무한히 가속해도 나머지 40 ms는 남는다. 이 경우 전체 성능 향상의 이론적 최대는 2.5배다.

| 해당 구간 가속 | 전체 실행 시간 | 전체 Speedup |
|---:|---:|---:|
| 1배 | 100 ms | 1.00 |
| 2배 | 70 ms | 1.43 |
| 4배 | 55 ms | 1.82 |
| 무한대 | 40 ms | 2.50 |

이 식은 같은 작업을 실행하고 나머지 시간은 변하지 않는다는 가정 아래 성립한다. 실제 병렬 실행, I/O 중첩, 병목 이동 등은 별도로 고려해야 한다.

## 7. 성능 수치를 읽을 때 구분할 값

- Static Instruction Count: 프로그램에 들어 있는 명령어 개수
- Dynamic Instruction Count: 정한 실행 구간에서 완료한 명령어 수
- Cycle Count: 같은 구간에서 경과한 클록 수
- Wall-clock Time: 실제 경과 시간. OS 스케줄링, 대기 등 측정 범위에 따라 CPU Time과 다를 수 있다.

시뮬레이터의 모델 사이클과 호스트 PC에서 프로그램이 실행되는 시간도 다른 단위의 지표다. 실제 PMU(Performance Monitoring Unit)의 이벤트는 CPU마다 의미와 집계 규칙이 다를 수 있으므로 해당 아키텍처 문서에서 정의를 확인해야 한다.

## 정리

CPU 성능을 비교할 때는 주파수만 보거나 CPI만 비교하면 안 된다. 같은 작업과 측정 구간을 기준으로 명령어 수, CPI, 클록 주기를 함께 확인해야 한다. Amdahl의 법칙은 전체 성능이 특정 구간의 최적화만으로 무한히 향상되지 않는 이유를 설명한다.

## 함께 읽기

- [MIPS 명령어 실행과 CPU 상태 변화](/notes/mips-instruction-state/)
- [Multi-cycle CPU의 Datapath와 중간 레지스터](/notes/multi-cycle-cpu-datapath/)
- [FSM을 이용한 CPU 제어와 메모리 Handshake](/notes/cpu-fsm-and-memory-handshake/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573), 7주차
- [LSU CSC-3501 — Computer Performance](https://www.csc.lsu.edu/~sjpark/cs3501/Lec27-3501-2008-sjpark.pdf)
