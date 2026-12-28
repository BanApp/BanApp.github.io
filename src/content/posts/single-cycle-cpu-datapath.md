---
title: "Single-cycle CPU의 명령어 실행 구조"
description: "ADD, Load, Store, Branch의 데이터 경로와 제어 신호를 비교하고 클록 및 하드웨어 검증과 연결한다."
date: "2026-12-29"
topic: "architecture"
tags: ["Computer Architecture", "MIPS", "Single-cycle", "Datapath", "Control Signal", "Silicon Validation"]
lang: ko
draft: false
---

앞 글에서는 ALU, MUX, Register File이 어떤 역할을 하는지 정리했다. 이번에는 이 회로들을 연결해 동일한 CPU가 서로 다른 명령어를 어떻게 처리하는지 살펴본다.

> MIPS32의 단순한 정수 Datapath를 바탕으로 한 학습용 예제다. 아래 상태, 주소, 시간은 가정한 값이며 실제 CPU에서 측정한 수치가 아니다.

## 1. 동일한 하드웨어로 여러 명령어 실행

기본 Datapath에서는 ALU 입력을 선택하는 MUX와 레지스터에 저장할 결과를 선택하는 MUX가 필요하다.

```text
R[rs] ───────────────────────────► ALU 입력 A

R[rt] ─────┐
           ├─► MUX ──────────────► ALU 입력 B
Immediate ─┘    ▲
              ALUSrc (Control Unit)

ALU 결과 ───────────────────────┐
    │                           ├─► MUX ──► Register File
    └─► Data Memory ──► 읽은 값 ┘    ▲
                                    MemtoReg (Control Unit)
```

첫 번째 MUX는 ALU의 두 번째 피연산자를 선택한다. 두 번째 MUX는 ALU 결과 또는 메모리에서 읽은 값을 선택한다.

명령어마다 별도의 CPU를 사용하는 것이 아니라 Control Unit이 제어 신호를 변경해 동일한 회로를 다른 방식으로 사용한다.

## 2. Load → 연산 → Store

메모리에 저장된 7을 읽어 5를 더하고 다음 위치에 저장하는 프로그램을 생각해 보자.

```asm
0x1000  lw    $3, 0($5)
0x1004  addiu $4, $0, 5
0x1008  addu  $2, $3, $4
0x100C  sw    $2, 4($5)
```

초기 조건은 R5=0x2000, Mem32[0x2000]=7, Mem32[0x2004]=0이다. R0은 항상 0이다. 정렬되고 정상적으로 접근할 수 있는 일반 메모리를 가정한다.

### LW: 메모리에서 값 읽기

```asm
lw $3, 0($5)
```

ALU가 R5+0=0x2000을 계산한다. 데이터 메모리에서 4byte를 읽은 뒤 결과를 R3에 저장한다.

```text
R5(0x2000) + Immediate(0)
                │
                ▼ ALU: 주소 계산
             0x2000
                │
                ▼ Memory Read
                7
                │
                ▼ Writeback MUX: 메모리 결과 선택
              R3 = 7
```

LW에서는 ALU가 계산한 0x2000 자체가 레지스터에 기록되는 것이 아니다. 계산된 주소에서 읽은 7이 기록된다. 이를 위해 MemtoReg가 메모리 결과를 선택한다.

### ADDIU / ADDU: 레지스터 연산

```asm
addiu $4, $0, 5
addu  $2, $3, $4
```

ADDIU는 Immediate를 부호 확장하여 R0의 값 0과 더하고 R4에 5를 기록한다.

ADDU는 R3=7과 R4=5를 읽어 ALU에서 더하고 R2에 12를 저장한다. 데이터 메모리는 접근하지 않는다.

```text
R3 = 7 ───────────┐
                  ├──► ALU (+) ──► Writeback MUX ──► R2 = 12
R4 = 5 ──► MUX ───┘
```

이때 입력 MUX는 레지스터를, 출력 MUX는 ALU 결과를 선택한다.

### SW: 메모리에 값 기록

```asm
sw $2, 4($5)
```

ALU는 R5+4=0x2004를 계산하고 R2의 값 12를 해당 주소에 저장한다.

```text
R5 = 0x2000 + Immediate(4)
                │
                ▼ ALU: 주소 계산
            0x2004 ───► Data Memory
                           ▲
R2 = 12 ───────────────────┘
```

여기서 주소와 저장할 데이터는 서로 다른 경로를 사용한다. ALU의 결과는 주소이고, 메모리에 기록할 값은 R2에서 가져온다.

SW는 일반 레지스터에 결과를 쓰지 않으므로 RegWrite=0이다.

### 명령어별 기대 상태

| PC | 실행 명령어 | 실행 결과 | 다음 PC |
|---|---|---|---|
| 0x1000 | lw $3, 0($5) | R3=7 | 0x1004 |
| 0x1004 | addiu $4, $0, 5 | R4=5 | 0x1008 |
| 0x1008 | addu $2, $3, $4 | R2=12 | 0x100C |
| 0x100C | sw $2, 4($5) | Mem32[0x2004]=12 | 0x1010 |

위 표는 정상적인 ISA 실행 결과다. 실제 CPU의 Store Buffer나 Cache가 있다면 다른 코어 또는 외부 장치에서 그 값이 관찰되는 시점은 별도로 고려해야 한다.

## 3. Branch와 Jump: 다음 PC 결정

지금까지는 명령어가 4byte이므로 PC+4를 사용했다. 조건 분기에서는 PC를 다른 주소로 변경할 수 있다.

```asm
beq $2, $0, target
```

BEQ는 두 레지스터의 값이 같은 경우 분기한다. 교육용 CPU에서는 ALU로 두 값을 빼고 그 결과가 0인지 확인하는 방법을 사용할 수 있다.

```text
R2 ─┐
    ├──► ALU (SUB / 비교) ──► Zero
R0 ─┘                           │
                                ▼
                         Branch AND Zero
                                │
                                ▼
PC + 4 ────────────────────┐    MUX ──► 선택된 다음 실행 주소
Branch Target ─────────────┴────▲
```

예를 들어 BEQ가 0x1010에 있고 분기 목적지가 0x1020이라면, 고전 MIPS32의 분기 목적지는 PC+4에 부호 확장된 Immediate를 4배 한 값을 더해 계산한다. 이 예제의 Immediate는 3이다.

- R2가 0이면 분기 목적지 0x1020으로 제어 이동
- R2가 0이 아니면 순차 경로 진행

이 그림은 다음 실행 경로를 선택하는 기본 원리를 보여준다. 고전 MIPS32에서는 BEQ 다음에 위치한 Delay Slot 명령어(0x1014)가 실행된 후 실제 분기 목적지로 이동한다. 분기되지 않으면 Delay Slot 이후 0x1018에서 이어진다. 이 부분은 실제 ISA 버전과 구현 범위에 맞춰 처리해야 한다.

J는 조건 비교 없이 명령어에 지정된 점프 목적지로 이동한다. 고전 MIPS의 J/JAL 목적지는 PC+4의 상위 비트와 명령어에 포함된 target index를 조합해 계산한다. JAL은 복귀 주소도 기록한다.

## 4. 명령어별 Control Signal

앞의 실행 과정을 표로 정리하면 다음과 같다.

| 명령어 | ALUSrc | ALU 연산 | RegDst | RegWrite | MemRead | MemWrite | MemtoReg | Branch |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| ADDU | 0 | ADD | 1 | 1 | 0 | 0 | 0 | 0 |
| ADDIU | 1 | ADD | 0 | 1 | 0 | 0 | 0 | 0 |
| LW | 1 | ADD | 0 | 1 | 1 | 0 | 1 | 0 |
| SW | 1 | ADD | X | 0 | 0 | 1 | X | 0 |
| BEQ | 0 | SUB (비교) | X | 0 | 0 | 0 | X | 1 |

이 표는 기본 MIPS Datapath의 한 가지 구현 예시다. ALUSrc는 0이면 레지스터, 1이면 Immediate를 선택한다. RegDst는 0이면 rt, 1이면 rd를 선택한다. MemtoReg는 0이면 ALU 결과, 1이면 메모리 읽기 결과를 선택한다. X는 해당 명령어의 결과에 영향을 주지 않는 Don't Care다.

예를 들어 ADDU와 LW는 ALU에서 덧셈을 수행한다는 공통점이 있지만 ALU 결과의 용도는 다르다.

- ADDU: 덧셈 결과가 레지스터에 저장할 데이터
- LW: 덧셈 결과가 메모리에서 읽을 주소

CPU 내부의 제어 신호를 이해할 때는 신호값을 외우기보다는 왜 해당 신호가 필요한지 이해하는 것이 중요하다.

## 5. Single-cycle 구조와 클록 주기

Single-cycle CPU는 한 명령어의 동작을 한 클록 안에 완료하는 구조다. Fetch, Decode, Execute, Memory, Writeback이 다섯 클록이라는 뜻은 아니다.

예를 들어 다음과 같은 경로 지연을 가정해 보자.

| 명령어 | 가상의 경로 지연 |
|---|---:|
| ADDU | 3ns |
| BEQ | 4ns |
| SW | 5ns |
| LW | 6ns |

단순하게 보면 가장 오래 걸리는 LW까지 한 클록에 처리하려면 클록 주기를 6ns 이상으로 잡아야 한다. 다른 타이밍 여유를 무시했을 때 6ns는 약 167MHz에 해당한다.

```text
ADDU   [■■■   ] 3ns
BEQ    [■■■■  ] 4ns
SW     [■■■■■ ] 5ns
LW     [■■■■■■] 6ns
       └────────┘
         1 Clock
```

실제 클록 주기는 회로의 임계 경로, 레지스터의 setup 및 clock-to-Q 지연, 클록 스큐 등 타이밍 조건을 고려한다.

ADDU가 더 짧은 시간에 계산을 끝내더라도 Single-cycle 구조에서는 다음 클록까지 기다려야 한다. 이 한계를 개선하는 방법 중 하나가 실행 단계를 나누는 Multi-cycle 구조나 여러 명령어의 실행 단계를 겹치는 Pipeline이다.

클록이 높다고 항상 전체 시스템 성능이 비례해서 좋아지는 것은 아니다. 메모리 대기 시간과 병렬 처리량도 영향을 준다.

## 6. Silicon Validation에서의 활용

CPU 또는 IP의 정상 동작을 확인할 때는 어떤 데이터를 어떤 하드웨어 경로로 전달하는지 이해해야 한다.

2절의 LW와 SW를 검증한다고 가정하면 다음처럼 조사 범위를 나눌 수 있다.

| 관찰한 문제 | 조사할 부분 |
|---|---|
| LW가 7 대신 0을 읽음 | 초기 데이터, Base/Offset, 접근 권한, 메모리 읽기 |
| 주소는 맞는데 목적 레지스터가 틀림 | 명령어 해석, 레지스터 번호, Writeback |
| SW의 결과가 예상 주소에 없음 | 저장 주소, 접근 폭, 저장할 데이터, 관찰 시점 |
| 특정 연산에서만 결과 오류 | 입력 피연산자, 연산 종류, 기대값의 폭 및 overflow 처리 |
| 주파수를 높일 때만 오류 | 동작 조건, 전력·클록, 타이밍 및 재현성 |

이 표는 원인 후보를 정리한 것이지, 결과만으로 특정 회로의 결함을 단정하는 방법은 아니다.

MMIO를 사용하는 드라이버도 Load/Store 명령어를 통해 장치 레지스터에 접근한다. 이 경우 CPU의 주소 계산과 메모리 요청이 맞는지, 장치가 그 요청에 대해 명세대로 동작했는지를 나누어 확인해야 한다. CPU의 Store가 끝났다고 장치의 작업까지 끝났다고 볼 수는 없다.

RTL 시뮬레이션이나 하드웨어 에뮬레이션에서 내부 신호 접근을 지원한다면 MUX 선택, ALU 입력과 출력, Write Enable, 메모리 요청을 확인할 수 있다. 실제 실리콘에서는 JTAG, 레지스터 덤프, 지원되는 Trace와 테스트 결과를 이용하여 관측 가능한 범위에서 원인을 좁힌다.

다음 단계에서는 이 실행 규칙을 C/C++ 시뮬레이터로 구현하고 같은 초기 조건의 기대 결과와 비교할 수 있다.

## 함께 읽기

- [CPU Datapath와 Control Unit](/notes/cpu-datapath-and-control-unit/)
- [CPU 명령어 실행 사이클과 Reference Model](/notes/instruction-execution-and-validation/)
- [CPU 명령어 인코딩과 레지스터 상태 변화](/notes/architectural-state-and-instruction-encoding/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A (공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [MIT OCW — Computation Structures: Instruction Execution](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/pages/c9/c9s1/)
- [Linux Kernel — Bus-Independent Device Accesses](https://docs.kernel.org/driver-api/device-io.html)
