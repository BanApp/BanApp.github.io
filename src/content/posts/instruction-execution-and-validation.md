---
title: "CPU는 명령어를 어떻게 실행하는가? — Instruction Execution Cycle과 Silicon Validation"
description: "Fetch, Decode, Execute, Memory, Writeback의 흐름으로 레지스터와 메모리 상태를 추적하고 Reference Model 검증에 연결한다."
date: "2026-12-28"
topic: "architecture"
tags: ["CPU", "Instruction Execution", "MIPS", "ARM", "Silicon Validation", "Reference Model"]
lang: ko
draft: false
---

> 실행 결과가 틀렸다면 CPU가 어떤 입력을 읽었고, 무슨 연산을 했으며, 어디에 결과를 기록했는지 확인해야 한다. Instruction Execution Cycle은 이 과정을 이해하는 기본 틀이다.
>
> 아래는 공개 ISA 명세를 바탕으로 만든 설명용 예제다. 실제 프로세서의 타이밍, 내부 설계 또는 특정 제품의 테스트 결과를 나타내지 않는다.

## 1. 명령어 한 개의 실행 과정

CPU를 단순한 순차 실행 모델로 생각하면 명령어 실행은 다섯 단계로 구분할 수 있다.

```text
         Instruction address
PC ───────► Fetch
              │  Instruction bits
              ▼
            Decode ─────► Register File에서 operand 읽기
              │
              ▼
            Execute ────► ALU 연산 / 주소·분기 계산
              │
              ▼
            Memory ─────► 필요한 경우 Load / Store
              │
              ▼
            Writeback ──► 필요한 경우 레지스터 결과 반영

Next PC: 순차 주소, 분기/점프 대상, 또는 예외 처리 경로
```

| 단계 | 하는 일 |
|---|---|
| Fetch (IF) | PC가 지정한 명령어를 가져온다. |
| Decode (ID) | 인코딩을 해석하고 필요한 operand를 준비한다. |
| Execute (EX) | 산술·논리 연산, 메모리 주소 또는 분기 조건 등을 계산한다. |
| Memory (MEM) | 메모리 접근이 필요한 명령어의 데이터 읽기·쓰기를 처리한다. |
| Writeback (WB) | 결과를 바꿔야 하는 architectural register에 반영한다. |

교육용 5단계 모델에서는 operand 읽기를 Decode에 포함한다. 명령어 종류에 따라 필요한 동작은 다르다. 예를 들어 일반 ADD는 데이터 메모리 접근이 필요하지 않고, writeback 없는 STORE는 일반 목적 레지스터에 결과를 쓰지 않는다. PC는 별도의 다음 주소 계산 및 갱신 경로를 갖는다.

이 단계들은 명령어 의미를 설명하기 위한 모델이므로 실제 CPU가 반드시 다섯 개의 하드웨어 단계나 다섯 사이클로 구현해야 한다는 뜻은 아니다.

## 2. CPU 내부의 세 가지 기본 구성요소

| 구성요소 | 역할 |
|---|---|
| Program Counter | 다음에 처리할 프로그램 위치를 추적한다. |
| Register File | 연산에 필요한 레지스터를 읽고 결과를 저장한다. |
| ALU | 덧셈·뺄셈·비교·논리 연산 및 주소 계산을 수행한다. |

메모리와 함께 이들을 연결하면 간단한 CPU 실행 구조를 만들 수 있다.

```text
Instruction → Decoder ──────────┐
                                ▼
Register File ───────► ALU ─────► Memory
      ▲                 │           │
      │                 ▼           ▼
      └──────── 선택된 연산/Load 결과
```

Decoder가 명령어 형식과 연산을 식별하고, 제어 로직은 필요한 데이터 경로를 선택한다. 산술 명령은 ALU 결과를 쓰고, Load는 메모리에서 읽은 결과를 쓴다. Store는 메모리 쓰기를 요청한다. 분기는 새로운 PC를 선택한다.

Data Path와 Control Logic의 실제 회로 구현은 다음 주차에서 자세히 다룬다.

## 3. Load → Add → Store: 상태를 따라가기

다음은 AArch64에서 배열 값을 하나 읽고 5를 더해 옆 원소에 기록하는 독립적인 예제다.

```asm
0x1000  LDR W1, [X0]
0x1004  ADD W2, W1, #5
0x1008  STR W2, [X0, #4]
0x100C  CBZ W2, done
0x1010  NOP
done:
0x1014  RET
```

초기 조건: X0=0x2000, 주소 0x2000의 32bit 값=7, 주소 0x2004의 32bit 값=0. 일반 메모리이며 주소 변환과 접근 권한 문제는 없다고 가정한다. RET 실행 전의 상태까지만 추적한다.

| PC (실행 전) | 명령어 | 기대 상태 변화 | 다음 PC |
|---|---|---|---|
| 0x1000 | LDR W1, [X0] | W1=7 | 0x1004 |
| 0x1004 | ADD W2, W1, #5 | W2=12 | 0x1008 |
| 0x1008 | STR W2, [X0, #4] | Mem32[0x2004]=12 | 0x100C |
| 0x100C | CBZ W2, done | W2≠0 → 분기하지 않음 | 0x1010 |
| 0x1010 | NOP | 데이터 변경 없음 | 0x1014 |

위 표는 정상 실행의 architectural 결과를 설명한다. 실제 캐시된 물리 메모리 이미지가 매 명령어마다 즉시 바뀐다는 뜻은 아니다.

### Load/Store가 특별한 이유

```text
LOAD  : Base + Offset → Memory read → Register
STORE : Base + Offset → Memory write ← Register value
ADD   : Register + Immediate → Register
```

Load/Store는 CPU의 주소 계산 및 접근 권한, 메모리 또는 장치 인터페이스와 연결된다. 접근이 실패한다면 정상적인 결과가 기록된다고 가정해서는 안 되며, ISA에 따라 예외를 처리해야 한다.

특히 MMIO는 일반 RAM과 달리 레지스터 읽기나 쓰기가 장치 상태를 바꿀 수 있다. CPU가 STR을 정상적으로 수행했다고 해서 IP의 작업 완료까지 보장되는 것은 아니다. 장치 명세와 OS의 MMIO API, 필요한 순서 보장, 완료 이벤트를 별도로 확인해야 한다.

## 4. PC는 왜 다음 명령어로 이동하는가?

A64와 고전적인 MIPS32 기본 명령어는 4바이트 길이이므로 정상적인 순차 실행에서 다음 명령어 주소는 PC+4다. x86처럼 가변 길이인 ISA에서는 해당 규칙이 성립하지 않는다.

제어 흐름을 변경하는 명령어에서는 PC 갱신 규칙이 달라진다.

| 동작 | 예시(A64) | 결과 |
|---|---|---|
| 순차 실행 | ADD | 다음 명령어로 진행 |
| 무조건 분기 | B label | 지정된 분기 위치 |
| 조건 분기 | CBZ W0, label | 비교 결과에 따라 대상 또는 fall-through |
| 함수 호출 | BL func | X30에 복귀 주소 저장, 함수로 이동 |
| 함수 복귀 | RET | 지정 레지스터(기본 X30)로 제어 전달 |

PC가 가리키는 명령어, 그 명령어가 읽는 레지스터, 실제 분기 여부를 함께 보면 루프에 갇힌 상황이나 예상과 다른 호출·복귀 흐름을 파악하는 데 도움이 된다.

고전 MIPS의 일부 명령어에는 delay slot이 있으므로 A64 예제의 상태 추적 방식을 그대로 모든 MIPS 구현에 적용하면 안 된다.

## 5. Instruction Cycle과 Clock Cycle은 다르다

Instruction Cycle은 명령어가 실행되기 위한 논리적 처리 흐름이고, Clock Cycle은 디지털 회로의 시간 단위다.

| 실행 구조 | 특징 |
|---|---|
| Single-cycle | 학습 모델에서 한 명령어의 동작을 한 클록 안에 완료 |
| Multi-cycle | 명령어의 실행을 여러 클록으로 분리 |
| Pipeline | 여러 명령어의 각 실행 단계를 서로 겹쳐 처리 |

Single-cycle CPU가 모든 명령어를 한 사이클에 처리하도록 설계하더라도 클록 주기는 일반적으로 가장 오래 걸리는 명령어의 임계 경로를 수용해야 한다. Pipeline은 단계들을 겹쳐 처리량을 높일 수 있지만 각 명령어의 지연 시간이 반드시 줄어드는 것은 아니다.

실제 CPU에서는 cache miss, 의존성, 분기 예측 오류 등으로 실행 시간이 달라질 수 있다. 따라서 명령어 하나를 실행하는 데 항상 동일한 클록 수가 필요하다고 생각해서는 안 된다.

## 6. Reference Model: 명령어 실행기에서 검증기로

간단한 MIPS single-cycle simulator는 CPU의 architectural state와 명령어 실행 규칙을 소프트웨어로 모델링하는 좋은 연습이다. 실제 C/C++ 구현에 들어가기 전에 모델이 갖춰야 할 구성과 검증 기준부터 정리한다.

```text
Binary → Initial memory / GPR / PC
                     │
                     ▼
             Instruction Decode
                     │
                     ▼
           ISA-defined state update
                     │
                     ▼
         Expected architectural trace
```

교수용 시뮬레이터는 명령어의 비트 패턴을 읽어 레지스터·메모리·PC의 값을 갱신하고, 명령어가 완료될 때마다 모델의 사이클 카운터를 증가시킬 수 있다. 여기서 PC=0, SP의 초기값, 종료용 sentinel 같은 설정은 실습에서 정의한 실행 환경이지 실제 MIPS 전체의 고정 리셋값이나 종료 규칙이 아니다.

실제 Silicon Validation에서는 DUT(Device Under Test)의 관찰 결과와 명세 기반 기대값을 비교한다. Reference Model이 functional model이라면 반드시 하드웨어 내부 사이클을 동일하게 재현할 필요는 없다.

```text
        동일한 입력 / 초기 조건
                  │
         ┌────────┴────────┐
         ▼                 ▼
  Reference Model       DUT / Test FW
         │                 │
    Expected state     Observed state
         └────────┬────────┘
                  ▼
        비교 / First divergent state
```

파이프라인 CPU에서는 명령어가 완료되어 architectural state에 반영되는 지점이나 다른 명세상 정의된 관찰점을 기준으로 비교한다. 실제 장치에서 모든 내부 상태나 명령어 추적을 항상 확보할 수 있는 것은 아니므로, 지원되는 디버그 기능 및 결과 signature를 활용한다.

### 어떤 테스트를 만들면 좋을까?

| 테스트 | 예상 관찰 결과 |
|---|---|
| ADD / SUB의 0·최댓값·경곗값 | 결과 폭과 overflow/exception 규칙 |
| Load/Store와 주소 경계 | 해당 주소·바이트 수·정렬·접근 오류 처리 |
| Branch taken / not taken | 올바른 실행 경로 및 최종 상태 |
| 연속적인 dependent instruction | 이전 결과를 사용하는 후속 연산의 정확성 |
| 예외 또는 잘못된 접근 | 명세가 허용한 예외 상태와 제어 흐름 |

모든 데이터는 같은 초기 조건에서 비교하고, 명세상 정의되지 않은 값이나 접근은 고정된 기대값으로 단정하지 않는다.

## 7. 실제 디버깅: 첫 번째 차이가 발생한 곳을 찾기

위 Load → Add → Store 예제에서 최종 출력이 12가 아닌 5라고 가정하자. 이때 단순히 ALU 오류로 결론 내리지 않는다.

| 관찰 결과 | 조사할 가설 |
|---|---|
| LDR 후 W1=0 | 초기 입력, 주소 계산, 주소 변환, 메모리 접근 문제 |
| W1=7인데 ADD 후 W2=5 | 명령어 복호화, operand 준비, 실행 결과 또는 관찰 방식 문제 |
| W2=12인데 최종 출력=5 | Store 주소·폭, 버퍼 소유권, 캐시/순서 또는 다른 쓰기 주체 |
| PC가 예상과 다름 | 분기 조건, 예외, PC/trace 해석 문제 |

이렇게 최초로 기대 상태와 달라지는 시점을 찾으면 문제를 조사할 범위를 줄일 수 있다. 실제 Debugger의 single-step이나 breakpoint는 타이밍을 바꿀 수 있다. 간헐적 문제가 사라진다면 지원되는 trace, 비침습적 관측, 반복 가능한 test workload 등 다른 방법도 고려한다.

## 정리

- 명령어는 인출·해독·실행·필요한 메모리 접근·결과 반영을 통해 상태를 변화시킨다.
- PC와 레지스터, 주소, 메모리 결과의 기대값을 각각 정의한다.
- 명령어 실행 단계와 실제 클록 수는 별개다.
- Reference Model과 관찰 상태의 최초 불일치 지점을 찾아 원인 가설을 좁힌다.

다음 편에서는 이러한 실행 흐름을 실제 ALU, MUX, Register File, Control Signal로 연결하는 Datapath를 다룬다.

## 함께 읽기

- [CPU는 어떤 상태를 관리하는가? — Architectural State와 Instruction Encoding](/notes/architectural-state-and-instruction-encoding/)

- [명령어와 데이터는 SoC에서 어떻게 실행될까?](/notes/execution-models-von-neumann-stack-dataflow/)

## 참고 자료

- [MIT OCW — Computation Structures: Instruction Execution](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/pages/c9/c9s1/)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A, Rev. 3.00 (대학 공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [Arm — A64 Instruction Set Architecture Guide](https://support.arm.com/documentation/102374/0103/Registers-in-AArch64---other-registers)
- [Arm — LDR (immediate)](https://support.arm.com/documentation/ddi0602/2022-12/Base-Instructions/LDR--immediate---Load-Register--immediate--)
- [Linux Kernel — Bus-Independent Device Accesses](https://docs.kernel.org/driver-api/device-io.html)
