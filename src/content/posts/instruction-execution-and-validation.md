---
title: "CPU 명령어 실행 사이클과 Reference Model"
description: "Load, Add, Store의 실행 과정과 명령어별 상태 변화, 기준 모델을 이용한 결과 비교를 정리한다."
date: "2026-12-28"
topic: "architecture"
tags: ["CPU", "Instruction Execution", "MIPS", "ARM", "Reference Model"]
lang: ko
draft: false
---

앞 글에서는 메모리에 저장된 기계어가 어떻게 해석되는지 정리했다. 이번 글에서는 명령어가 실행되어 레지스터와 메모리의 값이 바뀌는 과정, 그리고 그 결과를 비교하는 방법을 살펴본다.

> 아래 주소와 실행 결과는 학습용 가상 예제이며 실제 칩에서 측정한 값이 아니다.

## 1. 명령어 실행 사이클

CPU가 명령어를 실행하는 과정을 단순화하면 다섯 단계로 표현할 수 있다.

```text
PC → Fetch → Decode → Execute → Memory → Writeback
        │        │        │         │          │
      명령어    해석     ALU      데이터      결과
       읽기             연산      접근        기록
```

| 단계 | 하는 일 |
|---|---|
| Fetch (IF) | PC가 지정한 위치에서 명령어를 읽는다. |
| Decode (ID) | 명령어의 비트를 해석하고 필요한 레지스터 값을 읽는다. |
| Execute (EX) | ALU 등을 이용해 연산 또는 주소 계산을 수행한다. |
| Memory (MEM) | Load/Store에 필요한 메모리 읽기·쓰기를 처리한다. |
| Writeback (WB) | 필요한 경우 결과를 레지스터에 저장한다. |

모든 명령어가 각 단계에서 같은 동작을 하지는 않는다. ADD는 데이터 메모리에 접근할 필요가 없고, 일반 Store는 결과를 범용 레지스터에 기록하지 않는다. 다음 PC를 선택하는 경로도 필요하다.

이 다섯 단계는 이해를 돕기 위한 모델이다. 실제 CPU가 반드시 다섯 개의 하드웨어 단계나 다섯 클록으로 구현되는 것은 아니다.

## 2. Load, Add, Store 실행

앞 글의 MIPS 인코딩과 같은 원리를 ARM 코드에 적용해 보자. 다음 C 코드의 동작을 A64 명령어로 표현한 예제다.

```c
p[1] = p[0] + 5u;  // p는 uint32_t 배열을 가리킨다고 가정
```

```asm
0x1000  LDR W1, [X0]
0x1004  ADD W2, W1, #5
0x1008  STR W2, [X0, #4]
0x100C  CBZ W2, done
0x1010  NOP
done:
0x1014  RET
```

예제의 초기 상태는 X0=0x2000, Mem32[0x2000]=7, Mem32[0x2004]=0이다. 접근 가능한 일반 메모리이며, RET 실행 전까지 추적한다. CBZ와 NOP는 분기 동작을 설명하기 위해 추가했다.

### Load

LDR W1, [X0]는 X0에 저장된 주소 0x2000에서 4byte를 읽어 W1에 저장한다.

```text
X0 = 0x2000 → Memory[0x2000] = 7 → W1 = 7
```

### Add

ADD W2, W1, #5는 W1에 저장된 7과 명령어에 포함된 상수 5를 ALU에서 더하고 W2에 결과를 저장한다.

```text
W1 = 7 ───┐
            ├─ ALU (+) → W2 = 12
Immediate 5 ┘
```

### Store

STR W2, [X0, #4]는 X0+4=0x2004에 W2의 값 12를 기록한다.

```text
X0 + 4 = 0x2004 → Memory[0x2004] ← W2 = 12
```

### 명령어 단위 상태 변화

| 실행 전 PC | 명령어 | 기대 상태 변화 | 다음 PC |
|---|---|---|---|
| 0x1000 | LDR W1, [X0] | W1=7 | 0x1004 |
| 0x1004 | ADD W2, W1, #5 | W2=12 | 0x1008 |
| 0x1008 | STR W2, [X0, #4] | Mem32[0x2004]=12 | 0x100C |
| 0x100C | CBZ W2, done | W2≠0, 분기하지 않음 | 0x1010 |
| 0x1010 | NOP | PC 외 데이터 변경 없음 | 0x1014 |

A64 명령어는 4byte이므로 순차 실행 시 PC는 4씩 증가한다. 만약 CBZ에서 W2가 0이었다면 PC는 0x1014로 이동했을 것이다.

표는 명령어의 논리적인 결과를 나타낸다. 캐시나 Store Buffer가 있는 CPU에서 외부 물리 메모리가 즉시 바뀐다는 뜻은 아니다. 다른 코어 또는 장치의 관찰 결과를 비교할 때는 메모리 가시성과 동기화도 확인해야 한다.

## 3. Instruction Cycle과 Clock Cycle

명령어의 실행 과정과 하드웨어의 클록 수는 구분해야 한다.

| 구조 | 실행 방식 |
|---|---|
| Single-cycle | 한 명령어의 처리 과정을 한 클록 내에 완료 |
| Multi-cycle | 한 명령어의 처리 과정을 여러 클록으로 분리 |
| Pipeline | 여러 명령어의 처리 단계를 서로 겹쳐 실행 |

Single-cycle 모델에서 ADD와 Load가 모두 한 클록으로 계산되더라도 실제 하드웨어는 가장 긴 임계 경로를 감당할 수 있도록 클록 주기를 설정해야 한다. Pipeline은 명령어의 처리 단계를 겹쳐 단위 시간당 처리량을 높이는 방식이다. 명령어 하나의 지연 시간이 반드시 줄어드는 것은 아니다.

이 차이는 이후 CPU 성능을 비교할 때 중요하다.

## 4. Single-cycle Simulator와 Reference Model

MIPS 시뮬레이터는 CPU가 명령어를 실행했을 때 어떤 결과가 나와야 하는지를 C/C++ 코드로 표현한 학습용 모델이다.

| CPU의 구성 | 시뮬레이터에서의 표현 |
|---|---|
| PC | 정수 변수 |
| Register File | 정수 배열 |
| Memory | 바이트 배열 |
| Control Unit | 명령어 비트 해석 및 조건문 |
| ALU | 산술·논리 연산 |

예를 들어 앞 글의 MIPS ADDU를 단순화해 표현하면 다음과 같다.

```c
// uint32_t GPR[32], PC를 사용하는 모델의 ADDU 실행 부분
// rd, rs, rt는 디코딩한 레지스터 번호다.
if (rd != 0) {
    GPR[rd] = GPR[rs] + GPR[rt];
}
PC += 4;
```

실제 CPU는 ALU 회로에서 덧셈을 수행하지만 이 모델은 C의 unsigned 32bit 덧셈으로 기대 결과를 계산한다. R0에 대한 쓰기는 무시한다. 이는 정상적으로 디코딩된 순차 ADDU만 설명한 코드 조각이며 분기, 예외, 메모리 접근은 포함하지 않는다.

명세에 맞춰 구현하고 검증한 시뮬레이터는 정상 결과를 계산하는 기준 모델(Reference Model)로 활용할 수 있다. 기능 모델은 명령어의 의미와 상태 변화에 집중하고, 사이클 정밀 모델은 모델링 범위 내에서 실행 시간도 표현한다. Single-cycle 모델의 PC 초기값, SP 초기값, 종료 조건은 실습 환경과 실제 ISA 규칙을 구분해야 한다.

다음 글에서는 이 실행 흐름을 실제 Datapath와 Control Logic으로 연결한다.

## 함께 읽기

- [CPU 명령어 실행 결과와 하드웨어 디버깅](/notes/instruction-state-debugging/)
- [SoC IP 드라이버와 기능 검증](/notes/soc-ip-driver-and-validation/)

- [CPU 명령어 인코딩과 레지스터 상태 변화](/notes/architectural-state-and-instruction-encoding/)
- [컴퓨터 실행 모델: 폰 노이만, 스택 머신, 데이터 플로우](/notes/execution-models-von-neumann-stack-dataflow/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573)
- [MIT OCW — Computation Structures: Instruction Execution](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/pages/c9/c9s1/)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A, Rev. 3.00 (대학 공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [Arm — LDR (immediate)](https://support.arm.com/documentation/ddi0602/2022-12/Base-Instructions/LDR--immediate---Load-Register--immediate--)
