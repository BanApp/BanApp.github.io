---
title: "CPU Datapath와 Control Unit"
description: "논리게이트, MUX, ALU, Register File의 동작부터 CPU 내부의 데이터 경로와 제어 신호까지 정리한다."
date: "2026-12-29"
topic: "architecture"
tags: ["Computer Architecture", "Datapath", "Control Unit", "MUX", "ALU", "RTL"]
lang: ko
draft: false
---

앞 글에서 CPU가 기계어를 읽고 해석하는 과정을 살펴봤다. 이번에는 해석한 명령어를 실행하기 위해 CPU 내부의 회로가 어떻게 연결되는지 정리한다. MIPS의 단순한 정수 실행 구조를 예로 들고, 논리회로의 기초부터 시작한다.

> 아래 회로와 계산은 원리를 설명하기 위한 교육용 모델이다. 특정 상용 CPU의 내부 설계나 실측 결과가 아니다.

## 1. Datapath와 Control Logic

```asm
addu $2, $3, $4
```

이 명령어를 실행하려면 CPU는 R3와 R4를 읽고, ALU에서 두 값을 더한 다음 R2에 결과를 저장해야 한다.

- **Datapath:** 레지스터, ALU, MUX 등 데이터가 이동하고 연산되는 회로
- **Control Logic:** 어떤 입력을 선택하고 어떤 연산을 수행하며 어디에 저장할지 정하는 회로

```text
               Instruction
                    │
                    ▼
               Control Unit
         제어 신호 │       │ 제어 신호
                   ▼       ▼
Register File ──► MUX ──► ALU ──► 결과
      ▲                            │
      └────────────────────────────┘
```

Control Unit이 덧셈을 선택하더라도 실제 덧셈은 ALU가 수행한다. 이 차이가 중요하다.

## 2. 논리게이트에서 실제 연산까지

디지털 회로에서는 전압 범위를 논리값 0과 1로 해석한다. 논리게이트는 입력된 논리값을 규칙에 따라 출력한다.

| 논리게이트 | 출력이 1인 조건 |
|---|---|
| AND | 두 입력이 모두 1 |
| OR | 두 입력 중 하나 이상이 1 |
| XOR | 두 입력이 서로 다름 |
| NOT | 입력이 0 |

예를 들어 1bit 두 개를 더하는 Half Adder(반가산기)는 XOR과 AND로 구현할 수 있다.

| A | B | Sum (XOR) | Carry (AND) |
|---:|---:|---:|---:|
| 0 | 0 | 0 | 0 |
| 0 | 1 | 1 | 0 |
| 1 | 0 | 1 | 0 |
| 1 | 1 | 0 | 1 |

마지막 줄에서 1+1=2가 이진수 10으로 표현되는 것을 볼 수 있다. Sum은 하위 비트, Carry는 다음 자리로 올라가는 비트다.

여러 비트를 더할 때는 이전 비트의 Carry도 입력으로 받는 Full Adder(전가산기) 등을 이용한다. ALU는 이러한 산술 회로와 AND, OR 같은 논리 연산 회로를 포함하고, 제어 신호에 따라 필요한 연산을 수행한다.

## 3. MUX: 원하는 입력을 선택하는 회로

MUX(Multiplexer)는 여러 입력 중 하나를 선택해 출력하는 회로다.

처음에는 OR 게이트와 비슷해 보이지만, OR는 입력들을 논리 연산으로 합치고 MUX는 특정 입력을 값에 상관없이 전달한다.

| A | B | OR 출력 | MUX가 A를 선택 | MUX가 B를 선택 |
|---:|---:|---:|---:|---:|
| 0 | 0 | 0 | 0 | 0 |
| 0 | 1 | 1 | 0 | 1 |
| 1 | 0 | 1 | 1 | 0 |
| 1 | 1 | 1 | 1 | 1 |

예를 들어 A=1, B=0일 때 B의 값이 필요한 상황이라면 출력은 0이어야 한다. OR만으로는 0을 얻을 수 없다.

2:1 MUX는 데이터 입력 A, B와 선택 신호 S를 갖는다.

```text
A ───────► AND ──┐
            ▲     │
S ──► NOT ──┘     ├──► OR ──► Y
                  │
B ───────► AND ──┘
            ▲
S ──────────┘
```

동작을 식으로 표현하면 Y=(A AND NOT S) OR (B AND S)이다.

- S=0: A 경로의 AND는 A를 그대로 전달하고 B 경로의 AND는 0을 출력
- S=1: B 경로의 AND는 B를 그대로 전달하고 A 경로의 AND는 0을 출력

마지막 OR 게이트는 선택된 경로의 값만 남겨 전달한다. S는 논리게이트가 아니라 어느 경로를 선택할지 지정하는 1bit 신호선이다.

C언어로 동작을 표현하면 다음과 같다.

```c
uint32_t y = select ? b : a;
```

Verilog에서는 다음과 같이 표현할 수 있다.

```verilog
module mux2 (
    input  wire [31:0] a,
    input  wire [31:0] b,
    input  wire        s,
    output wire [31:0] y
);
    assign y = s ? b : a;
endmodule
```

32bit MUX는 개념적으로 같은 선택 신호를 공유하는 1bit MUX 32개를 병렬 연결한 구조다. 실제 합성 및 회로 구현에서는 다른 형태의 논리회로나 전송 게이트 등을 사용할 수 있다.

### CPU에서 MUX를 사용하는 이유

다음 두 명령어는 모두 ALU에서 덧셈을 수행한다.

```asm
addu  $2, $3, $4  # R2 = R3 + R4
addiu $2, $3, 5   # R2 = R3 + 5
```

첫 번째 명령어는 R4를 두 번째 입력으로 사용하고, 두 번째 명령어는 Immediate 5를 사용한다.

```text
R3 ───────────────────────► ALU 입력 A

R4 ────────────┐
               ├──► MUX ──► ALU 입력 B
Immediate ─────┘      ▲
                     ALUSrc
```

ALUSrc는 교육용 Datapath에서 사용하는 제어 신호 이름이다. 레지스터 입력을 사용할 때는 0, Immediate를 사용할 때는 1로 설정한다. 하나의 ALU를 여러 명령어에서 재사용할 수 있는 이유다.

## 4. Register File과 Clock

Register File은 여러 레지스터를 모아서 읽고 쓸 수 있도록 구성한 회로다. 일반적인 교육용 MIPS Register File은 두 값을 동시에 읽는 포트 두 개와 결과를 기록하는 포트 한 개를 갖는다.

```text
Read register 1 = 3 ──┐
Read register 2 = 4 ──┴──► Register File ──► 7, 5 ──► ALU
                                ▲                       │
Write register = 2 ─────────────┤                       │
RegWrite = 1 ───────────────────┤                       │
Write data = 12 ────────────────┴───────────────────────┘
```

R3=7, R4=5이고 addu $2, $3, $4를 실행하면 기대 결과는 R2=12다. RegWrite는 레지스터 쓰기를 허용하는 제어 신호다. MIPS의 R0은 항상 0이므로 R0을 대상으로 하는 쓰기는 상태를 바꾸지 않는다.

여기서는 두 종류의 회로를 구분할 필요가 있다.

| 종류 | 특징 | 예시 |
|---|---|---|
| 조합논리회로 | 현재 입력에 따라 출력이 결정됨 | AND, MUX, ALU, Decoder |
| 순차논리회로 | 이전 상태를 기억함 | Flip-Flop, Register, PC |

Flip-Flop은 대표적인 1bit 상태 저장 회로다. 여러 개를 이용해 여러 비트의 값을 저장하고, 클록에 맞춰 상태를 갱신할 수 있다.

ALU와 MUX는 입력이 바뀌면 전파 지연 후 출력이 바뀌는 조합회로다. 단순한 동기식 CPU 모델에서는 레지스터와 PC가 클록 에지에서 다음 상태를 받아들인다. 그러므로 한 사이클 안에 데이터가 안정될 수 있도록 클록 주기를 설정해야 한다.

## 5. Control Unit과 제어 신호

3주차의 기계어 0x00641021(addu $2, $3, $4)을 해석하면 opcode와 funct가 덧셈을 지정하고, rs/rt/rd가 레지스터 번호를 지정한다.

Control Unit은 이 정보를 해석해 Datapath를 제어한다.

| 신호 | 역할 | 예 |
|---|---|---|
| RegDst | 결과 레지스터 번호 선택 | R-Type에서 rd |
| ALUSrc | ALU의 두 번째 입력 선택 | 레지스터 또는 Immediate |
| ALUControl | ALU의 연산 선택 | ADD, SUB, AND |
| RegWrite | 레지스터 쓰기 허용 | 1이면 쓰기 허용 |
| MemRead / MemWrite | 데이터 메모리 읽기·쓰기 요청 | Load / Store |
| MemtoReg | 레지스터에 기록할 값 선택 | ALU 결과 또는 메모리 읽기 결과 |
| Branch | 조건 분기 경로 활성화 | 조건을 확인해 다음 PC 선택 |

하드웨어 구현에 따라 신호 이름과 구성은 다를 수 있다. 위 표는 기본 Datapath의 신호를 예로 든 것이다.

Decoder는 비트 패턴을 해석해 제어에 필요한 결과를 만드는 논리회로다. 예를 들어 opcode와 funct가 ADDU를 나타낸다면 ALUControl을 덧셈으로 설정한다. 실제 ALUControl의 비트값은 ISA가 아니라 CPU 구현에서 정하는 내부 규칙이다.

## 6. 하드웨어 디버깅에서의 활용

ADDU를 실행한 결과가 12가 아니라 5라면 먼저 디버거에서 입력 레지스터와 기계어, 결과 레지스터가 정상인지 확인한다.

그 이후 내부 신호를 볼 수 있는 RTL 시뮬레이션이나 에뮬레이션 환경이라면 다음과 같은 가설을 확인할 수 있다.

- ALU에 실제로 7과 5가 전달됐는가?
- MUX에서 올바른 입력을 선택했는가?
- ALUControl이 덧셈을 지정했는가?
- RegWrite와 결과 레지스터 번호가 맞는가?

TRACE32와 같은 명령어 단위 디버거에서 이러한 내부 신호까지 모두 확인할 수 있는 것은 아니다. 관찰 가능한 레지스터 상태로 범위를 좁힌 뒤, 지원되는 하드웨어 관측 환경에서 가설을 검증하는 방식이다.

다음 글에서는 동일한 Datapath로 ADD, Load, Store, Branch가 어떻게 실행되는지 살펴본다.

## 함께 읽기

- [CPU 명령어 인코딩과 레지스터 상태 변화](/notes/architectural-state-and-instruction-encoding/)
- [CPU 명령어 실행 사이클과 Reference Model](/notes/instruction-execution-and-validation/)
- [Single-cycle CPU의 명령어 실행 구조](/notes/single-cycle-cpu-datapath/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573)
- [MIT OCW — Computation Structures](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A (공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
