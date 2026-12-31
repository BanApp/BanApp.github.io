---
title: "MIPS Instruction Decoding과 비트 연산"
description: "32비트 기계어의 필드 추출, 부호 확장, Endianness를 C 코드와 실제 인코딩 예제로 정리한다."
date: "2026-12-31"
topic: "architecture"
tags: ["MIPS", "ISA", "Instruction Decoder", "Bit Manipulation", "Endianness"]
lang: ko
draft: false
---

CPU는 어셈블리 문자열이 아니라 메모리에 있는 기계어를 실행한다. 이번 글에서는 MIPS32 명령어를 C 코드로 해석하는 방법을 정리한다. 앞에서 배운 Datapath의 Control Unit에 어떤 정보가 들어가는지 이해하기 위한 과정이다.

## 1. 명령어 하나를 직접 해석하기

```asm
addu $t2, $t0, $t1
```

이 명령어의 기계어는 0x01095021이다. 32비트 값 안에 연산 종류와 피연산자 정보가 함께 들어 있다.

```text
31    26 25   21 20   16 15   11 10    6 5      0
+-------+-------+-------+-------+-------+--------+
|000000 | 01000 | 01001 | 01010 | 00000 | 100001 |
+-------+-------+-------+-------+-------+--------+
 opcode    rs      rt      rd     shamt   funct
```

| 필드 | 값 | 의미 |
|---|---:|---|
| opcode | 0 | SPECIAL 명령어 그룹 |
| rs | 8 | R8 ($t0) |
| rt | 9 | R9 ($t1) |
| rd | 10 | R10 ($t2) |
| shamt | 0 | Shift Amount |
| funct | 0x21 | ADDU |

ADDU는 R8과 R9를 읽어서 더한 결과의 하위 32비트를 R10에 기록한다. Opcode가 0인 경우에도 funct에 따라 여러 연산이 구분된다.

## 2. Mask와 Shift로 필드 추출

```c
#include <stdint.h>

uint32_t w = 0x01095021u;

unsigned opcode = (w >> 26) & 0x3fu;
unsigned rs     = (w >> 21) & 0x1fu;
unsigned rt     = (w >> 16) & 0x1fu;
unsigned rd     = (w >> 11) & 0x1fu;
unsigned shamt  = (w >> 6)  & 0x1fu;
unsigned funct  = w & 0x3fu;
```

예를 들어 rs는 bit 25~21에 있다. 우측으로 21비트 이동한 뒤, 하위 5비트만 남기면 레지스터 번호 8을 얻을 수 있다.

실제 기본 Datapath에서는 해당 비트의 회로 연결이 Register File과 Decoder에 전달된다. Simulator에서는 같은 정보를 Mask와 Shift로 추출한다.

## 3. R/I/J-type에서 필드가 달라지는 이유

```text
R-type  [opcode:6][rs:5][rt:5][rd:5][shamt:5][funct:6]
I-type  [opcode:6][rs:5][rt:5][immediate:16          ]
J-type  [opcode:6][target index:26                   ]
```

| 명령어 | Type | 기계어 | 의미 |
|---|---|---|---|
| addu $t2, $t0, $t1 | R | 01095021 | R10 = R8 + R9 |
| addiu $t0, $zero, 3 | I | 24080003 | R8 = 3 |
| lw $t2, 256($zero) | I | 8C0A0100 | R10 = Mem32[0x100] |
| j 0x1010 | J | 08000404 | 목적지 0x1010 (PC가 0x1000일 때) |

I-type에서 rt는 ADDIU, LW의 목적 레지스터지만 SW에서는 저장할 데이터의 레지스터다. 비트 위치만 보고 항상 목적 레지스터라고 판단해서는 안 된다.

## 4. Sign Extension: 16비트에서 32비트로

```asm
addiu $sp, $sp, -24  # 0x27BDFFE8
```

하위 16비트는 0xFFE8이다. 그대로 양수로 읽으면 65512이지만, 16비트 2의 보수에서는 -24다. 부호 확장하면 0xFFFFFFE8이 된다.

```c
uint32_t sext16(uint32_t w)
{
    uint32_t imm = w & 0xffffu;
    return (imm & 0x8000u) ? imm | 0xffff0000u : imm;
}
```

R29가 0x8000일 때 32비트 unsigned 덧셈으로 결과의 비트 패턴을 계산하면 0x7FE8이 된다. C의 signed overflow에 의존하지 않고 32비트 wraparound를 표현할 수 있다.

| 16비트 값 | Sign Extension | Zero Extension |
|---|---|---|
| 0x0001 | 0x00000001 | 0x00000001 |
| 0x7FFF | 0x00007FFF | 0x00007FFF |
| 0x8000 | 0xFFFF8000 | 0x00008000 |
| 0xFFFF | 0xFFFFFFFF | 0x0000FFFF |

ADDIU, LW, SW, BEQ/BNE는 Immediate를 부호 확장한다. ANDI, ORI, XORI는 0으로 확장한다. ADDIU의 U는 Immediate가 unsigned라는 뜻이 아니라 덧셈의 정수 오버플로 예외가 없다는 뜻이다.

## 5. 기계어를 메모리에서 읽을 때의 Endianness

동일한 32비트 명령어 0x01095021도 저장되는 바이트 순서가 다를 수 있다.

| 주소 | Little-endian | Big-endian |
|---|---|---|
| 0x1000 | 21 | 01 |
| 0x1001 | 50 | 09 |
| 0x1002 | 09 | 50 |
| 0x1003 | 01 | 21 |

Little-endian 바이트 배열을 명령어 Word로 조립하는 예다.

```c
uint32_t read_le32(const uint8_t p[4])
{
    return (uint32_t)p[0]
         | ((uint32_t)p[1] << 8)
         | ((uint32_t)p[2] << 16)
         | ((uint32_t)p[3] << 24);
}
```

명령어 Word로 조립한 이후에는 같은 방식으로 opcode를 추출한다. 바이너리 파일의 바이트 순서와 명령어 내 비트 필드를 구분해야 한다. ELF 실행 파일은 단순한 Word 배열과 달리 헤더, 로드할 세그먼트 등의 정보도 포함한다.

## 정리

명령어를 해석하려면 비트 필드, 연산의 의미, Immediate의 확장 규칙이 모두 필요하다. 다음 글에서는 디코딩된 값이 레지스터와 메모리, PC를 어떻게 변경하는지 살펴본다.

## 함께 읽기

- [CPU 명령어 인코딩과 레지스터 상태 변화](/notes/architectural-state-and-instruction-encoding/)
- [Single-cycle CPU의 명령어 실행 구조](/notes/single-cycle-cpu-datapath/)
- [MIPS 명령어 실행과 CPU 상태 변화](/notes/mips-instruction-state/)
- [C 언어로 구현하는 MIPS CPU Simulator](/notes/mips-single-cycle-simulator/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A (공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
