---
title: "CPU 명령어 실행 사이클과 Reference Model"
description: "Load, Add, Store의 실행 과정과 명령어별 상태 변화, 기준 모델을 이용한 결과 비교를 정리한다."
date: "2026-12-28"
topic: "architecture"
tags: ["CPU", "Instruction Execution", "MIPS", "ARM", "Silicon Validation", "Reference Model"]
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

MMIO(Memory-Mapped I/O)에서도 Load/Store로 장치 레지스터에 접근한다. 다만 일반 RAM과 달리 쓰기가 장치 동작을 시작할 수 있고, CPU의 Store 완료와 장치의 작업 완료는 별개다. 드라이버는 장치가 정의한 상태 레지스터나 완료 이벤트를 확인한다.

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

시뮬레이터를 명세에 맞춰 독립적으로 구현하고 검증하면 결과 비교를 위한 기준 모델(Reference Model)로 활용할 수 있다. Single-cycle 모델의 PC 초기값, SP 초기값, 종료 조건은 실습에서 정한 실행 환경과 실제 ISA의 리셋 규칙을 구분해야 한다.

```text
         동일한 초기 조건 / 입력
                  │
         ┌────────┴─────────┐
         ▼                  ▼
   Reference Model      DUT (검증 대상)
         │                  │
      기대값 12          관찰값 5
         └────────┬─────────┘
                  ▼
               FAIL
```

기능 검증이 목적이라면 기준 모델에서 실제 하드웨어의 파이프라인이나 내부 클록을 그대로 재현할 필요는 없다. 양쪽의 결과는 명령어가 완료된 상태나 명세에서 정의한 관찰 시점을 기준으로 비교한다.

## 5. 최초 불일치 지점 찾기

2절의 ARM 예제에서 최종 메모리 값이 12가 아닌 5라고 가정해 보자.

| 명령어 | 기대값 | 가상 관찰값 | 결과 |
|---|---|---|---|
| LDR | W1=7 | W1=7 | PASS |
| ADD | W2=12 | W2=5 | 최초 FAIL |
| STR | Mem32[0x2004]=12 | Mem32[0x2004]=5 | FAIL |

Load 결과는 정상이고 ADD 이후에 처음 차이가 발생했다. 따라서 먼저 ADD 명령어의 인코딩, 입력 레지스터, 실행 결과, 디버거가 관찰한 상태가 맞는지 확인한다. 이 사실만으로 ALU 하드웨어 결함이라고 단정할 수는 없다.

| 최초 불일치 지점 | 우선 확인할 대상 |
|---|---|
| LDR | 초기 데이터, 주소 계산, 접근 오류 |
| ADD | 기계어, 피연산자, 결과 레지스터 |
| STR | 저장 주소, 접근 폭, 캐시 및 다른 쓰기 주체 |
| 분기 | 조건값, 다음 PC, 예외 |

TRACE32 등에서 Instruction Step과 레지스터·메모리 값을 함께 확인하면 조사 범위를 좁힐 수 있다. 실제 장치에서 모든 내부 신호를 관찰할 수는 없으며, breakpoint나 single-step으로 타이밍 문제가 사라지는 경우에는 지원되는 Trace나 반복 가능한 테스트 워크로드를 이용한다.

### 검증용 입력 예시

- ADD/SUB: 0, 최댓값, overflow 경계
- Load/Store: 주소 경계, 접근 폭, 정렬 오류
- Branch: 분기하는 경우와 분기하지 않는 경우
- 연속 명령어: 앞 명령어의 결과를 다음 명령어가 올바르게 사용하는지

이때 기대 결과는 대상 ISA 및 설정에 맞춰 정의한다. 예외나 정의되지 않은 접근에 대해 무조건 하나의 결과를 기대하면 안 된다.

이후 Single-cycle MIPS Simulator 구현에서는 명령어 디코딩, 상태 갱신, 실행 결과 비교를 코드로 구성할 예정이다. 다음 이론 주제는 Datapath와 Control Logic이다.

## 함께 읽기

- [CPU 명령어 인코딩과 레지스터 상태 변화](/notes/architectural-state-and-instruction-encoding/)
- [컴퓨터 실행 모델: 폰 노이만, 스택 머신, 데이터 플로우](/notes/execution-models-von-neumann-stack-dataflow/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573)
- [MIT OCW — Computation Structures: Instruction Execution](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/pages/c9/c9s1/)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A, Rev. 3.00 (대학 공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [Arm — LDR (immediate)](https://support.arm.com/documentation/ddi0602/2022-12/Base-Instructions/LDR--immediate---Load-Register--immediate--)
