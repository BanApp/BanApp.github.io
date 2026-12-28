---
title: "CPU 명령어 인코딩과 레지스터 상태 변화"
description: "MIPS 명령어가 기계어로 표현되는 방식과 PC, 레지스터, 주소 계산의 관계를 정리한다."
date: "2026-12-28"
topic: "architecture"
tags: ["ISA", "MIPS", "ARM", "Instruction Encoding", "Silicon Validation", "Debugging"]
lang: ko
draft: false
---

CPU는 C 코드나 어셈블리 문자열을 직접 실행하지 않는다. 메모리에서 기계어를 읽고, 명령어에 포함된 비트를 해석해 연산한다. MIPS32의 덧셈 명령어 하나를 예로 들어 이 과정을 정리했다.

> 주소, 레지스터 값, 실행 결과는 학습용 가상 예제다.

## 1. C 코드에서 기계어까지

다음 덧셈을 생각해 보자.

```c
c = a + b;
```

컴파일러가 a, b, c를 각각 R3, R4, R2에 할당했다고 가정하면 MIPS 명령어로는 다음과 같이 표현할 수 있다.

```asm
addu $2, $3, $4
```

이 명령어의 기계어는 0x00641021이다. 실제로 CPU에 전달되는 것은 이 32bit 값이다.

```text
C 코드 → 어셈블리 → 기계어
                     │
                     ▼
              메모리에서 Fetch
                     │
                     ▼
               Control Unit
                     │
                     ▼
            ALU 연산 → 결과 저장
```

이처럼 어떤 비트 패턴이 어떤 연산을 의미하는지 정의한 규격이 **ISA(Instruction Set Architecture)**다. MIPS, ARM, x86은 서로 다른 ISA다.

CPU 내부에서 ALU, 레지스터, 파이프라인 등을 어떻게 구성해 ISA를 구현하는지는 Microarchitecture의 영역이다. 같은 ISA를 지원하는 CPU라도 내부 구조와 성능은 다를 수 있다.

## 2. PC와 Architectural State

MIPS32의 기본 명령어는 32bit, 즉 4byte다. 메모리 주소는 바이트 단위이므로 다음과 같이 명령어가 배치될 수 있다.

| 주소 | 저장된 기계어 | 명령어 |
|---|---|---|
| 0x1000 | 0x00641021 | addu $2, $3, $4 |
| 0x1004 | 0x24420005 | addiu $2, $2, 5 |
| 0x1008 | 0x00000000 | nop |

PC(Program Counter)는 실행할 명령어의 위치를 나타낸다. CPU는 주소 자체가 아니라 해당 주소에서 가져온 기계어를 해석한다. 0x1000에 다른 명령어가 저장되어 있다면 다른 연산을 수행한다.

순차 실행 시 PC는 4씩 증가한다. 이는 명령어가 4byte로 고정되어 있기 때문이지, CPU의 레지스터 폭 때문은 아니다. 분기나 예외가 발생하면 다음 PC는 달라진다. x86처럼 가변 길이 명령어를 사용하는 ISA의 경우 증가량도 달라진다.

PC가 0x1000이고 R3=7, R4=5인 상태에서 첫 번째 명령어를 실행하면 다음 결과를 기대할 수 있다.

| 관찰 대상 | 실행 전 | 실행 후 |
|---|---:|---:|
| R3 (입력) | 7 | 7 |
| R4 (입력) | 5 | 5 |
| R2 (결과) | 0 | 12 |
| PC | 0x1000 | 0x1004 |

PC, 범용 레지스터, ISA가 정의한 상태 레지스터처럼 소프트웨어에서 관찰 가능한 상태를 Architectural State라고 한다. 메모리의 상태도 명령어의 실행 결과를 비교할 때 함께 확인한다.

### MIPS와 ARM 레지스터 비교

| 항목 | MIPS32 | AArch64 |
|---|---|---|
| 범용 레지스터 | 32개의 32bit 레지스터 (R0은 항상 0) | X0~X30 (64bit), W0~W30 (하위 32bit) |
| PC | PC | PC |
| Stack Pointer | R29 (호출 규약) | SP |
| 함수 복귀 주소 | 일반적으로 R31 | X30 (Link Register) |

ARM의 W0와 X0는 같은 레지스터를 다른 폭으로 접근하는 이름이다. 예를 들어 X0=0x12345678FFFFFFFF에서 MOV W0, #1을 실행하면 X0는 0x0000000000000001이 된다. W 레지스터에 쓰면 상위 32bit가 0으로 바뀌기 때문이다.

A64 명령어도 인코딩 길이는 32bit다. 64bit CPU라는 말과 64bit 길이의 명령어는 별개의 개념이다.

## 3. 32bit 명령어 해석

MIPS32의 기본 명령어는 대표적으로 R-Type, I-Type, J-Type으로 구분한다.

```text
R-Type  [ opcode 6 ][ rs 5 ][ rt 5 ][ rd 5 ][ shamt 5 ][ funct 6 ]
I-Type  [ opcode 6 ][ rs 5 ][ rt 5 ][       immediate 16         ]
J-Type  [ opcode 6 ][             target index 26               ]
```

| 형식 | 예시 | 주요 용도 |
|---|---|---|
| R-Type | addu $2, $3, $4 | 레지스터 값끼리 연산 |
| I-Type | addiu $2, $3, 5 | 명령어에 포함된 상수 사용 |
| I-Type | lw, sw, beq | 메모리 접근 및 조건 분기 |
| J-Type | j, jal | 실행 위치 이동 |

같은 32bit라도 용도에 따라 비트 배치가 다르다. 32개의 레지스터를 구분하려면 5bit가 필요하다.

### ADDU 명령어를 직접 해석

0x00641021을 이진수로 변환하고 R-Type 형식에 맞춰 나누면 다음과 같다.

```text
000000 | 00011 | 00100 | 00010 | 00000 | 100001
opcode     rs      rt      rd    shamt   funct
```

| 필드 | 값 | 의미 |
|---|---|---|
| opcode | 000000 | SPECIAL 명령어 그룹 |
| rs | 00011 (3) | 첫 번째 입력 R3 |
| rt | 00100 (4) | 두 번째 입력 R4 |
| rd | 00010 (2) | 결과를 기록할 R2 |
| shamt | 00000 | 이 명령어에서는 0 |
| funct | 100001 | ADDU 연산 |

Control Unit은 opcode와 funct를 해석하고, R3와 R4의 값을 ALU에 전달하도록 제어한다. ALU가 계산한 결과는 R2에 저장된다.

ADDU는 32bit 덧셈을 수행하고 signed overflow 예외를 발생시키지 않는다. ADD는 signed overflow가 발생할 수 있다는 차이가 있다.

여기서 7과 5는 명령어의 비트에 들어 있는 값이 아니라 레지스터에 저장된 값이다. 같은 기계어라도 R3, R4의 값이 달라지면 결과가 달라진다.

### Immediate와 바이트 순서

I-Type의 addiu $2, $3, 5는 두 번째 입력값 5를 명령어 자체에서 가져온다. 음수 immediate도 표현할 수 있다. 예를 들어 16bit의 0xFFF0은 ADDIU에서 sign extension을 거쳐 32bit의 0xFFFFFFF0(-16)으로 사용된다. ANDI/ORI처럼 zero extension을 사용하는 명령어도 있으므로 명세의 규칙을 확인해야 한다.

기계어 0x00641021을 메모리에 저장할 때도 바이트 순서를 확인해야 한다.

| Endian | 낮은 주소부터 저장되는 바이트 |
|---|---|
| Little-endian | 21 10 64 00 |
| Big-endian | 00 64 10 21 |

32bit 수치가 같아도 메모리 덤프의 바이트 배열은 달라질 수 있다.

## 4. Addressing Mode와 Load/Store

연산에 필요한 값을 어디에서 가져오는지, 메모리에 접근한다면 주소를 어떻게 계산하는지에 따라 방식이 나뉜다.

| 방식 | MIPS 예시 | 의미 |
|---|---|---|
| Register | addu $2, $3, $4 | 레지스터 값 사용 |
| Immediate | addiu $2, $3, 5 | 명령어 속 상수 사용 |
| Base + Offset | lw $2, 4($3) | 레지스터에 오프셋을 더해 주소 계산 |
| PC-relative | beq $2, $3, label | PC를 기준으로 분기 위치 계산 |
| Register-indirect | jr $31 | 레지스터 값으로 실행 위치 이동 |

ARM에서도 비슷한 방식으로 주소를 계산한다.

```asm
LDR W1, [X0, #4]
```

X0=0x2000이고 0x2004에 32bit 값 12가 저장되어 있다면, CPU는 X0+4=0x2004에서 4byte를 읽어 W1에 12를 저장한다. 이 예제는 정상 접근이 가능한 일반 메모리를 가정한다. MMU를 사용하는 환경에서는 계산된 주소와 실제 물리 주소가 다를 수 있다.

분기 주소의 세부 인코딩 규칙과 고전 MIPS의 delay slot은 ISA 버전에 따라 확인해야 한다.

## 5. 디버거에서 확인할 항목

TRACE32와 같이 명령어 단위 실행을 지원하는 디버거에서는 실행 전후의 PC, 레지스터, 메모리를 확인할 수 있다.

| 확인 항목 | 확인할 내용 |
|---|---|
| PC / 기계어 | 실행하려던 명령어가 맞는가? |
| 입력 레지스터 | 연산에 필요한 값이 맞는가? |
| 유효 주소 | Base와 Offset으로 계산한 주소가 맞는가? |
| 결과 레지스터 / 메모리 | 예상한 위치에 예상한 값이 기록됐는가? |

명령어 단위 디버깅은 보통 Fetch, Decode, ALU 내부 신호를 각각 멈추는 것이 아니라 명령어가 실행된 결과를 관찰하는 방식이다. 내부 하드웨어 동작을 분석하려면 지원되는 RTL 시뮬레이션이나 에뮬레이션 등의 관측 기능이 필요하다.

다음 글에서는 Load, Add, Store가 연속해서 실행될 때 상태가 어떻게 변하는지 살펴본다.

## 함께 읽기

- [CPU 명령어 실행 사이클과 Reference Model](/notes/instruction-execution-and-validation/)
- [ARM과 x86의 ISA 비교](/notes/isa-arm-x86-silicon-validation/)
- [컴퓨터 실행 모델: 폰 노이만, 스택 머신, 데이터 플로우](/notes/execution-models-von-neumann-stack-dataflow/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A, Rev. 3.00 (대학 공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [Arm — Registers in AArch64 state](https://support.arm.com/documentation/100076/0100/Instruction-Set-Overview/Overview-of-AArch64-state/Registers-in-AArch64-state?lang=en)
- [Arm — LDR (immediate)](https://support.arm.com/documentation/ddi0602/2022-12/Base-Instructions/LDR--immediate---Load-Register--immediate--)
