---
title: "Multi-cycle CPU의 Datapath와 중간 레지스터"
description: "Single-cycle과 Multi-cycle의 차이, IR·MDR·A·B·ALUOut의 역할을 MIPS Load와 ADDU의 실행 순서로 정리한다."
date: "2027-01-01"
topic: "architecture"
tags: ["CPU", "MIPS", "Multi-cycle", "Datapath", "Register"]
lang: ko
draft: false
---

Single-cycle CPU는 Fetch부터 결과 저장까지 한 클록에 처리한다. Multi-cycle CPU는 명령어 실행을 여러 클록으로 나눈다. 같은 ISA를 실행하더라도 내부 회로의 구성과 필요한 클록 수는 달라질 수 있다.

## 1. 왜 여러 사이클로 나누는가?

Single-cycle CPU의 클록 주기는 가장 긴 명령어 경로를 만족해야 한다. 예를 들어 Load는 명령어 읽기, 레지스터 읽기, 주소 계산, 데이터 메모리 읽기, 레지스터 쓰기를 모두 거친다. ADDU처럼 짧은 경로만 필요한 명령어도 동일한 길이의 한 클록을 사용한다.

Multi-cycle CPU에서는 명령어 실행에 필요한 연산을 나누고, 각 단계의 결과를 중간 레지스터에 저장해 다음 클록에서 재사용한다.

```text
Single-cycle (명령어마다 한 클록)

| Fetch  Decode  ALU  Memory  Writeback |
<-------------- 한 클록 --------------->

Multi-cycle (Load 예시)

| Fetch | Decode | Address | Memory | Writeback |
  CLK 1   CLK 2    CLK 3     CLK 4    CLK 5
```

여기서는 명령어가 겹쳐 실행되지 않는 교육용 구조를 가정한다. 이후 학습할 Pipeline은 서로 다른 명령어의 단계가 겹쳐 실행된다는 점에서 다르다.

## 2. 하드웨어를 재사용하는 구조

예를 들어 하나의 ALU를 여러 클록에서 사용하는 방법이 있다.

| 클록 | ALU 입력 | ALU 동작 | 결과 |
|---|---|---|---|
| Fetch | PC, 4 | 덧셈 | 다음 PC |
| Address | Base register, Immediate | 덧셈 | Load/Store 주소 |
| Execute | 두 피연산자 | 덧셈 또는 뺄셈 등 | 연산 결과 |

입력을 선택하는 MUX와 결과를 기록할 레지스터의 Write Enable을 Control Unit이 제어한다. 동일한 ALU라도 클록마다 역할이 달라지는 것이다. 메모리도 하나의 포트를 사용하는 교육용 구조에서는 Fetch와 데이터 접근을 서로 다른 클록으로 처리할 수 있다.

## 3. 중간 레지스터의 역할

한 클록의 결과를 다음 클록까지 보존하려면 저장소가 필요하다.

| 이름 | 저장 내용 | 다음 사용처 |
|---|---|---|
| IR (Instruction Register) | 현재 실행할 기계어 | 명령어 디코딩 |
| A | rs에서 읽은 값 | ALU 입력 |
| B | rt에서 읽은 값 | ALU 또는 Store 데이터 |
| ALUOut | ALU 연산 결과 또는 주소 | Writeback 또는 메모리 접근 |
| MDR (Memory Data Register) | 데이터 메모리 읽기 결과 | Load Writeback |

PC, 범용 레지스터, 메모리는 앞에서 다룬 프로그램 관점의 상태다. IR, A, B, ALUOut, MDR은 내부 실행을 위해 추가한 상태다. ISA가 이 이름이나 실제 배치를 요구하는 것은 아니다.

```text
                     +----- IR (명령어)
Memory read ---------+
                     +----- MDR (데이터) ----+
                                             |
Register File --> A, B --> ALU --> ALUOut ---+--> Writeback MUX
                                |            |           |
                                +--> Address |           v
                                             +--- Register File
```

실제 Datapath에서 PC와 Memory Address MUX, ALU 입력 MUX, Write Enable 등은 별도로 연결된다. 위 그림은 값의 주요 이동만 표현한 것이다.

## 4. LW를 다섯 클록으로 실행하기

```asm
lw $t2, 16($t0)
```

초기 조건은 PC=0x1000, R8($t0)=0x2000, Mem32[0x2010]=0x12345678이다. 정렬된 일반 메모리의 읽기가 한 메모리 단계에서 완료된다고 가정한다.

| 클록 | 단계 | 클록 끝에서 갱신되는 값 |
|---:|---|---|
| 1 | Fetch | IR=0x8D0A0010, PC=0x1004 |
| 2 | Decode | A=0x2000, B=기존 R10 |
| 3 | Address | ALUOut=0x2010 |
| 4 | Memory | MDR=0x12345678 |
| 5 | Writeback | R10=0x12345678 |

중요한 점은 세 번째 클록에 주소를 계산했다는 사실과 다섯 번째 클록에 Load가 완료됐다는 사실이 다르다는 것이다. MDR이 바뀌어도 아직 목적 레지스터에 기록되지 않았을 수 있다.

## 5. ADDU는 왜 네 클록인가?

```asm
addu $t2, $t0, $t1
```

R8=7, R9=5라면 다음과 같이 처리한다.

| 클록 | 단계 | 결과 |
|---:|---|---|
| 1 | Fetch | IR=0x01095021, PC가 4 증가 |
| 2 | Decode | A=7, B=5 |
| 3 | Execute | ALUOut=12 |
| 4 | Writeback | R10=12 |

데이터 메모리를 읽을 필요가 없으므로 MDR을 거치지 않는다. SW는 주소 계산 후 메모리에 기록하고, 결과 레지스터에 쓰지 않는다.

| 명령어 | 실행 경로 | 클록 수 |
|---|---|---:|
| ADDU, ADDIU | Fetch → Decode → Execute → Writeback | 4 |
| LW | Fetch → Decode → Address → Memory Read → Writeback | 5 |
| SW | Fetch → Decode → Address → Memory Write | 4 |
| BEQ/BNE | Fetch → Decode → Branch | 3 |

분기 목표 주소는 Decode에서 이미 증가한 PC에 부호 확장 Immediate × 4를 더해 ALUOut에 저장하고, Branch 단계에서 A와 B를 비교하는 모델을 가정한다. 고전 MIPS의 Delay Slot, 예외, 실제 버스 지연은 생략한다. 따라서 위 숫자는 이 교육용 Datapath의 기준이며 모든 CPU의 명령어 Latency를 뜻하지 않는다.

## 6. 클록 경계와 중간 상태

동기 회로에서는 일반적으로 클록 경계에서 레지스터가 입력값을 저장한다. 예를 들어 ALUOut에 새 주소를 기록하는 클록에서 그 결과를 즉시 이전 ALUOut 값과 동일한 것으로 취급하면 안 된다.

C로 사이클 단위 모델을 표현한다면 다음처럼 현재 상태와 다음 상태를 구분할 수 있다.

```c
/* 현재 사이클의 값을 읽고 다음 사이클의 값을 계산한다. */
uint32_t next_alu_out = a + immediate;
uint32_t address = alu_out;  /* 현재 ALUOut */

/* 클록 경계 */
alu_out = next_alu_out;
```

실제 회로는 선택된 경로와 Write Enable에 따라 갱신 여부가 결정된다. PC, IR 등 여러 레지스터도 같은 원칙을 적용한다.

## 정리

Single-cycle과 Multi-cycle은 동일한 ISA를 구현할 수 있지만, 내부 실행 시간과 상태는 다르다. Multi-cycle의 핵심은 연산을 여러 클록으로 나누고 회로를 재사용하며, 이전 클록의 결과를 중간 레지스터로 보존하는 것이다.

## 함께 읽기

- [Single-cycle CPU의 명령어 실행 구조](/notes/single-cycle-cpu-datapath/)
- [MIPS 명령어 실행과 CPU 상태 변화](/notes/mips-instruction-state/)
- [FSM과 메모리 Handshake](/notes/cpu-fsm-and-memory-handshake/)
- [CPU 성능 지표와 실행 시간](/notes/cpu-performance-cpi-ipc/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573), 6주차
- [KFUPM ICS233 — Multi-Cycle Implementation](https://faculty.kfupm.edu.sa/COE/arnaseer/ICS233_Lecture21%20Slides_072.pdf)
