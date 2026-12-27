---
title: "CPU는 어떤 상태를 관리하는가? — Architectural State와 Instruction Encoding"
description: "MIPS로 명령어의 비트 구조를 이해하고 AArch64의 레지스터, 주소 계산, 디버거 상태 판독과 Silicon Validation에 연결한다."
date: "2026-12-28"
topic: "architecture"
tags: ["ISA", "MIPS", "ARM", "Instruction Encoding", "Silicon Validation", "Debugging"]
lang: ko
draft: false
---

> CPU의 동작을 검증하려면 먼저 어떤 입력이 주어졌고, 어떤 상태가 바뀌어야 하는지 알아야 한다. ISA는 그 판단의 기준이다.
>
> 이 글은 공개 ISA 명세를 바탕으로 한 개념 학습 노트다. 모든 주소와 실행 결과는 설명용 가상 예제이며 특정 제품의 설계나 실측 결과가 아니다.

## 1. ISA는 CPU가 지켜야 할 계약이다

프로그램이 CPU에 덧셈을 요청했을 때 결과 레지스터에는 어떤 값이 들어가야 할까? Load 명령어는 몇 바이트를 읽어야 할까? 잘못된 주소로 접근하면 어떻게 처리해야 할까?

ISA(Instruction Set Architecture)는 소프트웨어가 기대할 수 있는 명령어의 의미와 프로그래머에게 보이는 상태를 정의한다. Microarchitecture는 그 약속을 지키기 위한 내부 구현이다.

| 구분 | ISA / Architectural State | Microarchitecture |
|---|---|---|
| 핵심 질문 | 무엇이 일어나야 하는가? | 어떻게 일어나게 만드는가? |
| 예시 | GPR, PC, 상태 플래그, 명령어 의미 | ALU, 파이프라인, 내부 큐, 물리 레지스터 |
| 검증 | 명세와 관찰 결과의 일치 | 내부 동작, 타이밍, 성능 |

같은 ISA를 지원하는 두 CPU도 내부 구조와 클록당 처리량이 다를 수 있다. 하지만 해당 ISA와 설정에서 동일한 입력에 대해 정의된 결과를 만들어야 한다. 캐시나 예측기처럼 내부 상태도 타이밍과 관찰 가능한 동작에 영향을 줄 수 있지만, 명령어의 논리적 상태와는 구분해서 생각한다.

검증의 출발점은 다음 관계다.

```text
실행 전 상태 + 명령어 + 입력
             │
             ▼ CPU / Reference Model
       실행 후 상태 또는 예외
```

## 2. Architectural State: 무엇을 관찰할 것인가?

MIPS32의 기본 정수 실행 모델과 AArch64를 비교해 보자.

| 항목 | MIPS32 (고전적 기본 ISA) | AArch64 |
|---|---|---|
| 범용 레지스터 | 32개의 32bit GPR | X0~X30 (64bit), W0~W30 (하위 32bit) |
| Zero register | R0 (항상 0) | XZR / WZR |
| Stack Pointer | R29 (ABI 관례) | SP (현재 선택된 스택 포인터) |
| Return address | R31 (일반적인 호출 규약) | X30 (Link Register) |
| Program Counter | PC | PC (일반 GPR 아님) |
| 조건·예외 상태 | CP0 등 아키텍처 정의 상태 | PSTATE, ELR_ELx, ESR_ELx 등 |

ABI는 함수 인자, 반환값, 스택 사용 등의 소프트웨어 규약이다. ISA가 제공하는 레지스터와 ABI가 정한 용도를 혼동하면 안 된다.

### AArch64에서 W와 X를 구분해야 하는 이유

W0와 X0는 서로 별개의 레지스터가 아니다. 같은 레지스터를 32bit와 64bit로 접근하는 이름이다. W 레지스터에 결과를 기록하면 대응하는 X 레지스터의 상위 32bit는 0이 된다.

```text
실행 전 X0 = 0x12345678FFFFFFFF
MOV W0, #1
실행 후 X0 = 0x0000000000000001
```

32bit 연산을 사용한 코드가 64bit 주소나 데이터를 의도치 않게 잘라내는 경우를 조사할 때 중요한 규칙이다. 64bit CPU라고 해서 모든 명령어가 64bit 데이터만 처리하는 것은 아니다. A64 명령어의 인코딩 길이는 32bit다.

## 3. Instruction Encoding: 32bit 숫자가 명령어가 되는 과정

CPU는 어셈블리 문자열이 아니라 명령어 비트를 인출해 해석한다. 어셈블리의 일부 표기는 실제 인코딩의 별칭 또는 여러 명령어로 확장되는 의사 명령어일 수도 있다.

MIPS32의 고전적인 명령어 인코딩은 필드가 규칙적으로 구성되어 있어 학습하기 좋다.

```text
R-Type  [ opcode 6 ][ rs 5 ][ rt 5 ][ rd 5 ][ shamt 5 ][ funct 6 ]
I-Type  [ opcode 6 ][ rs 5 ][ rt 5 ][       immediate 16         ]
J-Type  [ opcode 6 ][             target index 26               ]
```

| 형식 | 예시 | 역할 |
|---|---|---|
| R-Type | ADDU r2, r3, r4 | 레지스터 연산 |
| I-Type | ADDIU r2, r3, -16 | 즉시값 연산 |
| I-Type | LW / SW / BEQ | 메모리 접근, 조건 분기 |
| J-Type | J / JAL | 점프 및 함수 호출 |

32개 레지스터를 선택하려면 5bit가 필요하다. 다만 R-Type이라고 모두 세 레지스터를 연산에 사용하거나 I-Type이라고 항상 rt에 결과를 쓰는 것은 아니다.

### 예제: 실제 명령어 비트를 해석하기

MIPS32의 `addu $2, $3, $4`를 인코딩하면 다음과 같다.

```text
000000 | 00011 | 00100 | 00010 | 00000 | 100001
opcode     rs      rt      rd    shamt   funct
           3       4       2

Instruction word = 0x00641021
```

opcode와 funct가 연산을 정하고, rs/rt/rd가 사용할 레지스터를 지정한다. R3=7, R4=5라면 정상 실행 후 R2=12가 된다.

명령어의 수치 표현과 메모리 바이트 배열은 구분해야 한다. 위 32bit word를 little-endian으로 저장하면 낮은 주소부터 `21 10 64 00`이다. Big-endian이라면 `00 64 10 21`이다. 바이너리를 읽을 때 대상 ISA의 실제 바이트 순서를 확인해야 한다.

### Immediate와 Sign Extension

```asm
addiu $29, $29, -16   # 0x27BDFFF0
```

16bit immediate인 0xFFF0은 signed 값 -16이다. ADDIU는 이 값을 sign-extend하여 더하며, signed overflow trap을 발생시키지 않는다. 반면 ANDI/ORI 등의 immediate는 zero-extension을 사용한다. 명령어 이름만 보고 확장 규칙을 추정해서는 안 된다.

예를 들어 R29=0x8000이면 결과는 0x7FF0이다. 스택 프레임을 확보하기 위해 SP를 줄이는 코드에서 이런 형태의 연산을 만날 수 있다.

## 4. Addressing Mode: CPU는 어디에서 값을 가져오는가?

주소 계산과 계산에 사용되는 값을 구분해야 한다.

| 방식 | MIPS 예시 | AArch64 예시 | 의미 |
|---|---|---|---|
| Register | addu r2, r3, r4 | ADD W2, W3, W4 | 레지스터 값끼리 계산 |
| Immediate | addiu r2, r3, 16 | ADD W2, W3, #16 | 명령어에 포함된 상수 사용 |
| Base + Offset | lw r2, 4(r3) | LDR W2, [X3, #4] | 계산한 메모리 주소에서 읽기 |
| PC-relative | beq r2, r3, label | B.EQ label | PC 기준 분기 주소 계산 |
| Register-indirect | jr r31 | RET | 레지스터 값에 따른 제어 이동 |

MIPS의 고전적 BEQ 대상 주소는 PC+4에 sign-extend된 16bit offset을 4배 해 더한 값이다. J/JAL의 대상 주소는 PC+4의 상위 4bit와 26bit target index를 왼쪽으로 2bit 이동한 값을 결합한다. 고전적 MIPS에는 branch delay slot도 있으므로 분기 직후 명령어 처리까지 실제 ISA 버전을 확인해야 한다. A64의 분기 인코딩 및 기준 주소는 다르다.

### C 포인터에서 실제 메모리 주소까지

다음은 X0가 유효하고 정렬된 배열 시작 주소 0x2000을 갖는다고 가정한 A64 예다.

```asm
LDR W1, [X0, #4]
```

| 단계 | 기대값 |
|---|---|
| Base register X0 | 0x2000 |
| Byte offset | 4 |
| 계산된 유효 주소 | 0x2004 |
| Access width | 4 bytes |
| 결과 | 해당 32bit 값을 W1에 적재 |

유효 주소는 MMU를 쓰는 환경의 실제 물리 주소와 다를 수 있다. CPU의 주소 변환, 접근 권한, 메모리 속성은 별도로 확인한다. A64의 LDR immediate는 인코딩 형식에 따라 오프셋이 스케일되거나 base register writeback을 동반할 수 있으므로 디스어셈블 결과와 명세를 함께 읽는다.

## 5. Silicon Validation: 디버거에서 무엇부터 볼 것인가?

실제 테스트에서 예상한 값과 관찰한 값이 다르다면 아래와 같이 원인을 나눈다.

| 관찰 대상 | 확인할 질문 |
|---|---|
| PC / instruction word | 실행하려던 명령어가 맞는가? |
| Source register | 입력값과 레지스터 폭이 맞는가? |
| Effective address | 올바른 base, offset, 주소 변환인가? |
| Destination / Memory | 명령어에 정의된 위치와 폭에 결과가 반영됐는가? |
| Exception state | 정렬, 접근 권한, 변환 또는 정의되지 않은 명령어 문제가 있는가? |

AArch64에서 예외가 발생하면 해당 예외 레벨과 유형에 따라 ELR_ELx, ESR_ELx, FAR_ELx 등의 정보를 확인할 수 있다. FAR은 모든 예외에서 유효한 주소를 제공하지 않으며 ESR의 예외 분류와 유효성 정보를 함께 해석해야 한다.

IP 레지스터나 DMA 버퍼를 다루는 경우에는 CPU 명령어가 올바르게 실행되었는지와 장치가 요청을 처리했는지를 분리한다. 일반 메모리와 MMIO의 속성, 접근 폭, 정렬, 장치 명세가 다르면 동일한 포인터 접근처럼 보여도 다른 결과가 나타날 수 있다.

## 정리

- ISA는 명령어의 의미와 관찰 가능한 상태를 정의한다.
- 명령어 비트에서 연산 종류, 레지스터, immediate를 식별한다.
- 레지스터 폭, sign extension, endian, addressing mode는 디버깅에 직접 영향을 준다.
- 상태가 잘못된 지점부터 추적하면 소프트웨어 입력 문제와 하드웨어 동작 가설을 분리할 수 있다.

다음 편에서는 명령어 하나가 인출되고 실행되어 레지스터·메모리·PC의 변화를 만드는 흐름을 살펴본다.

## 함께 읽기

- [CPU는 명령어를 어떻게 실행하는가? — Instruction Execution Cycle과 Silicon Validation](/notes/instruction-execution-and-validation/)

- [ISA를 이해하면 프로세서가 보인다: ARM과 x86, 그리고 Silicon Validation](/notes/isa-arm-x86-silicon-validation/)
- [명령어와 데이터는 SoC에서 어떻게 실행될까?](/notes/execution-models-von-neumann-stack-dataflow/)

## 참고 자료

- [Arm — Registers in AArch64 state](https://support.arm.com/documentation/100076/0100/Instruction-Set-Overview/Overview-of-AArch64-state/Registers-in-AArch64-state?lang=en)
- [Arm — A64 other registers](https://support.arm.com/documentation/102374/0103/Registers-in-AArch64---other-registers)
- [Arm — LDR (immediate)](https://support.arm.com/documentation/ddi0602/2022-12/Base-Instructions/LDR--immediate---Load-Register--immediate--)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A, Rev. 3.00 (대학 공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [Linux Kernel — Bus-Independent Device Accesses](https://docs.kernel.org/driver-api/device-io.html)
