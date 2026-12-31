---
title: "MIPS 명령어 실행과 CPU 상태 변화"
description: "레지스터, 메모리, PC의 변화와 분기 및 동적 명령어 수를 반복문 예제로 정리한다."
date: "2026-12-31"
topic: "architecture"
tags: ["MIPS", "Architectural State", "Branch", "Load Store", "Instruction Count"]
lang: ko
draft: false
---

명령어 디코딩이 끝나면 CPU는 ISA에 정의된 규칙에 따라 상태를 변경한다. 이번에는 작은 반복문을 기준으로 실행 순서와 상태 변화를 따라가 본다.

> 아래 코드는 Delay Slot을 생략한 교육용 MIPS 모델이다. 실제 MIPS ISA의 전체 동작을 재현하는 예제가 아니다.

## 1. CPU의 상태와 다음 상태

기본적인 정수 실행 모델에서는 PC, 32개의 범용 레지스터, 메모리를 유지한다.

```text
현재 PC / 레지스터 / 메모리
             |
      Fetch -> Decode
             |
   연산 또는 메모리 접근
             |
       다음 PC / 결과
             |
        다음 상태 갱신
```

예를 들어 ADDU는 레지스터 값을 변경하지만 데이터 메모리를 변경하지 않는다. SW는 메모리 값을 변경하지만 결과 레지스터를 쓰지 않는다.

| 명령어 | 입력 | 갱신 대상 |
|---|---|---|
| ADDU | rs, rt | rd, PC |
| ADDIU | rs, 부호 확장 Immediate | rt, PC |
| LW | rs, Immediate, 메모리 | rt, PC |
| SW | rs, Immediate, rt | 메모리, PC |
| BNE | rs, rt, Immediate | PC |

R0은 항상 0이다. R0을 대상으로 하는 레지스터 쓰기는 상태를 바꾸지 않는다.

## 2. 반복문을 기계어로 표현

3+2+1을 계산하고 메모리에 저장한 다음 다시 읽는 예제다. R8은 반복 변수, R9는 누적합, R10은 메모리에서 다시 읽은 값이다. 모든 레지스터와 데이터 메모리는 초기값 0으로 시작한다.

| 주소 | 기계어 | Assembly |
|---|---|---|
| 0x1000 | 24080003 | addiu $t0, $zero, 3 |
| 0x1004 | 24090000 | addiu $t1, $zero, 0 |
| 0x1008 | 01284821 | addu $t1, $t1, $t0 |
| 0x100C | 2508FFFF | addiu $t0, $t0, -1 |
| 0x1010 | 1500FFFD | bne $t0, $zero, loop |
| 0x1014 | AC090100 | sw $t1, 256($zero) |
| 0x1018 | 8C0A0100 | lw $t2, 256($zero) |

loop의 주소는 0x1008이다. PC가 0x101C에 도달하면 학습용 실행기가 종료한다.

## 3. Branch가 PC를 변경하는 방식

BNE의 Immediate인 0xFFFD는 -3이다. 분기 대상은 현재 PC+4를 기준으로 계산한다.

```text
PC + 4          = 0x1014
offset * 4      = -12 bytes
branch target   = 0x1008
```

R8이 0이 아니면 0x1008로 이동한다. R8이 0이면 순차 경로인 0x1014를 선택한다.

조건 없이 이동하는 J의 경우에는 PC+4의 상위 4비트와 target index를 왼쪽으로 2비트 이동한 값을 조합한다.

```c
uint32_t target = ((pc + 4u) & 0xf0000000u)
                | ((word & 0x03ffffffu) << 2);
```

고전 MIPS32의 BEQ/BNE 및 J는 바로 다음 명령어(Delay Slot)를 실행한 뒤 제어를 이동한다. 이 예제는 그 동작을 의도적으로 생략한다. 실제 바이너리를 실행할 때는 ISA 버전에 맞는 규칙을 구현해야 한다.

## 4. Load/Store의 주소와 데이터

SW에서는 ALU로 계산한 주소(0x100)와 저장할 데이터(R9=6)가 별도로 전달된다.

```text
R0 + 256 -> ALU -> 주소 0x100
R9 = 6 ----------> Mem32[0x100] = 6
```

LW는 같은 주소를 계산해 메모리에서 값 6을 읽고 R10에 기록한다. CPU의 주소는 바이트 단위다. 32비트 Word 배열로 메모리를 모델링할 때 주소 0x100은 배열 인덱스 64에 해당한다. 여기서는 4바이트 정렬된 일반 메모리만 가정한다.

## 5. 실행 상태를 따라가기

| 실행 시점 | R8 | R9 | R10 | 다음 실행 PC |
|---|---:|---:|---:|---|
| 초기화 완료 | 3 | 0 | 0 | 0x1008 |
| 첫 반복 종료 | 2 | 3 | 0 | 0x1008 |
| 둘째 반복 종료 | 1 | 5 | 0 | 0x1008 |
| 셋째 반복 종료 | 0 | 6 | 0 | 0x1014 |
| SW 실행 | 0 | 6 | 0 | 0x1018 |
| LW 실행 | 0 | 6 | 6 | 0x101C |

최종 메모리 값 Mem32[0x100]도 6이다.

## 6. Static Instruction Count와 Dynamic Instruction Count

프로그램에는 명령어 7개가 있지만 반복문 때문에 실제로는 13개가 실행된다.

| 명령어 | 실제 실행 횟수 |
|---|---:|
| ADDIU | 5 |
| ADDU | 3 |
| BNE | 3 |
| SW | 1 |
| LW | 1 |
| 합계 | 13 |

BNE는 세 번 중 두 번 Taken, 한 번 Not Taken이다. 이는 명령어 주소에 존재하는 개수를 세는 것과 실제 실행 경로에서 실행 횟수를 세는 것이 다르다는 예다.

이상적인 Single-cycle CPU에서는 한 명령어가 한 사이클에 완료되므로 이 모델의 CPI는 13/13=1이다. 실제 호스트에서 C Simulator가 실행되는 시간이나 상용 CPU의 PMU 값과 같은 의미는 아니다. Multi-cycle이나 Pipeline의 성능을 비교할 때도 같은 프로그램과 종료 조건을 기준으로 삼아야 한다.

## 정리

CPU 실행은 명령어에 따른 상태 변화로 표현할 수 있다. 명령어 수와 최종 상태는 실행 경로에 의해 결정된다. 다음 글에서는 이 규칙을 C 코드로 구현하고 결과를 비교한다.

## 함께 읽기

- [MIPS Instruction Decoding과 비트 연산](/notes/mips-instruction-decoding/)
- [Single-cycle CPU의 명령어 실행 구조](/notes/single-cycle-cpu-datapath/)
- [C 언어로 구현하는 MIPS CPU Simulator](/notes/mips-single-cycle-simulator/)

## 참고 자료

- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A (공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [Cornell CS3410 — CPU Datapath](https://www.cs.cornell.edu/courses/cs3410/2013sp/lecture/06-cpu-i-g.pdf)
